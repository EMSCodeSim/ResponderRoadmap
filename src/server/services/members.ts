import { activeAssignee } from "./active-assignment";
import { prisma } from "@/server/db";
import { assertFreeCapacity } from "@/server/services/free-plan";
import { writeActivity, writeAudit, HttpError } from "@/server/http";
import { assertPermission, hasPermission, type AuthContext } from "@/server/permissions";
import { credentialStatus, worstCredentialHealth, type CredentialHealth } from "@/lib/dates";
import { computeAssignmentProgress } from "@/lib/progress";
import { memberOperationalStatus } from "@/lib/member-status";
import { ROLES, type Role, type MembershipStatus } from "@/lib/constants";
import { notifyUser } from "@/server/services/inbox";

function includeMember() {
  return {
    user: true,
    assignments: {
      where: activeAssignee,
      include: {
        version: { include: { template: true, sections: { include: { requirements: true } } } },
        completions: true,
      },
    },
    credentials: true,
  } as const;
}

export function summarizeMember(
  membership: {
    id: string;
    role: string;
    status: string;
    displayName?: string | null;
    rank: string | null;
    position: string | null;
    station: string | null;
    shift: string | null;
    employeeNumber: string | null;
    joinedAt: Date;
    user: { id: string; name: string; email: string; phone: string | null };
    assignments: Array<{
      id: string;
      status: string;
      dueDate: Date | null;
      assignedDate: Date;
      version: {
        version: string;
        template: { id: string; title: string };
        sections: Array<{ requirements: Array<{ id: string; isRequired: boolean; dueOffsetDays: number | null }> }>;
      };
      completions: Array<{ requirementId: string; status: string }>;
    }>;
    credentials: Array<{
      id: string;
      credentialName: string;
      expirationDate: Date | null;
      doesNotExpire: boolean;
      verificationStatus: string;
    }>;
  },
  lastActivity: Date | null,
) {
  const assignmentSummaries = (membership.status === "ACTIVE" ? membership.assignments : []).map((assignment) => {
    const requirements = assignment.version.sections.flatMap((section) => section.requirements);
    const progress = computeAssignmentProgress({
      requirements,
      completions: assignment.completions,
      assignedDate: assignment.assignedDate,
      dueDate: assignment.dueDate,
    });
    return {
      id: assignment.id,
      taskBookTitle: assignment.version.template.title,
      version: assignment.version.version,
      status: progress.status,
      percent: progress.percent,
      pendingApproval: progress.pendingApproval,
      overdue: progress.overdue,
      complete: progress.complete,
      totalRequired: progress.totalRequired,
      dueDate: assignment.dueDate,
    };
  });

  const credentialSummaries = membership.credentials.map((credential) => ({
    ...credential,
    ...credentialStatus(credential.expirationDate, undefined, credential.doesNotExpire),
  }));

  const certHealth = worstCredentialHealth(credentialSummaries);
  const overall =
    assignmentSummaries.length === 0
      ? null
      : Math.round(assignmentSummaries.reduce((sum, item) => sum + item.percent, 0) / assignmentSummaries.length);
  const nearestDue = assignmentSummaries
    .filter((item) => item.status !== "COMPLETE" && item.dueDate)
    .map((item) => item.dueDate as Date)
    .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const currentWork = assignmentSummaries
    .filter((item) => item.status !== "COMPLETE")
    .map((item) => `${item.taskBookTitle} (${item.percent}%)`)
    .join("; ");

  return {
    id: membership.id,
    userId: membership.user.id,
    name: membership.displayName ?? membership.user.name,
    displayName: membership.displayName ?? null,
    email: membership.user.email,
    phone: membership.user.phone,
    role: membership.role,
    status: membership.status,
    rank: membership.rank,
    position: membership.position,
    station: membership.station,
    shift: membership.shift,
    employeeNumber: membership.employeeNumber,
    joinedAt: membership.joinedAt,
    lastActivity,
    overallProgress: overall,
    currentWork: currentWork || "No active work",
    dueDate: nearestDue,
    operationalStatus: memberOperationalStatus(
      assignmentSummaries.map((item) => ({
        status: item.status,
        pendingApproval: item.pendingApproval,
        overdue: item.overdue,
        percent: item.percent,
      })),
    ),
    certificationHealth: certHealth as CredentialHealth,
    activeTaskBooks: assignmentSummaries.filter((item) => item.status !== "COMPLETE"),
    assignments: assignmentSummaries,
    credentials: credentialSummaries,
  };
}

