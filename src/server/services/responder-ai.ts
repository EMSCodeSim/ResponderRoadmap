import { activeAssignee } from "./active-assignment";
import { z } from "zod";
import { resolveTranscriptScope, matchingTranscriptMembers, transcriptYearBounds } from "@/lib/responder-transcript-scope";
import { validateComponentDraft } from "@/server/services/training-sheet-components";
import { credentialStatus } from "@/lib/dates";
import { DEPARTMENT_PROFILE_CONFIRMED } from "@/lib/constants";
import { getMemberTrainingHistory } from "@/server/services/members";
import { HttpError } from "@/server/http";
import { assertPermission, hasPermission, type AuthContext } from "@/server/permissions";
import { assignmentRecordPath, createAssignmentPath, createTaskBookPath, memberProgressPath } from "@/lib/routes";
import { AI_UNAVAILABLE_MESSAGE, RESPONDER_AI_SYSTEM, isAiMutationRequest } from "@/lib/ai-safety";
import { memberOperationalStatus } from "@/lib/member-status";
import { computeAssignmentProgress, daysStalled } from "@/lib/progress";
import { prisma } from "@/server/db";

export type ResponderAiLink = { label: string; href: string };

export type ResponderAiAnswer = {
  answer: string;
  links: ResponderAiLink[];
  source: "facts" | "assistant" | "unavailable" | "refused";
};

type OpenAiOutputPayload = {
  output_text?: unknown;
  output?: Array<{ content?: Array<{ type?: unknown; text?: unknown }> }>;
  error?: { message?: string };
};

type DepartmentFact = {
  memberId: string;
  name: string;
  currentWork: string;
  percent: number;
  complete: number;
  totalRequired: number;
  pendingApproval: number;
  overdue: number;
  stalledDays: number;
  dueDate: string | null;
  status: string;
  operationalStatus: ReturnType<typeof memberOperationalStatus>;
};

function outputText(payload: OpenAiOutputPayload) {
  if (typeof payload.output_text === "string") return payload.output_text;
  for (const item of payload.output || []) {
    for (const part of item.content || []) {
      if (part.type === "output_text" && typeof part.text === "string") return part.text;
    }
  }
  return "";
}

async function askOpenAi(input: Array<{ role: "developer" | "user"; content: string }>): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new HttpError(503, AI_UNAVAILABLE_MESSAGE);

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.OPENAI_TASKBOOK_MODEL || "gpt-5.6-luna",
      store: false,
      reasoning: { effort: "low" },
      max_output_tokens: 1200,
      input: input.map((item) => ({
        role: item.role,
        content: [{ type: "input_text", text: item.content }],
      })),
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as OpenAiOutputPayload;
  if (!response.ok) {
    throw new HttpError(response.status >= 500 ? 503 : 400, payload.error?.message || AI_UNAVAILABLE_MESSAGE);
  }
  const text = outputText(payload).trim();
  if (!text) throw new HttpError(502, AI_UNAVAILABLE_MESSAGE);
  return text;
}

async function departmentFacts(ctx: AuthContext): Promise<DepartmentFact[]> {
  if (!hasPermission(ctx.role, "members.read") && !hasPermission(ctx.role, "assignments.read") && ctx.role !== "EVALUATOR") {
    return [];
  }

  const assignments = await prisma.taskBookAssignment.findMany({
    where: {
      departmentId: ctx.departmentId,
      ...activeAssignee,
      ...(ctx.role === "MEMBER" ? { membershipId: ctx.membershipId } : {}),
    },
    include: {
      membership: { include: { user: true } },
      version: { include: { template: true, sections: { include: { requirements: true } } } },
      completions: true,
    },
  });

  const byMember = new Map<string, DepartmentFact>();
  for (const assignment of assignments) {
    const progress = computeAssignmentProgress({
      requirements: assignment.version.sections.flatMap((section) => section.requirements),
      completions: assignment.completions,
      assignedDate: assignment.assignedDate,
      dueDate: assignment.dueDate,
    });
    const stalled = daysStalled({
      updatedAt: assignment.updatedAt,
      assignedDate: assignment.assignedDate,
    });
    const existing = byMember.get(assignment.membershipId);
    const currentWork = `${assignment.version.template.title} (${progress.percent}%)`;
    if (!existing) {
      byMember.set(assignment.membershipId, {
        memberId: assignment.membershipId,
        name: assignment.membership.user.name,
        currentWork,
        percent: progress.percent,
        complete: progress.complete,
        totalRequired: progress.totalRequired,
        pendingApproval: progress.pendingApproval,
        overdue: progress.overdue,
        stalledDays: stalled,
        dueDate: assignment.dueDate ? assignment.dueDate.toISOString() : null,
        status: progress.status,
        operationalStatus: "On Track",
      });
    } else {
      existing.currentWork = `${existing.currentWork}; ${currentWork}`;
      existing.complete += progress.complete;
      existing.totalRequired += progress.totalRequired;
      existing.pendingApproval += progress.pendingApproval;
      existing.overdue += progress.overdue;
      existing.stalledDays = Math.max(existing.stalledDays, stalled);
      existing.percent = existing.totalRequired ? Math.round((existing.complete / existing.totalRequired) * 100) : 0;
      if (assignment.dueDate && (!existing.dueDate || assignment.dueDate.toISOString() < existing.dueDate)) {
        existing.dueDate = assignment.dueDate.toISOString();
      }
    }
  }

  return [...byMember.values()].map((row) => ({
    ...row,
    operationalStatus: memberOperationalStatus([
      {
        status: row.status,
        pendingApproval: row.pendingApproval,
        overdue: row.overdue,
        percent: row.percent,
        stalledDays: row.stalledDays,
      },
    ]),
  }));
}