function redactRosterRowForEvaluator<T extends ReturnType<typeof summarizeMember>>(row: T): T {
  return {
    ...row,
    email: "",
    phone: null,
    employeeNumber: null,
    certificationHealth: "restricted" as T["certificationHealth"],
    credentials: [],
  };
}

export async function listMembers(
  ctx: AuthContext,
  filters: {
    query?: string;
    rank?: string;
    station?: string;
    shift?: string;
    taskBookId?: string;
    certStatus?: string;
    status?: string;
  } = {},
) {
  assertPermission(ctx, "members.read");
  if (ctx.role === "COMPANY_OFFICER" && !ctx.shift?.trim()) {
    throw new HttpError(403, "A Company Officer must have an assigned shift to view crew records.");
  }
  const memberships = await prisma.departmentMembership.findMany({
    where: { departmentId: ctx.departmentId, ...(ctx.role === "COMPANY_OFFICER" ? { shift: ctx.shift, status: "ACTIVE" } : {}) },
    include: includeMember(),
    orderBy: { user: { name: "asc" } },
  });

  const activity = await prisma.activityEvent.groupBy({
    by: ["userId"],
    where: { departmentId: ctx.departmentId, userId: { not: null } },
    _max: { timestamp: true },
  });
  const lastByUser = new Map(activity.map((item) => [item.userId, item._max.timestamp]));

  // Match the Training Hours report: completed classes, present members, credited hours or elapsed duration.
  const year = new Date().getUTCFullYear();
  const trainingClasses = await prisma.trainingClass.findMany({
    where: {
      departmentId: ctx.departmentId,
      status: "COMPLETE",
      startsAt: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
    },
    select: {
      startsAt: true,
      endsAt: true,
      creditHours: true,
      roster: {
        where: { attendance: "PRESENT", membershipId: { not: null } },
        select: { membershipId: true },
      },
    },
  });
  const hoursByMember = new Map<string, number>();
  for (const training of trainingClasses) {
    const elapsed = training.endsAt
      ? Math.max(0, (training.endsAt.getTime() - training.startsAt.getTime()) / 3_600_000)
      : 0;
    const hours = training.creditHours > 0 ? training.creditHours : Math.round(elapsed * 100) / 100;
    if (hours <= 0) continue;
    for (const attendee of training.roster) {
      if (!attendee.membershipId) continue;
      hoursByMember.set(attendee.membershipId, (hoursByMember.get(attendee.membershipId) ?? 0) + hours);
    }
  }

  let rows = memberships.map((membership) => ({
      ...summarizeMember(membership, lastByUser.get(membership.userId) ?? null),
      trainingHoursYear: year,
      trainingHours: Math.round((hoursByMember.get(membership.id) ?? 0) * 100) / 100,
    }),
  );

  rows.sort((a, b) => a.name.localeCompare(b.name));

  if (filters.query) {
    const q = filters.query.toLowerCase();
    rows = rows.filter(
      (row) =>
        row.name.toLowerCase().includes(q) ||
        (ctx.role !== "EVALUATOR" && row.email.toLowerCase().includes(q)) ||
        (row.rank || "").toLowerCase().includes(q) ||
        (row.station || "").toLowerCase().includes(q),
    );
  }
  if (filters.rank) rows = rows.filter((row) => row.rank === filters.rank);
  if (filters.station) rows = rows.filter((row) => row.station === filters.station);
  if (filters.shift) rows = rows.filter((row) => row.shift === filters.shift);
  if (filters.status) rows = rows.filter((row) => row.status === filters.status);
  if (filters.taskBookId) {
    const allowed = new Set(
      memberships
        .filter((m) => m.assignments.some((a) => a.version.template.id === filters.taskBookId))
        .map((m) => m.id),
    );
    rows = rows.filter((row) => allowed.has(row.id));
  }
  if (filters.certStatus && hasPermission(ctx.role, "credentials.read")) {
    rows = rows.filter((row) => row.certificationHealth === filters.certStatus);
  }

  if (ctx.role === "EVALUATOR") {
    rows = rows.map(redactRosterRowForEvaluator);
  }

  return {
    members: rows,
    facets: {
      ranks: [...new Set(memberships.map((m) => m.rank).filter(Boolean))] as string[],
      stations: [...new Set(memberships.map((m) => m.station).filter(Boolean))] as string[],
      shifts: [...new Set(memberships.map((m) => m.shift).filter(Boolean))] as string[],
    },
  };
}

export async function getMember(ctx: AuthContext, membershipId: string) {
  if (ctx.role === "MEMBER" && ctx.membershipId !== membershipId) {
    throw new HttpError(403, "You can only view your own profile.");
  }
  if (ctx.role !== "MEMBER") assertPermission(ctx, "members.read");
  if (ctx.role === "COMPANY_OFFICER" && !ctx.shift?.trim()) {
    throw new HttpError(403, "A Company Officer must have an assigned shift to view crew records.");
  }

  const membership = await prisma.departmentMembership.findFirst({
    where: { id: membershipId, departmentId: ctx.departmentId, ...(ctx.role === "COMPANY_OFFICER" ? { shift: ctx.shift } : {}) },
    include: {
      user: true,
      notes: { include: { author: true }, orderBy: { createdAt: "desc" } },
      assignments: {
        include: {
          assignedBy: true,
          evaluator: true,
          supervisor: true,
          version: { include: { template: true, sections: { orderBy: { sortOrder: "asc" }, include: { requirements: { orderBy: { sortOrder: "asc" } } } } } },
          completions: { include: { evidence: true, signOffs: { include: { evaluator: true }, orderBy: { signedAt: "desc" } } } },
        },
        orderBy: { assignedDate: "desc" },
      },
      credentials: { include: { credentialType: true }, orderBy: { credentialName: "asc" } },
    },
  });
  if (!membership) throw new HttpError(404, "Member not found.");

  const events = await prisma.activityEvent.findMany({
    where: { departmentId: ctx.departmentId, userId: membership.userId },
    include: { user: true },
    orderBy: { timestamp: "desc" },
    take: 50,
  });

  const summary = summarizeMember(
    {
      ...membership,
      assignments: membership.assignments.map((assignment) => ({
        ...assignment,
        version: assignment.version,
        completions: assignment.completions,
      })),
    },
    events[0]?.timestamp ?? null,
  );

  const evidence = membership.assignments.flatMap((assignment) =>
    assignment.completions.flatMap((completion) => {
      const requirement = assignment.version.sections
        .flatMap((section) => section.requirements)
        .find((item) => item.id === completion.requirementId);
      return completion.evidence.map((item) => ({
        ...item,
        requirementTitle: requirement?.title ?? "Requirement",
        taskBookTitle: assignment.version.template.title,
        memberNotes: completion.memberNotes,
      }));
    }),
  );

  const isSelf = ctx.membershipId === membershipId;
  const canSeeCredentials = isSelf || hasPermission(ctx.role, "credentials.read");
  const canSeeDepartmentNotes = hasPermission(ctx.role, "notes.write");
  const canSeeFullActivity = ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR" || isSelf;
  const restrictedSummary =
    ctx.role === "EVALUATOR" && !isSelf
      ? {
          ...summary,
          email: "",
          phone: null,
          employeeNumber: null,
          certificationHealth: "restricted" as typeof summary.certificationHealth,
          credentials: [],
        }
      : summary;

  return {
    ...restrictedSummary,
    notes: canSeeDepartmentNotes
      ? membership.notes.map((note) => ({
          id: note.id,
          body: note.body,
          createdAt: note.createdAt,
          authorName: note.author.name,
        }))
      : [],
    assignmentDetails: (membership.status === "ACTIVE" ? membership.assignments : []).map((assignment) => {
      const requirements = assignment.version.sections.flatMap((section) => section.requirements);
      const progress = computeAssignmentProgress({
        requirements,
        completions: assignment.completions,
        assignedDate: assignment.assignedDate,
        dueDate: assignment.dueDate,
      });
      return {
        id: assignment.id,
        taskBookTitle: assignment.version.template.title,
        templateId: assignment.version.template.id,
        version: assignment.version.version,
        assignedDate: assignment.assignedDate,
        dueDate: assignment.dueDate,
        assignedByName: assignment.assignedBy.name,
        evaluatorName: assignment.evaluator?.name ?? null,
        supervisorName: assignment.supervisor?.name ?? null,
        notes: ctx.role === "EVALUATOR" && !isSelf ? "" : assignment.notes,
        progress,
        sections: assignment.version.sections.map((section) => ({
          id: section.id,
          title: section.title,
          description: section.description,
          requirements: section.requirements.map((requirement) => {
            const completion = assignment.completions.find((item) => item.requirementId === requirement.id);
            return {
              ...requirement,
              internalNotes: ctx.role === "DEPARTMENT_ADMINISTRATOR" || ctx.role === "TRAINING_OFFICER" ? requirement.internalNotes : "",
              objectives: JSON.parse(requirement.objectivesJson || "[]"),
              completion: completion
                ? {
                    id: completion.id,
                    status: completion.status,
                    memberNotes: completion.memberNotes,
                    submittedAt: completion.submittedAt,
                    completedAt: completion.completedAt,
                    evidence: completion.evidence,
                    signOffs: completion.signOffs.map((sign) => ({
                      id: sign.id,
                      result: sign.result,
                      notes: sign.notes,
                      signedAt: sign.signedAt,
                      evaluatorName: sign.evaluator.name,
                    })),
                  }
                : null,
            };
          }),
        })),
      };
    }),
    credentialDetails: canSeeCredentials
      ? membership.credentials.map((credential) => ({
          ...credential,
          ...credentialStatus(credential.expirationDate, undefined, credential.doesNotExpire),
        }))
      : [],
    evidence,
    activity: canSeeFullActivity
      ? events.map((event) => ({
          id: event.id,
          type: event.type,
          timestamp: event.timestamp,
          metadata: JSON.parse(event.metadataJson || "{}"),
          actorName: event.user?.name ?? null,
        }))
      : [],
  };
}