function findMember(facts: DepartmentFact[], question: string) {
  const lower = question.toLowerCase();
  return facts.find((row) => lower.includes(row.name.toLowerCase()) || lower.includes(row.name.split(" ").slice(-1)[0].toLowerCase()));
}

function classify(question: string) {
  const text = question.toLowerCase();
  if (isAiMutationRequest(question)) return "refuse";
  if (/(task book|taskbook).*(assign|assignment)/.test(text) || /assign.*(task book|taskbook)/.test(text)) return "howto_assign_taskbook";
  if (/create.*(task book|taskbook)|how do i (make|build|start).*(task book|taskbook)/.test(text)) return "howto_taskbook";
  if (/create.*assignment|how do i assign/.test(text)) return "howto_assignment";
  if (/change.*(evaluator)|who.*(evaluator)/.test(text)) return "howto_evaluator";
  if (/return.*(assignment|work|requirement)|correction/.test(text)) return "howto_return";
  if (/difference.*(task book|assignment)|task book vs/.test(text)) return "explain_objects";
  if (/pending evaluation|awaiting evaluation|waiting.*(sign|evaluat|approv)/.test(text)) return "pending_evaluations";
  if (/needs? (my )?attention|who needs|what should i do|approvals? waiting/.test(text)) return "needs_attention";
  if (/due this week|deadlines?/.test(text)) return "due_soon";
  if (/stalled|no activity/.test(text)) return "stalled";
  if (/department (progress )?summary|recruit progress|how is (everyone|the department)/.test(text)) return "summary";
  if (/%|progress|why is|still at/.test(text)) return "member_progress";
  if (/where are|how do i|what is|explain/.test(text)) return "howto_generic";
  return "assistant";
}

function linksFor(intent: string, ctx: AuthContext, page: string): ResponderAiLink[] {
  const links: ResponderAiLink[] = [];
  const canWriteBooks = hasPermission(ctx.role, "taskbooks.write");
  const canWriteAssignments = hasPermission(ctx.role, "assignments.write");
  const canEvaluate = hasPermission(ctx.role, "signoff.review");
  const canReadMembers = hasPermission(ctx.role, "members.read");

  if (intent === "howto_taskbook" && canWriteBooks) links.push({ label: "Create Task Book", href: createTaskBookPath() });
  if ((intent === "howto_assignment" || intent === "howto_assign_taskbook") && canWriteAssignments) {
    links.push({ label: "Create Assignment", href: createAssignmentPath() });
    links.push({ label: "Assign Task Book", href: "/assignments?assign=1" });
  }
  if ((intent === "pending_evaluations" || intent === "needs_attention" || intent === "howto_return") && canEvaluate) {
    links.push({ label: "View Pending Evaluations", href: "/evaluate" });
  }
  if ((intent === "needs_attention" || intent === "due_soon" || intent === "stalled") && canWriteAssignments) {
    links.push({ label: "View Overdue Assignments", href: "/assignments?status=OVERDUE" });
  }
  if ((intent === "summary" || intent === "member_progress") && canReadMembers) {
    links.push({ label: "Member Progress", href: "/members" });
  }
  if (intent === "howto_evaluator" && hasPermission(ctx.role, "evaluators.manage")) {
    links.push({ label: "Manage Evaluators", href: "/evaluators" });
  }
  if (!links.length) {
    if (page.startsWith("/task-books") && canWriteBooks) links.push({ label: "Task Books", href: "/task-books" });
    links.push({ label: "Home", href: "/dashboard" });
  }
  return links;
}