type TrainingCredit = { category: string; hours: number };

function parseTrainingCredits(raw: string): { credits: TrainingCredit[]; malformed: boolean } {
  try {
    const parsed: unknown = JSON.parse(raw || "[]");
    if (!Array.isArray(parsed)) return { credits: [], malformed: true };
    const credits: TrainingCredit[] = [];
    for (const value of parsed) {
      if (!value || typeof value !== "object") return { credits: [], malformed: true };
      const item = value as Record<string, unknown>;
      if (typeof item.category !== "string" || !item.category.trim() || typeof item.hours !== "number" || !Number.isFinite(item.hours) || item.hours < 0) {
        return { credits: [], malformed: true };
      }
      if (item.hours > 0) credits.push({ category: item.category.trim(), hours: Math.round(item.hours * 100) / 100 });
    }
    return { credits, malformed: false };
  } catch {
    return { credits: [], malformed: true };
  }
}

/** Paginated, department-scoped transcript for the web member profile. */
export async function getMemberTrainingHistory(
  ctx: AuthContext,
  membershipId: string,
  filters: { start?: string; end?: string; cursor?: string; limit?: string } = {},
) {
  if (ctx.role === "MEMBER" && ctx.membershipId !== membershipId) throw new HttpError(403, "You can only view your own training history.");
  if (ctx.role !== "MEMBER") assertPermission(ctx, "members.read");
  if (ctx.role === "COMPANY_OFFICER" && !ctx.shift?.trim()) throw new HttpError(403, "A Company Officer must have an assigned shift to view crew records.");

  const member = await prisma.departmentMembership.findFirst({
    where: { id: membershipId, departmentId: ctx.departmentId, ...(ctx.role === "COMPANY_OFFICER" ? { shift: ctx.shift } : {}) },
    select: { id: true, rank: true, position: true, user: { select: { name: true } }, department: { select: { name: true } } },
  });
  if (!member) throw new HttpError(404, "Member not found.");

  const date = (value: string | undefined, end = false) => {
    if (!value) return undefined;
    const result = new Date(value);
    if (Number.isNaN(result.getTime())) throw new HttpError(400, "Choose valid transcript dates.");
    if (end && /^\d{4}-\d{2}-\d{2}$/.test(value)) result.setUTCHours(23, 59, 59, 999);
    return result;
  };
  const start = date(filters.start);
  const end = date(filters.end, true);
  if (start && end && start > end) throw new HttpError(400, "The start date must be before the end date.");
  const limit = Math.min(100, Math.max(1, Number.parseInt(filters.limit || "50", 10) || 50));
  const where = {
    departmentId: ctx.departmentId,
    status: "COMPLETE",
    ...(start || end ? { startsAt: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } } : {}),
    roster: { some: { membershipId, attendance: "PRESENT" } },
  };
  const [recoveryItems, ceComponents, expectationProfiles] = await Promise.all([
    prisma.trainingRecoveryItem.findMany({ where: { departmentId: ctx.departmentId, expiresAt: { gt: new Date() }, entityType: "TRAINING_SHEET" }, select: { entityId: true } }),
    prisma.trainingSheetComponentTemplate.findMany({ where: { departmentId: ctx.departmentId, kind: "EMS_CE_LIST", archived: false }, select: { name: true, dataJson: true } }),
    prisma.trainingExpectation.findMany({ where: { departmentId: ctx.departmentId, active: true }, select: { name: true, matchRanksJson: true, matchPositionsJson: true, annualHoursJson: true } }),
  ]);
  const removedIds = recoveryItems.map((item) => item.entityId);
  const activeExpectations = expectationProfiles.filter((profile) => {
    try {
      const ranks = JSON.parse(profile.matchRanksJson) as string[];
      const positions = JSON.parse(profile.matchPositionsJson) as string[];
      if (!Array.isArray(ranks) || !Array.isArray(positions)) return false;
      const rankMatches = !ranks.length || (member.rank != null && ranks.some((value) => value.toUpperCase() === member.rank?.toUpperCase()));
      const positionMatches = !positions.length || (member.position != null && positions.some((value) => value.toUpperCase() === member.position?.toUpperCase()));
      return rankMatches && positionMatches;
    } catch { return false; }
  });
  const isFullCalendarYear = Boolean(start && end && start.getUTCMonth() === 0 && start.getUTCDate() === 1 && end.getUTCMonth() === 11 && end.getUTCDate() === 31 && start.getUTCFullYear() === end.getUTCFullYear());
  const requirementHours = isFullCalendarYear && activeExpectations.length === 1 ? (() => {
    try {
      const parsed = JSON.parse(activeExpectations[0].annualHoursJson) as Record<string, unknown>;
      return Object.entries(parsed).reduce<Record<string, number>>((result, [category, amount]) => {
        const number = Number(amount);
        if (Number.isFinite(number) && number > 0) result[category.toUpperCase()] = number;
        return result;
      }, {});
    } catch { return {}; }
  })() : null;

  const summaryRows = await prisma.trainingClass.findMany({
    where: { ...where, ...(removedIds.length ? { id: { notIn: removedIds } } : {}) },
    select: { id: true, title: true, startsAt: true, endsAt: true, creditHours: true, trainingCategory: true, ceCreditsJson: true },
    orderBy: [{ startsAt: "desc" }, { id: "desc" }],
  });
  const discrepancies: Array<{ classId: string; title: string; message: string }> = [];
  const summaries = summaryRows.map((row) => {
    const elapsedHours = row.endsAt ? Math.max(0, (row.endsAt.getTime() - row.startsAt.getTime()) / 3_600_000) : 0;
    const hours = Math.round((row.creditHours > 0 ? row.creditHours : elapsedHours) * 100) / 100;
    const parsed = parseTrainingCredits(row.ceCreditsJson);
    const allocated = parsed.credits.reduce((sum, item) => sum + item.hours, 0);
    let ceCredits = parsed.credits;
    if (parsed.malformed) {
      discrepancies.push({ classId: row.id, title: row.title, message: "Historical CE allocation is malformed; no CE credit was included." });
      ceCredits = [];
    } else if (allocated > hours + 0.001) {
      discrepancies.push({ classId: row.id, title: row.title, message: "Historical CE allocation exceeds eligible class hours; no CE credit was included." });
      ceCredits = [];
    }
    return { ...row, hours, ceCredits };
  });
  const validCursor = filters.cursor && summaries.some((row) => row.id === filters.cursor) ? filters.cursor : undefined;
  const pageRows = await prisma.trainingClass.findMany({
    where: { ...where, ...(removedIds.length ? { id: { notIn: removedIds } } : {}) },
    ...(validCursor ? { cursor: { id: validCursor }, skip: 1 } : {}),
    take: limit + 1,
    select: { id: true, title: true, startsAt: true, endsAt: true, creditHours: true, trainingCategory: true, ceCreditsJson: true,
      createdBy: { select: { name: true } }, proctors: { include: { user: { select: { name: true } } } },
      roster: { where: { membershipId, attendance: "PRESENT" }, select: { attendance: true, finalResult: true, writtenScore: true, ccfScore: true,
        skillResults: { include: { requirement: { select: { title: true } }, evaluator: { select: { name: true } } } } } },
    },
    orderBy: [{ startsAt: "desc" }, { id: "desc" }],
  });
  const hasMore = pageRows.length > limit;
  const page = (hasMore ? pageRows.slice(0, limit) : pageRows).map((row) => {
    const summary = summaries.find((item) => item.id === row.id);
    const attendance = row.roster[0];
    return {
      id: row.id, title: row.title, date: row.startsAt, trainingCategory: row.trainingCategory,
      hours: summary?.hours ?? 0, ceCredits: summary?.ceCredits ?? [],
      instructors: [...new Set(row.proctors.map((item) => item.user.name).filter(Boolean))].join(", ") || row.createdBy.name,
      attendance: attendance?.attendance || "PRESENT", finalResult: attendance?.finalResult || null,
      writtenScore: attendance?.writtenScore ?? null, ccfScore: attendance?.ccfScore ?? null,
      evaluations: attendance?.skillResults.map((result) => ({ title: result.requirement.title, result: result.result, evaluator: result.evaluator.name, evaluatedAt: result.evaluatedAt })) ?? [],
    };
  });
  const trainingHours = summaries.reduce((sum, row) => sum + row.hours, 0);
  const ceByCategory = new Map<string, number>();
  const hoursByTrainingCategory = new Map<string, number>();
  const classCountByCeCategory = new Map<string, number>();
  for (const row of summaries) {
    const trainingCategoryKey = row.trainingCategory.trim().toUpperCase();
    hoursByTrainingCategory.set(trainingCategoryKey, (hoursByTrainingCategory.get(trainingCategoryKey) || 0) + row.hours);
    for (const allocation of row.ceCredits) {
      ceByCategory.set(allocation.category, (ceByCategory.get(allocation.category) || 0) + allocation.hours);
      classCountByCeCategory.set(allocation.category, (classCountByCeCategory.get(allocation.category) || 0) + 1);
    }
  }
  const ceGroups = ceComponents.flatMap((component) => {
    try {
      const data = JSON.parse(component.dataJson) as { ceGroups?: Array<{ name?: string; categories?: string[] }> };
      return (data.ceGroups || []).map((group) => ({ name: group.name || component.name, categories: group.categories || [] }));
    } catch { return []; }
  });
  const ceCategoryTotals = [...ceByCategory].map(([category, hours]) => ({ category, hours: Math.round(hours * 100) / 100, classes: classCountByCeCategory.get(category) || 0 }));
  const groupsForCategory = new Map<string, string[]>();
  for (const group of ceGroups) for (const category of group.categories) groupsForCategory.set(category, [...(groupsForCategory.get(category) || []), group.name]);
  const ceGroupTotalsMap = new Map<string, number>();
  for (const group of ceGroups) if (!ceGroupTotalsMap.has(group.name)) ceGroupTotalsMap.set(group.name, 0);
  for (const [category, hours] of ceByCategory) {
    const directGroups = groupsForCategory.get(category) || [];
    const groupNames = [...new Set(directGroups.length ? directGroups : ceGroups.filter((group) => {
      const prefix = `${group.name} — `;
      return category.startsWith(prefix) && group.categories.includes(category.slice(prefix.length));
    }).map((group) => group.name))];
    const bucket = groupNames.length === 1 ? groupNames[0] : groupNames.length > 1 ? "Ambiguous current group mapping" : "Unmapped historical categories";
    ceGroupTotalsMap.set(bucket, (ceGroupTotalsMap.get(bucket) || 0) + hours);
  }
  const ceGroupTotals = [...ceGroupTotalsMap].map(([name, hours]) => ({ name, hours: Math.round(hours * 100) / 100 }));
  const requiredHours = requirementHours ? Object.values(requirementHours).reduce((sum, hours) => sum + hours, 0) : null;
  const earnedRequiredHours = requirementHours ? Object.keys(requirementHours).reduce((sum, category) => sum + (hoursByTrainingCategory.get(category) || 0), 0) : 0;

  // Record a successful authorized transcript retrieval for onboarding evidence.
  if ((ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR") && page.length > 0) {
    try {
      const approved = await prisma.trainingClass.findFirst({
        where: { departmentId: ctx.departmentId, id: { in: page.map(row => row.id) }, status: "COMPLETE", instructorApprovedAt: { not: null }, roster: { some: { membershipId, attendance: "PRESENT" } } },
        select: { id: true, instructorApprovedAt: true },
      });
      if (approved?.instructorApprovedAt) {
        const existing = await prisma.activityEvent.findFirst({ where: { departmentId: ctx.departmentId, type: "ONBOARDING_TRANSCRIPT_REVIEW", referenceId: approved.id, timestamp: { gte: approved.instructorApprovedAt } }, select: { id: true } });
        if (!existing) await prisma.activityEvent.create({ data: { departmentId: ctx.departmentId, type: "ONBOARDING_TRANSCRIPT_REVIEW", referenceId: approved.id } });
      }
    } catch { /* Analytics must not prevent access to training records. */ }
  }

  return {
    departmentName: member.department.name, memberName: member.user.name,
    records: page, nextCursor: hasMore ? page.at(-1)?.id ?? null : null,
    summary: {
      totalTrainingHours: Math.round(trainingHours * 100) / 100,
      totalCeHours: Math.round([...ceByCategory.values()].reduce((sum, hours) => sum + hours, 0) * 100) / 100,
      completedClasses: summaries.length,
      byTrainingCategory: [...hoursByTrainingCategory].map(([category, hours]) => ({ category, hours: Math.round(hours * 100) / 100 })),
      byCeGroup: ceGroupTotals,
      byCeCategory: ceCategoryTotals,
      requiredHours,
      remainingHours: requiredHours == null ? null : Math.max(0, Math.round((requiredHours - earnedRequiredHours) * 100) / 100),
    },
    discrepancies,
  };
}