export async function answerResponderQuestion(
  ctx: AuthContext,
  input: { question?: string; page?: string },
): Promise<ResponderAiAnswer> {
  if (ctx.role !== "TRAINING_OFFICER" && ctx.role !== "DEPARTMENT_ADMINISTRATOR") {
    throw new HttpError(403, "Responder AI is available to Training Officers and Department Administrators.");
  }
  assertPermission(ctx, "dashboard.read");
  const question = String(input.question || "").trim();
  const page = String(input.page || "/dashboard").slice(0, 180);
  if (question.length < 3) throw new HttpError(400, "Ask a question about Task Books, Assignments, Evaluations, or Member Progress.");
  if (question.length > 2000) throw new HttpError(400, "Keep the question under 2,000 characters.");

  // Guided onboarding uses saved department data, never AI-generated completion claims.
  if (!isAiMutationRequest(question) && /\b(onboarding|getting started|five milestones|first training sheet|next setup step)\b/i.test(question)) {
    const department = await prisma.department.findUniqueOrThrow({
      where: { id: ctx.departmentId },
      select: {
        agencyType: true, operationalCapabilitiesJson: true,
        activityEvents: { where: { type: DEPARTMENT_PROFILE_CONFIRMED }, select: { id: true }, take: 1 },
        memberships: { where: { status: "ACTIVE" }, select: { id: true } },
        trainingSheetTemplates: { where: { archived: false }, select: { id: true } },
        trainingClasses: { select: { id: true, instructorApprovedAt: true, status: true, roster: { where: { attendance: "PRESENT", membership: { departmentId: ctx.departmentId } }, select: { id: true }, take: 1 } } },
      },
    });
    let capabilities = false;
    try { const parsed = JSON.parse(department.operationalCapabilitiesJson); capabilities = Array.isArray(parsed) && parsed.length > 0; } catch { /* invalid configuration */ }
    const approvedClasses = department.trainingClasses.filter(c => c.instructorApprovedAt && c.status === "COMPLETE" && c.roster.length > 0);
    const reviews = await prisma.activityEvent.findMany({ where: { departmentId: ctx.departmentId, type: "ONBOARDING_TRANSCRIPT_REVIEW", referenceId: { in: approvedClasses.map(c => c.id) } }, select: { referenceId: true, timestamp: true } });
    const reviewed = approvedClasses.some(c => reviews.some(r => r.referenceId === c.id && c.instructorApprovedAt && r.timestamp >= c.instructorApprovedAt));
    const steps = [
      { done: Boolean(department.agencyType) && capabilities && department.activityEvents.length > 0, label: "Configure department", href: "/department#agency-profile" },
      { done: department.memberships.length > 1, label: "Add first members", href: "/members" },
      { done: department.trainingSheetTemplates.length > 0, label: "Configure training categories", href: "/training-sheet-templates" },
      { done: department.trainingClasses.length > 0, label: "Create first Training Sheet", href: "/classes" },
      { done: reviewed, label: "Approve sheet and review member records", href: approvedClasses.length ? "/members" : "/classes" },
    ];
    const approved = approvedClasses.length > 0;
    const next = steps.find(s => !s.done);
    return { source: "facts", answer: [
      "Department onboarding — saved configuration",
      ...steps.map((s, i) => (i + 1) + ". " + s.label + ": " + (s.done ? "Complete" : "To do")),
      reviewed ? "An approved training record has been retrieved by an authorized officer." : approved ? "An approved completed sheet exists. Open a participating member’s training history to finish onboarding." : "Complete and approve a Training Sheet through the existing workflow, then review member records.",
      next ? "Next step: " + next.label : "All five milestones complete.",
      "No records have been changed.",
    ].join("\n"), links: [...(next ? [{ label: next.label, href: next.href }] : []), { label: "Getting started", href: "/getting-started" }] };
  }

  // Configuration review is deterministic, department-scoped and read-only.
  if (!isAiMutationRequest(question) && /\b(review my department|department (?:setup|configuration|audit)|help me with setup|improve my training program|setup checklist)\b/i.test(question)) {
    const department = await prisma.department.findUniqueOrThrow({
      where: { id: ctx.departmentId },
      select: {
        agencyType: true, timezone: true,
        memberships: { where: { status: "ACTIVE" }, select: { station: true, shift: true } },
        trainingSheetTemplates: { where: { archived: false }, select: { name: true, topic: true } },
        trainingSheetComponents: { where: { archived: false }, select: { kind: true, name: true } },
        skillChecklists: { where: { archived: false }, select: { title: true } },
        trainingExpectations: { where: { active: true }, select: { name: true } },
        credentialTypes: { select: { name: true } },
        operationalRoles: { where: { archived: false }, select: { name: true } },
        taskBooks: { select: { title: true, status: true } },
      },
    });
    const missingStation = department.memberships.filter(m => !m.station?.trim()).length;
    const missingShift = department.memberships.filter(m => !m.shift?.trim()).length;
    const ce = department.trainingSheetComponents.filter(c => c.kind === "EMS_CE_LIST");
    const grading = department.trainingSheetComponents.filter(c => c.kind === "GRADING");
    const checks = [
      [department.trainingSheetTemplates.length, "Training sheet templates", "Create reusable templates for recurring classes."],
      [ce.length, "CE category sets", "If CE tracking applies, configure categories matching your reporting requirements."],
      [grading.length, "Grading systems", "Consider reusable grading criteria for evaluated training."],
      [department.skillChecklists.length, "Skill checklists", "Build observable evaluation criteria for recurring skills."],
      [department.trainingExpectations.length, "Active training expectations", "Consider defining annual requirements by role."],
      [department.credentialTypes.length, "Credential types", "Configure applicable credentials and review alert settings."],
      [department.operationalRoles.length, "Operational roles", "Consider documenting qualification evidence requirements."],
      [department.taskBooks.length, "Task books (all statuses)", "Consider creating recruit or promotional task books."],
    ] as const;
    const answer = [
      "Department setup review — current recorded configuration",
      "Agency type: " + department.agencyType + "; timezone: " + department.timezone,
      "Active members: " + department.memberships.length + "; without station: " + missingStation + "; without shift: " + missingShift + ". These fields may be optional.",
      ...checks.map(([count, label, recommendation]) => label + ": " + count + (count === 0 ? ". Suggested next step: " + recommendation : ".")),
      "Existing training templates: " + (department.trainingSheetTemplates.slice(0, 20).map(t => t.name).join("; ") || "None") + (department.trainingSheetTemplates.length > 20 ? " (first 20)" : ""),
      "Review these suggestions against your agency's needs. Counts do not establish compliance or readiness. No changes have been made.",
    ].join("\n");
    return { answer, source: "facts", links: [
      { label: "Home", href: "/dashboard" },
      ...(hasPermission(ctx.role, "classes.write") ? [{ label: "Training sheet templates", href: "/training-sheet-templates" }, { label: "Reusable training components", href: "/training-sheet-templates/components" }] : []),
      ...(hasPermission(ctx.role, "taskbooks.write") ? [{ label: "Create Task Book", href: createTaskBookPath() }] : []),
      ...(hasPermission(ctx.role, "members.read") ? [{ label: "Members", href: "/members" }] : []),
    ] };
  }

  // Draft-only template assistance: no records or member data are sent to the model.
  if (!isAiMutationRequest(question) && /\b(draft|build|create|generate|design|improve)\b/i.test(question) && /\b(skill checklists?|grading systems?|ce categor(?:y|ies)|ce category sets?|training sheet templates?|training templates?)\b/i.test(question)) {
    assertPermission(ctx, "classes.write");
    const links = [{ label: "Reusable training components", href: "/training-sheet-templates/components" }, { label: "Skill checklists", href: "/training-sheet-templates/components/checklists" }, { label: "Training sheet templates", href: "/training-sheet-templates" }];
    try {
      const answer = await askOpenAi([
        { role: "developer", content: "Draft reusable Fire/EMS training templates for a Training Officer. Output plain text with clear headings, concise editable items and a review checklist. Do not save, publish, assign or approve anything. For skill checklists provide observable criteria and suggested evaluation method. For grading systems use supported field types TEXT, NUMBER, PERCENT, PASS_FAIL, LETTER_GRADE, SCORE_1_10, CHECKBOX; written test and CCF thresholds are optional and must be confirmed by the officer. For CE category sets provide named groups and categories; do not claim accreditation or invent mandatory hours. For training sheet templates provide title, duration, objectives, equipment, safety review, stations, evaluation criteria and suggested reusable components. Do not invent department policies or official standards. Flag assumptions and require human review, especially for clinical or operational procedures. Do not include personal records. Never claim that a draft has been saved." },
        { role: "user", content: question },
      ]);
      return { answer: "DRAFT — review and manually enter or adapt in the appropriate template editor. Nothing has been saved.\n\n" + answer, links, source: "assistant" };
    } catch (error) {
      if (error instanceof HttpError && (error.status === 503 || error.status === 502)) return { answer: AI_UNAVAILABLE_MESSAGE, links, source: "unavailable" };
      throw error;
    }
  }

  if (!isAiMutationRequest(question) && /\b(qualifications?|authorization|qualification gaps?|qualified)\b/i.test(question)) {
    assertPermission(ctx, "members.read");
    const [roles, members, credentials, assignments, authorizations] = await Promise.all([
      prisma.operationalRole.findMany({ where: { departmentId: ctx.departmentId, archived: false } }),
      prisma.departmentMembership.findMany({ where: { departmentId: ctx.departmentId, status: "ACTIVE" }, select: { id: true, user: { select: { name: true } } } }),
      prisma.credential.findMany({ where: { departmentId: ctx.departmentId } }),
      prisma.taskBookAssignment.findMany({ where: { departmentId: ctx.departmentId, ...activeAssignee }, include: { version: { include: { template: true, sections: { include: { requirements: true } } } }, completions: true } }),
      prisma.memberOperationalAuthorization.findMany({ where: { departmentId: ctx.departmentId } }),
    ]);
    const links = [{ label: "Members", href: "/members" }];
    const lower = question.toLowerCase();
    const namedMembers = members.filter(m => m.user.name.trim() && lower.includes(m.user.name.toLowerCase()));
    const namedRoles = roles.filter(r => r.name.trim() && lower.includes(r.name.toLowerCase()));
    if (namedMembers.length !== 1 || namedRoles.length !== 1) return { answer: "Include one active member's full name and one exact department qualification name. Available qualifications: " + (roles.map(r => r.name).join("; ") || "None configured."), links, source: "facts" };
    const member = namedMembers[0], role = namedRoles[0];
    const parse = (value: string) => { const v: unknown = JSON.parse(value); if (!Array.isArray(v) || !v.every(x => typeof x === "string")) throw new Error("Invalid qualification requirements"); return v as string[]; };
    let requiredCredentials: string[], requiredBooks: string[], requiredSkills: string[];
    try { requiredCredentials = parse(role.credentialTypeIdsJson); requiredBooks = parse(role.taskBookTemplateIdsJson); requiredSkills = parse(role.requirementIdsJson); } catch { return { answer: "Qualification configuration is invalid; review department settings.", links, source: "facts" }; }
    const today = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const own = assignments.filter(a => a.membershipId === member.id);
    const validCredentials = new Set(credentials.filter(c => c.membershipId === member.id && c.verificationStatus === "VERIFIED" && (c.doesNotExpire || (c.expirationDate && c.expirationDate.getTime() >= today))).map(c => c.credentialTypeId));
    const completedBooks = new Set(own.filter(a => a.status === "COMPLETE").map(a => a.version.templateId));
    const approvedSkills = new Set(own.flatMap(a => a.completions.filter(c => c.status === "APPROVED").map(c => c.requirementId)));
    const missingCredentials = requiredCredentials.filter(id => !validCredentials.has(id));
    const missingBooks = requiredBooks.filter(id => !completedBooks.has(id));
    const missingSkills = requiredSkills.filter(id => !approvedSkills.has(id));
    const types = await prisma.credentialType.findMany({ where: { departmentId: ctx.departmentId } });
    const templates = await prisma.taskBookTemplate.findMany({ where: { departmentId: ctx.departmentId } });
    const skills = assignments.flatMap(a => a.version.sections.flatMap(section => section.requirements));
    const auth = authorizations.filter(a => a.membershipId === member.id && a.roleId === role.id);
    const describe = (ids: string[], lookup: (id: string) => string | undefined) => ids.map(id => lookup(id) || "Unresolved configured requirement").join("; ") || "None";
    return { answer: [
      member.user.name + " — " + role.name,
      requiredCredentials.length + requiredBooks.length + requiredSkills.length === 0 ? "No evidence requirements configured; readiness cannot be inferred." : "Recorded evidence gaps:",
      "Missing valid verified credentials: " + describe(missingCredentials, id => types.find(t => t.id === id)?.name),
      "Incomplete required Task Books: " + describe(missingBooks, id => templates.find(t => t.id === id)?.title),
      "Missing approved competencies: " + describe(missingSkills, id => skills.find(t => t.id === id)?.title),
      "Recorded authorization: " + (auth.map(a => a.status + (a.reviewDate && a.reviewDate.getTime() < today ? " (review overdue)" : "")).join("; ") || "No authorization recorded."),
      "Evidence is not authorization. Only the department can determine and approve qualification.",
    ].join("\n"), links: [...links, { label: "Open " + member.user.name, href: memberProgressPath(member.id) }], source: "facts" };
  }

  if (!isAiMutationRequest(question) && /\b(certifications?|certificates?|credentials?)\b/i.test(question) && /expir|missing date|attention/i.test(question)) {
    assertPermission(ctx, "members.read");
    const rows = await prisma.credential.findMany({
      where: { departmentId: ctx.departmentId, membership: { status: "ACTIVE", departmentId: ctx.departmentId } },
      include: { membership: { include: { user: { select: { name: true } } } } },
    });
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = row.membershipId + ":" + (row.credentialTypeId || row.credentialName.toLowerCase());
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    const windowMatch = question.match(/\b(\d+)\s+days?\b/i);
    const window = windowMatch ? Number(windowMatch[1]) : 60;
    const issues = [...groups.values()].flatMap(group => {
      const dated = group.map(row => ({ row, status: credentialStatus(row.expirationDate, undefined, row.doesNotExpire) }));
      const missing = dated.find(x => x.status.health === "missing");
      const current = dated.some(x => x.row.doesNotExpire || (x.status.daysUntil !== null && x.status.daysUntil > window));
      const issue = missing || (!current ? dated.find(x => x.status.health === "expired") || dated.find(x => x.status.daysUntil !== null && x.status.daysUntil >= 0 && x.status.daysUntil <= window) : undefined);
      return issue ? [issue] : [];
    });
    const links = [{ label: "Members", href: "/members" }];
    return { answer: "Department certification attention (expired, missing dates or expiring within " + window + " days): " + issues.length + " credential groups. " + (issues.slice(0, 30).map(x => x.row.membership.user.name + " — " + x.row.credentialName + ": " + (x.status.daysUntil !== null && x.status.daysUntil >= 0 ? "Expires in " + x.status.daysUntil + " days" : x.status.label)).join("; ") || "No matching records.") + (issues.length > 30 ? " Showing first 30; review Members for the remainder." : "") + " This is recorded expiration status, not verification of qualification.", links, source: "facts" };
  }

  if (!isAiMutationRequest(question) && /\b(department|department-wide|all members|personnel|by shift|each shift)\b/i.test(question) && /\b(training hours|training statistics|training summary|class hours)\b/i.test(question)) {
    assertPermission(ctx, "members.read");
    const department = await prisma.department.findUniqueOrThrow({ where: { id: ctx.departmentId }, select: { timezone: true } });
    const scope = resolveTranscriptScope(question, new Date(), department.timezone);
    if (!scope.ok) return { answer: scope.message, links: [{ label: "Home", href: "/dashboard" }], source: "facts" };
    const year = scope.year;
    const bounds = year ? transcriptYearBounds(year, department.timezone) : undefined;
    const [removed, classes] = await Promise.all([
      prisma.trainingRecoveryItem.findMany({ where: { departmentId: ctx.departmentId, expiresAt: { gt: new Date() }, entityType: "TRAINING_SHEET" }, select: { entityId: true } }),
      prisma.trainingClass.findMany({
        where: { departmentId: ctx.departmentId, status: "COMPLETE", ...(bounds ? { startsAt: { gte: bounds.start, lt: bounds.endExclusive } } : {}) },
        select: { id: true, startsAt: true, endsAt: true, creditHours: true, roster: { where: { attendance: "PRESENT" }, select: { membershipId: true } } },
      }),
    ]);
    const roster = await prisma.departmentMembership.findMany({ where: { departmentId: ctx.departmentId }, select: { id: true, shift: true } });
    const shifts = new Map(roster.map(m => [m.id, m.shift || "Unassigned"]));
    const excluded = new Set(removed.map(r => r.entityId));
    const byShift = new Map<string, number>();
    let classHours = 0, personnelHours = 0, count = 0;
    for (const row of classes) {
      if (excluded.has(row.id)) continue;
      count++;
      const hours = Math.round((row.creditHours > 0 ? row.creditHours : row.endsAt ? Math.max(0, (row.endsAt.getTime() - row.startsAt.getTime()) / 3600000) : 0) * 100) / 100;
      classHours += hours;
      const attendees = new Set(row.roster.map(r => r.membershipId).filter(id => id != null && shifts.has(id)));
      for (const id of attendees) {
        if (id == null) continue;
        const shift = shifts.get(id) || "Unassigned";
        personnelHours += hours;
        byShift.set(shift, (byShift.get(shift) || 0) + hours);
      }
    }
    return { answer: "Department training (" + (year || "all recorded dates") + "): " + count + " completed classes; " + classHours.toFixed(2) + " class hours; " + personnelHours.toFixed(2) + " member training hours. By current member shift: " + ([...byShift].map(([shift, hours]) => shift + ": " + hours.toFixed(2)).join("; ") || "No recorded attendance.") + ". Guest attendance excluded. Shift totals use current membership shifts, not historical shift assignments.", links: [{ label: "Home", href: "/dashboard" }], source: "facts" };
  }

  // Use the existing transcript service so attendance and CE validation remain consistent.
  if (!isAiMutationRequest(question) && /\b(training hours|training transcript|training history|ce hours|ce credits|ce category|continuing education|completed classes)\b/i.test(question)) {
    assertPermission(ctx, "members.read");
    const roster = await prisma.departmentMembership.findMany({
      where: { departmentId: ctx.departmentId, status: "ACTIVE" },
      select: { id: true, user: { select: { name: true } } },
    });
    const matches = matchingTranscriptMembers(question, roster);
    const links = [{ label: "Members", href: "/members" }];
    if (matches.length !== 1) return {
      answer: matches.length > 1 ? "Multiple active members match. Open Members and select the intended member's transcript." : "No active department member matched. Include the full name as shown in Members.",
      links, source: "facts",
    };
    const department = await prisma.department.findUniqueOrThrow({ where: { id: ctx.departmentId }, select: { timezone: true } });
    const scope = resolveTranscriptScope(question, new Date(), department.timezone);
    if (!scope.ok) return { answer: scope.message, links, source: "facts" };
    const year = scope.year;
    const member = matches[0];
    const bounds = year ? transcriptYearBounds(year, department.timezone) : undefined;
    const history = await getMemberTrainingHistory(ctx, member.id, {
      ...(bounds ? { start: bounds.start.toISOString(), end: new Date(bounds.endExclusive.getTime() - 1).toISOString() } : {}),
      limit: "1",
    });
    const summary = history.summary;
    if (summary.completedClasses === 0) return { answer: history.memberName + " — no completed training records found for " + (year || "all recorded dates") + ".", links: [...links, { label: "Open " + history.memberName, href: memberProgressPath(member.id) }], source: "facts" };
    const categories = summary.byTrainingCategory.map((item) => item.category + ": " + item.hours + " hours").join("; ");
    const ce = summary.byCeCategory.map((item) => item.category + ": " + item.hours + " hours").join("; ");
    return {
      answer: [
        history.memberName + " — " + (year || "all recorded dates") + ": " + summary.completedClasses + " completed classes, " + summary.totalTrainingHours + " training hours and " + summary.totalCeHours + " CE hours.",
        "Training categories: " + (categories || "No recorded hours."),
        "CE categories: " + (ce || "No recorded CE allocations."),
        "CE groups (current mapping): " + (summary.byCeGroup.map(item => item.name + ": " + item.hours + " hours").join("; ") || "No recorded CE groups."),
        history.discrepancies.length ? history.discrepancies.length + " invalid historical CE allocations excluded; associated training hours remain included. Review the transcript." : "",
        "Totals reflect completed department training sheets with recorded attendance, not external certification compliance.",
      ].filter(Boolean).join("\n"),
      links: [...links, { label: "Open " + history.memberName, href: memberProgressPath(member.id) }],
      source: "facts",
    };
  }

  const facts = await departmentFacts(ctx);
  const pendingCount = facts.reduce((sum, row) => sum + row.pendingApproval, 0);
  const overduePeople = facts.filter((row) => row.overdue > 0 || row.operationalStatus === "Needs Attention");
  const stalled = facts.filter((row) => row.stalledDays >= 14 && row.operationalStatus !== "Completed");
  const dueSoon = facts.filter((row) => {
    if (!row.dueDate) return false;
    const due = new Date(row.dueDate).getTime();
    const now = Date.now();
    return due >= now && due - now <= 7 * 86_400_000;
  });
  const intent = classify(question);
  const links = linksFor(intent, ctx, page);

  if (intent === "refuse") {
    return {
      answer: "I can prepare a draft or explain the next step, but a human has to confirm evaluations, approvals, publishing, assignments, and permission changes. Nothing official will change from this chat.",
      links,
      source: "refused",
    };
  }

  if (intent === "howto_taskbook") {
    return {
      answer: "Create a Task Book from Home or Task Books with + Create Task Book. Choose Start Blank, Generate with AI, Use Template, or Duplicate Existing. That opens the normal Task Book Builder. Review every requirement, save the draft, publish, then assign members. AI can draft content; it never publishes or assigns.",
      links,
      source: "facts",
    };
  }
  if (intent === "howto_assignment") {
    return {
      answer: "Create an Assignment from Assignments → + Create Assignment. Choose member(s), add instructions or generate them with AI, select an evaluator if needed, set a due date, review, then assign. The member sees it on Home, and evaluators see it in Needs My Evaluation when work is submitted.",
      links,
      source: "facts",
    };
  }
  if (intent === "howto_assign_taskbook") {
    return {
      answer: "Open the published Task Book or go to Assignments → Assign Task Book. Choose the book, select members or a group, optionally name an evaluator and due date, then assign. Assigned members see the book immediately. Progress only counts requirements after required human approval.",
      links,
      source: "facts",
    };
  }
  if (intent === "howto_evaluator") {
    return {
      answer: "Change an evaluator from Admin → Evaluators, or when creating/assigning the Task Book or Assignment. Reassignment notifies the new evaluator and the member. Existing approval history stays in the audit trail.",
      links,
      source: "facts",
    };
  }
  if (intent === "howto_return") {
    return {
      answer: "Open Needs My Evaluation, select the submission, add notes that tell the member what to correct, then choose Return for Correction. The item is not complete. The member sees it under Needs Action and the return is recorded in the audit history.",
      links,
      source: "facts",
    };
  }
  if (intent === "explain_objects") {
    return {
      answer: "A Task Book is a structured development program with sections and requirements (for example a probationary book). An Assignment is a single training activity or one-off requirement. Both use the same evaluate → approve path. Nothing counts as complete until required final human approval.",
      links,
      source: "facts",
    };
  }
  if (intent === "pending_evaluations") {
    return {
      answer: pendingCount
        ? `You have ${pendingCount} requirement${pendingCount === 1 ? "" : "s"} awaiting evaluation.`
        : "No requirements are awaiting evaluation right now.",
      links,
      source: "facts",
    };
  }
  if (intent === "needs_attention") {
    const lines = [
      pendingCount ? `${pendingCount} evaluation${pendingCount === 1 ? "" : "s"} awaiting approval` : null,
      overduePeople.length ? `${overduePeople.length} member${overduePeople.length === 1 ? "" : "s"} with overdue or stalled work` : null,
    ].filter(Boolean);
    return {
      answer: lines.length
        ? `What needs attention: ${lines.join(" and ")}. ${overduePeople.slice(0, 5).map((row) => `${row.name} — ${row.currentWork}`).join(" ")}`
        : "Nothing is flagged for attention. Department work is on track.",
      links,
      source: "facts",
    };
  }
  if (intent === "due_soon") {
    return {
      answer: dueSoon.length
        ? `Due this week: ${dueSoon.map((row) => `${row.name} (${row.currentWork})`).join("; ")}.`
        : "No assignments are due in the next 7 days.",
      links,
      source: "facts",
    };
  }
  if (intent === "stalled") {
    return {
      answer: stalled.length
        ? `Stalled Task Books or Assignments: ${stalled.map((row) => `${row.name} has had no recorded activity for ${row.stalledDays} days — ${row.currentWork}`).join("; ")}.`
        : "No Task Books or Assignments have been stalled for 14 days or more.",
      links,
      source: "facts",
    };
  }
  if (intent === "summary") {
    const awaiting = facts.filter((row) => row.operationalStatus === "Awaiting Evaluation").length;
    const attention = facts.filter((row) => row.operationalStatus === "Needs Attention").length;
    const completed = facts.filter((row) => row.operationalStatus === "Completed").length;
    return {
      answer: `Department progress: ${facts.length} members with assigned work. ${awaiting} awaiting evaluation, ${attention} needing attention, ${completed} completed. This is operational status, not a performance rating.`,
      links,
      source: "facts",
    };
  }
  if (intent === "member_progress") {
    const member = findMember(facts, question);
    if (!member) {
      return {
        answer: hasPermission(ctx.role, "members.read")
          ? "I cannot determine that member's progress from the current department records. Name the member as they appear on Members."
          : "You do not have access to other members' progress.",
        links,
        source: "facts",
      };
    }
    return {
      answer: `${member.name} has completed ${member.complete} of ${member.totalRequired} requirements (${member.percent}%). ${member.pendingApproval} awaiting evaluator approval. ${member.overdue} overdue. Status: ${member.operationalStatus}.`,
      links: [...links, { label: `Open ${member.name}`, href: memberProgressPath(member.memberId) }],
      source: "facts",
    };
  }

  const safeFacts = {
    role: ctx.role,
    department: ctx.departmentName,
    page,
    members: facts.map((row) => ({
      name: row.name,
      currentWork: row.currentWork,
      percent: row.percent,
      complete: row.complete,
      totalRequired: row.totalRequired,
      pendingApproval: row.pendingApproval,
      overdue: row.overdue,
      stalledDays: row.stalledDays,
      operationalStatus: row.operationalStatus,
    })),
    allowedLinks: links,
  };

  try {
    const answer = await askOpenAi([
      { role: "developer", content: RESPONDER_AI_SYSTEM },
      {
        role: "user",
        content: `Caller: ${ctx.name} (${ctx.role}) in ${ctx.departmentName}. Current page: ${page}.\nQuestion: ${question}\n\nApplication facts (do not invent beyond this):\n${JSON.stringify(safeFacts).slice(0, 14000)}`,
      },
    ]);
    return { answer, links, source: "assistant" };
  } catch (error) {
    if (error instanceof HttpError && (error.status === 503 || error.status === 502)) {
      return {
        answer: `${AI_UNAVAILABLE_MESSAGE} From current records: ${pendingCount} awaiting evaluation and ${overduePeople.length} members needing attention.`,
        links,
        source: "unavailable",
      };
    }
    throw error;
  }
}