export async function updateMember(
  ctx: AuthContext,
  membershipId: string,
  input: {
    role?: Role;
    status?: MembershipStatus;
    displayName?: string | null;
    rank?: string | null;
    position?: string | null;
    station?: string | null;
    shift?: string | null;
    employeeNumber?: string | null;
  },
) {
  assertPermission(ctx, "members.write");
  if (input.displayName != null && (typeof input.displayName !== "string" || input.displayName.trim().length > 120)) {
    throw new HttpError(400, "Department display name must be 120 characters or fewer.");
  }
  const displayName = input.displayName === undefined ? undefined : input.displayName?.trim() || null;
  if (input.role !== undefined && !ROLES.includes(input.role)) throw new HttpError(400, "Choose a valid department role.");
  const membership = await prisma.departmentMembership.findFirst({
    where: { id: membershipId, departmentId: ctx.departmentId },
  });
  if (!membership) throw new HttpError(404, "Member not found.");
  if (input.status === "INACTIVE" && membership.id === ctx.membershipId) {
    throw new HttpError(400, "You cannot remove your own department membership.");
  }
  if (input.status === "INACTIVE" && membership.role === "DEPARTMENT_ADMINISTRATOR") {
    assertPermission(ctx, "roles.write");
  }
  if (input.role && input.role !== membership.role) {
    assertPermission(ctx, "roles.write");
  }
  const updated = await prisma.$transaction(async (tx) => {
    if (input.status === "ACTIVE" && membership.status !== "ACTIVE") await assertFreeCapacity(tx, ctx.departmentId);
    return tx.departmentMembership.update({
    where: { id: membership.id },
    data: {
      role: input.role,
      status: input.status,
      displayName,
      rank: input.rank,
      position: input.position,
      station: input.station,
      shift: input.shift,
      employeeNumber: input.employeeNumber,
    },
    });
  });
  if (input.role && input.role !== membership.role) {
    await writeAudit(ctx, "membership.role_change", "DepartmentMembership", membership.id, {
      from: membership.role,
      to: input.role,
    });
  }
  if (input.status && input.status !== membership.status) {
    await writeAudit(ctx, "membership.status_change", "DepartmentMembership", membership.id, {
      from: membership.status,
      to: input.status,
    });
  }
  const fields = ["displayName", "rank", "position", "station", "shift", "employeeNumber"] as const;
  const changedFields = fields.filter((field) => input[field] !== undefined && updated[field] !== membership[field]);
  if (changedFields.length) {
    await writeAudit(ctx, "membership.details_updated", "DepartmentMembership", membership.id, { fields: changedFields });
  }
  return updated;
}