export type AssignmentAiDraft = {
  title: string;
  description: string;
  instructions: string;
  objectives: string[];
  evaluationSteps: string[];
  equipment: string[];
  estimatedMinutes: number | null;
};

export async function generateAssignmentDraft(ctx: AuthContext, prompt: string): Promise<AssignmentAiDraft> {
  assertPermission(ctx, "assignments.write");
  const request = prompt.trim();
  if (request.length < 10) throw new HttpError(400, "Describe the Assignment you want the assistant to draft.");
  if (request.length > 4000) throw new HttpError(400, "Assignment description is too long.");

  try {
    const text = await askOpenAi([
      {
        role: "developer",
        content: "Create an editable Fire/EMS training Assignment draft for Responder Roadmap. Return JSON only with keys title, description, instructions, objectives (string array), evaluationSteps (string array), equipment (string array), estimatedMinutes (number or null). Do not invent official standards or mark anything complete. This is a draft for human review.",
      },
      { role: "user", content: `Create a practical Assignment draft:\n\n${request}` },
    ]);
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    const parsed = JSON.parse(start >= 0 ? text.slice(start, end + 1) : text) as Partial<AssignmentAiDraft>;
    return {
      title: String(parsed.title || "Company drill").slice(0, 180),
      description: String(parsed.description || ""),
      instructions: String(parsed.instructions || ""),
      objectives: Array.isArray(parsed.objectives) ? parsed.objectives.map(String).filter(Boolean).slice(0, 12) : [],
      evaluationSteps: Array.isArray(parsed.evaluationSteps) ? parsed.evaluationSteps.map(String).filter(Boolean).slice(0, 12) : [],
      equipment: Array.isArray(parsed.equipment) ? parsed.equipment.map(String).filter(Boolean).slice(0, 12) : [],
      estimatedMinutes: typeof parsed.estimatedMinutes === "number" ? parsed.estimatedMinutes : null,
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(503, AI_UNAVAILABLE_MESSAGE);
  }
}

export function assignmentRecordHref(assignmentId: string) {
  return assignmentRecordPath(assignmentId);
}

export async function generateComponentDraft(ctx: AuthContext, kind: string, prompt: string) {
  if (ctx.role !== "TRAINING_OFFICER" && ctx.role !== "DEPARTMENT_ADMINISTRATOR") throw new HttpError(403, "Training Officer or Department Administrator required.");
  assertPermission(ctx, "classes.write");
  if (!["GRADING", "EMS_CE_LIST"].includes(kind) || prompt.trim().length < 10 || prompt.length > 4000) throw new HttpError(400, "Choose a component type and describe the draft in 10–4000 characters.");
  const schema = kind === "GRADING" ? '{"name":"...", "data":{"gradingConfig":{"writtenTestEnabled":false,"writtenTestPassPercent":null,"ccfEnabled":false,"ccfPassPercent":null},"customFields":[{"label":"...","type":"PASS_FAIL","description":"...","required":true}]}}' : '{"name":"...","data":{"ceGroups":[{"name":"...","categories":["..."]}]}}';
  try {
    const raw = await askOpenAi([{role:"developer",content:"Generate a draft reusable training component. Return JSON only matching "+schema+". Allowed grade types: TEXT, NUMBER, PERCENT, PASS_FAIL, LETTER_GRADE, SCORE_1_10, CHECKBOX. Enable standard scores only when requested with explicit thresholds. Do not invent official requirements, accreditation or mandatory CE hours. No personal data. Human review required."},{role:"user",content:prompt}]);
    const parsed = JSON.parse(raw.slice(raw.indexOf("{"),raw.lastIndexOf("}")+1));
    return validateComponentDraft(kind, parsed);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "AI could not produce a valid component draft. Try again or continue manually.");
  }
}