export async function addMemberNote(ctx: AuthContext, membershipId: string, body: string) {
  assertPermission(ctx, "notes.write");
  const membership = await prisma.departmentMembership.findFirst({
    where: { id: membershipId, departmentId: ctx.departmentId },
  });
  if (!membership) throw new HttpError(404, "Member not found.");
  if (!body.trim()) throw new HttpError(400, "Note text is required.");
  const note = await prisma.memberNote.create({
    data: {
      membershipId,
      departmentId: ctx.departmentId,
      authorId: ctx.userId,
      body: body.trim(),
    },
    include: { author: true },
  });
  await writeActivity(ctx.departmentId, "NOTE_ADDED", {
    userId: membership.userId,
    referenceId: note.id,
    metadata: { authorName: ctx.name },
  });
  return note;
}

export async function approveMembership(ctx: AuthContext, membershipId: string, approve: boolean) {
  assertPermission(ctx, "members.write");
  const membership = await prisma.departmentMembership.findFirst({
    where: { id: membershipId, departmentId: ctx.departmentId },
    include: { user: { select: { name: true } } },
  });
  if (!membership) throw new HttpError(404, "Member not found.");
  const updated = await prisma.$transaction(async (tx) => {
    if (approve && membership.status !== "ACTIVE") await assertFreeCapacity(tx, ctx.departmentId);
    return tx.departmentMembership.update({
      where: { id: membership.id },
      data: { status: approve ? "ACTIVE" : "REJECTED" },
    });
  });
  await writeAudit(ctx, approve ? "membership.approved" : "membership.rejected", "DepartmentMembership", membership.id, {});
  await writeActivity(ctx.departmentId, approve ? "MEMBER_APPROVED" : "MEMBER_REJECTED", {
    userId: ctx.userId,
    referenceId: membership.id,
    metadata: { actorName: ctx.name, memberName: membership.user.name },
  });
  await notifyUser({
    departmentId: ctx.departmentId,
    userId: membership.userId,
    type: approve ? "MEMBERSHIP_APPROVED" : "MEMBERSHIP_REJECTED",
    title: approve ? "Department access approved" : "Department access not approved",
    body: approve
      ? `${ctx.departmentName} approved your membership. You can now sign in to the app or website.`
      : `${ctx.departmentName} did not approve your membership request. Contact your Training Officer for help.`,
    referenceType: "DepartmentMembership",
    referenceId: membership.id,
    actionPath: approve ? "/dashboard" : "/join",
    dedupeKey: `membership-decision:${membership.id}:${approve ? "approved" : "rejected"}`,
  });
  return updated;
}