export async function generateTrainingTemplateDraft(ctx: AuthContext, kind: string, prompt: string) {
  if (ctx.role !== "TRAINING_OFFICER" && ctx.role !== "DEPARTMENT_ADMINISTRATOR") throw new HttpError(403, "Training Officer or Department Administrator required.");
  assertPermission(ctx, "classes.write");
  if (!["CHECKLIST","SHEET"].includes(kind) || prompt.trim().length < 10 || prompt.length > 4000) throw new HttpError(400, "Describe the draft in 10–4000 characters.");
  const schema = kind === "CHECKLIST" ? '{"title":"...","description":"...","sections":[{"title":"...","items":[{"title":"...","instructions":"..."}]}]}' : '{"name":"...","defaultTitle":"...","topic":"FIRE","creditHours":0,"notes":"..."}';
  const str = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0,max) : "";
  try {
    const raw = await askOpenAi([{role:"developer",content:"Return JSON only matching "+schema+". Create a draft for human review. Use observable skills and evaluator instructions. For sheets put objectives, equipment, safety considerations, station plan and suggested evaluation in notes. Topic must be EMS, FIRE, HAZMAT, DRIVER, CPR, OFFICER, FACILITY or OTHER. Credit hours only if explicitly requested, otherwise zero. Do not invent official standards, department policies, accreditation, IDs or personnel. Do not save or publish."},{role:"user",content:prompt}]);
    const p = JSON.parse(raw.slice(raw.indexOf("{"),raw.lastIndexOf("}")+1));
    if (kind === "CHECKLIST") {
      const draft = z.object({
        title: z.string().trim().min(1).max(120),
        description: z.string().max(1000).optional().default(""),
        sections: z.array(z.object({
          title: z.string().trim().min(1).max(120),
          items: z.array(z.object({ title: z.string().trim().min(1).max(180), instructions: z.string().max(1000).optional().default("") })).min(1).max(30),
        })).min(1).max(10),
      }).parse(p);
      return { title: draft.title, description: draft.description, sections: draft.sections.map((section, i) => ({
        id: "ai-section-" + i, title: section.title,
        items: section.items.map((item, j) => ({ id: "ai-item-" + i + "-" + j, ...item, evaluationSteps: [] })),
      })) };
    }
    const name = str(p.name,120);
    if (!name) throw new Error("Invalid template");
    const topic = ["EMS","FIRE","HAZMAT","DRIVER","CPR","OFFICER","FACILITY","OTHER"].includes(p.topic) ? String(p.topic) : "OTHER";
    const categories: Record<string,string> = {EMS:"EMS",FIRE:"COMPANY",HAZMAT:"HAZMAT",DRIVER:"DRIVER",CPR:"EMS",OFFICER:"OFFICER",FACILITY:"FACILITY",OTHER:"OTHER"};
    return {name,defaultTitle:str(p.defaultTitle,180)||name,topic,trainingCategory:categories[topic],classType:topic==="CPR"?"CPR":"GENERAL",creditHours:typeof p.creditHours==="number" && Number.isFinite(p.creditHours) && p.creditHours>=0 && p.creditHours<=24 ? Math.round(p.creditHours*4)/4 : 0,notes:str(p.notes,4000)};
  } catch(error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502,"AI could not produce a valid draft. Try again or continue manually.");
  }
}
