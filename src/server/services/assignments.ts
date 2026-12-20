import { activeAssignee } from "./active-assignment";
import { readAssignmentGrading, validateGrades, type GradeValues } from "@/lib/assignment-grading";
import { prisma } from "@/server/db";
import { writeActivity, writeAudit, HttpError, parseMetadata } from "@/server/http";
import { assertPermission, canOpenAssignmentRecord, type AuthContext } from "@/server/permissions";
import { computeAssignmentProgress, requirementIsComplete } from "@/lib/progress";
import { computeUpNext, copyRequirementData, deserializeRequirement, evaluationPasses, nextApprovalLevel } from "@/lib/taskbook";
import { reviewerSeparationConflict, reviewStageForRequirement } from "@/lib/signoff";
import { bumpVersion, parseJsonArray, type SignOffResult } from "@/lib/constants";
import type { Role } from "@/lib/constants";
import { assignmentRecordPath } from "@/lib/routes";
import { notifyUser } from "@/server/services/inbox";
import { approvedEvaluatorWhere, assertApprovedEvaluator } from "@/server/services/evaluators";
import {
  classifyEvaluationBuckets,
  describeEvaluationOwnership,
  evaluationAppearsInView,
  evaluationIsActionableForViewer,
  evaluationIsFollowUpOnly,
  isEvaluationOverdue,
  evaluationTemplateKindFilter,
  normalizeEvaluationView,
  resolveAssignedReviewerId,
  resolveEvaluationEscalationHours,
  type EvaluationWorkspaceView,
} from "@/lib/evaluation-routing";

function calendarDateInTimezone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

const assignmentInclude = {
  membership: { include: { user: true } },
  assignedBy: true,
  evaluator: true,
  supervisor: true,
  version: {
    include: {
      template: true,
      sections: { orderBy: { sortOrder: "asc" as const }, include: { requirements: { orderBy: { sortOrder: "asc" as const } } } },
    },
  },
  completions: {
    include: {
      evidence: true,
      signOffs: { include: { evaluator: true }, orderBy: { signedAt: "asc" as const } },
      attempts: { include: { evaluator: true }, orderBy: { signedAt: "asc" as const } },
    },
  },
};

async function assignmentWithGraph(id: string, departmentId: string) {
  return prisma.taskBookAssignment.findFirst({
    where: { id, departmentId },
    include: assignmentInclude,
  });
}

export async function refreshAssignmentStatus(assignmentId: string) {
  const assignment = await prisma.taskBookAssignment.findUnique({
    where: { id: assignmentId },
    include: {
      version: { include: { sections: { include: { requirements: true } } } },
      completions: true,
    },
  });
  if (!assignment) return null;
  const progress = computeAssignmentProgress({
    requirements: assignment.version.sections.flatMap((section) => section.requirements),
    completions: assignment.completions,
    assignedDate: assignment.assignedDate,
    dueDate: assignment.dueDate,
  });
  return prisma.taskBookAssignment.update({
    where: { id: assignmentId },
    data: { status: progress.status },
  });
}

function toRow(assignment: NonNullable<Awaited<ReturnType<typeof assignmentWithGraph>>>) {
  const requirements = assignment.version.sections.flatMap((section) => section.requirements);
  const progress = computeAssignmentProgress({
    requirements,
    completions: assignment.completions,
    assignedDate: assignment.assignedDate,
    dueDate: assignment.dueDate,
  });
  const lastTouch = assignment.completions.reduce((latest, item) => {
    const stamp = item.submittedAt || item.completedAt;
    if (!stamp) return latest;
    return !latest || stamp > latest ? stamp : latest;
  }, null as Date | null);
  const stalledFrom = lastTouch || assignment.assignedDate;
  const stalledDays = Math.floor((Date.now() - stalledFrom.getTime()) / 86_400_000);
  return {
    id: assignment.id,
    memberId: assignment.membershipId,
    memberName: assignment.membership.user.name,
    rank: assignment.membership.rank,
    station: assignment.membership.station,
    shift: assignment.membership.shift,
    taskBookTitle: assignment.version.template.title,
    assignmentKind: assignment.version.template.templateKind === "TRAINING_TASK" ? "TRAINING_TASK" : "TASK_BOOK",
    templateId: assignment.version.template.id,
    version: assignment.version.version,
    progress: progress.percent,
    pendingApproval: progress.pendingApproval,
    overdue: progress.overdue,
    complete: progress.complete,
    totalRequired: progress.totalRequired,
    dueDate: assignment.dueDate,
    assignedDate: assignment.assignedDate,
    assignedByName: assignment.assignedBy.name,
    evaluatorName: assignment.evaluator?.name ?? null,
    evaluatorId: assignment.evaluatorId,
    supervisorName: assignment.supervisor?.name ?? null,
    supervisorId: assignment.supervisorId,
    status: progress.status,
    notes: assignment.notes,
    stalledDays: progress.status === "COMPLETE" ? 0 : stalledDays,
  };
}

function assertCanReadAssignment(ctx: AuthContext, membershipId: string) {
  if (ctx.role === "MEMBER" && ctx.membershipId !== membershipId) {
    throw new HttpError(403, "You can only view your own Task Books.");
  }
}

function assertCanOpenAssignmentRecord(ctx: AuthContext) {
  if (canOpenAssignmentRecord(ctx.role)) return;
  throw new HttpError(403, "You do not have permission to perform this action.");
}

export async function listAssignments(ctx: AuthContext) {
  assertPermission(ctx, "assignments.read");
  const assignments = await prisma.taskBookAssignment.findMany({
    where: {
      departmentId: ctx.departmentId,
      ...activeAssignee,
      ...(ctx.role === "MEMBER" ? { membershipId: ctx.membershipId } : {}),
    },
    include: assignmentInclude,
    orderBy: { assignedDate: "desc" },
  });
  return assignments.map((assignment) => toRow(assignment));
}

export async function updateAssignmentMetadata(
  ctx: AuthContext,
  assignmentId: string,
  input: { dueDate?: string | null; notes?: string },
) {
  assertPermission(ctx, "assignments.write");
  const assignment = await prisma.taskBookAssignment.findFirst({
    where: { id: assignmentId, departmentId: ctx.departmentId, ...activeAssignee },
  });
  if (!assignment) throw new HttpError(404, "Assignment not found.");
  if (assignment.status === "COMPLETE") throw new HttpError(409, "Completed assignments are locked to preserve their training history.");

  let dueDate = assignment.dueDate;
  if (input.dueDate !== undefined) {
    if (!input.dueDate) dueDate = null;
    else {
      const parsedDate = new Date(input.dueDate);
      if (Number.isNaN(parsedDate.getTime())) throw new HttpError(400, "Enter a valid assignment due date.");
      dueDate = parsedDate;
    }
  }
  const notes = input.notes === undefined ? assignment.notes : String(input.notes).trim().slice(0, 4000);
  await prisma.taskBookAssignment.update({ where: { id: assignment.id }, data: { dueDate, notes } });
  await writeAudit(ctx, "assignment.metadata.updated", "TaskBookAssignment", assignment.id, {
    dueDate: dueDate?.toISOString() ?? null,
    notesChanged: input.notes !== undefined,
  });
  const updated = await assignmentWithGraph(assignment.id, ctx.departmentId);
  if (!updated) throw new HttpError(404, "Assignment not found.");
  return toRow(updated);
}

const REVIEWER_ROLES = ["EVALUATOR", "TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"];

export function shouldStartNewAssignmentCycle(templateKind: string, existingForVersion: number) {
  return templateKind === "TRAINING_TASK" && existingForVersion > 0;
}

async function validateReviewer(ctx: AuthContext, userId: string | null | undefined, label: string) {
  if (!userId) return null;
  const membership = await prisma.departmentMembership.findFirst({
    where: {
      departmentId: ctx.departmentId,
      userId,
      status: "ACTIVE",
      role: { in: REVIEWER_ROLES },
    },
    include: { user: true },
  });
  if (!membership) {
    throw new HttpError(400, `${label} must be an active department reviewer.`);
  }
  return membership;
}

export async function createAssignments(
  ctx: AuthContext,
  input: {
    versionId?: string;
    templateId?: string;
    membershipIds?: string[];
    rank?: string;
    station?: string;
    shift?: string;
    allMembers?: boolean;
    dueDate?: string | null;
    evaluatorId?: string | null;
    supervisorId?: string | null;
    notes?: string;
    assignedDate?: string | null;
  },
  gradingSnapshotJson?: string,
) {
  if (ctx.role === "MEMBER") {
    throw new HttpError(403, "Members cannot assign Task Books.");
  }
  assertPermission(ctx, "assignments.write");
  let versionId = input.versionId;
  if (!versionId && input.templateId) {
    const version = await prisma.taskBookVersion.findFirst({
      where: { templateId: input.templateId, template: { departmentId: ctx.departmentId }, status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
    });
    if (!version) throw new HttpError(400, "Publish a Task Book version before assigning it.");
    versionId = version.id;
  }
  if (!versionId) throw new HttpError(400, "Select a Task Book to assign.");

  let version = await prisma.taskBookVersion.findFirst({
    where: { id: versionId, template: { departmentId: ctx.departmentId } },
    include: {
      template: true,
      sections: { orderBy: { sortOrder: "asc" }, include: { requirements: { orderBy: { sortOrder: "asc" } } } },
    },
  });
  if (!version) throw new HttpError(404, "Task Book version not found.");
  if (version.status !== "PUBLISHED") {
    throw new HttpError(400, "Only published Task Book versions can be assigned.");
  }

  await validateReviewer(ctx, input.evaluatorId, "Evaluator");
  await validateReviewer(ctx, input.supervisorId, "Supervisor");

  const hasIndividualTargets = Boolean(input.membershipIds?.length);
  const hasGroupTargets = Boolean(input.rank || input.station || input.shift);
  const targetsEntireDepartment = input.allMembers === true;
  if (!hasIndividualTargets && !hasGroupTargets && !targetsEntireDepartment) {
    throw new HttpError(
      400,
      "Choose individual members, a rank/station/shift group, or explicitly select the entire department.",
    );
  }
  if (targetsEntireDepartment && (hasIndividualTargets || hasGroupTargets)) {
    throw new HttpError(400, "Entire-department assignment cannot be combined with member or group filters.");
  }

  const where: {
    departmentId: string;
    status: string;
    id?: { in: string[] };
    rank?: string;
    station?: string;
    shift?: string;
  } = { departmentId: ctx.departmentId, status: "ACTIVE" };
  if (hasIndividualTargets) {
    where.id = { in: input.membershipIds! };
  } else if (!targetsEntireDepartment) {
    if (input.rank) where.rank = input.rank;
    if (input.station) where.station = input.station;
    if (input.shift) where.shift = input.shift;
  }

  const members = await prisma.departmentMembership.findMany({
    where,
    include: { user: true },
  });
  if (members.length === 0) throw new HttpError(400, "No matching members to assign.");

  const existingForVersion = await prisma.taskBookAssignment.count({
    where: { versionId: version.id, membershipId: { in: members.map((member) => member.id) } },
  });
  if (shouldStartNewAssignmentCycle(version.template.templateKind, existingForVersion)) {
    const latest = await prisma.taskBookVersion.findFirst({
      where: { templateId: version.templateId },
      orderBy: { createdAt: "desc" },
      select: { version: true, status: true },
    });
    if (latest?.status === "DRAFT") {
      throw new HttpError(409, "Publish the pending Assignment changes before assigning it again.");
    }
    const nextVersion = bumpVersion(latest?.version || version.version);
    const source = version;
    const createdVersion = await prisma.$transaction(async (tx) => {
      await tx.taskBookVersion.updateMany({
        where: { templateId: source.templateId, status: "PUBLISHED" },
        data: { status: "SUPERSEDED" },
      });
      const created = await tx.taskBookVersion.create({
        data: {
          templateId: source.templateId,
          version: nextVersion,
          status: "PUBLISHED",
          publishedAt: new Date(),
          publishedById: ctx.userId,
          changelog: "New assignment cycle",
          sections: {
            create: source.sections.map((section) => ({
              title: section.title,
              description: section.description,
              sortOrder: section.sortOrder,
              requirements: {
                create: section.requirements.map((requirement) =>
                  copyRequirementData(requirement as unknown as Record<string, unknown>),
                ),
              },
            })),
          },
        },
        include: {
          sections: { orderBy: { sortOrder: "asc" }, include: { requirements: { orderBy: { sortOrder: "asc" } } } },
        },
      });
      const requirementIds = new Map<string, string>();
      source.sections.forEach((section, sectionIndex) => {
        section.requirements.forEach((requirement, requirementIndex) => {
          const replacement = created.sections[sectionIndex]?.requirements[requirementIndex];
          if (replacement) requirementIds.set(requirement.id, replacement.id);
        });
      });
      for (let sectionIndex = 0; sectionIndex < source.sections.length; sectionIndex += 1) {
        const sourceSection = source.sections[sectionIndex];
        const createdSection = created.sections[sectionIndex];
        for (let requirementIndex = 0; requirementIndex < sourceSection.requirements.length; requirementIndex += 1) {
          const sourceRequirement = sourceSection.requirements[requirementIndex];
          const createdRequirement = createdSection?.requirements[requirementIndex];
          if (!createdRequirement) continue;
          const prerequisites = parseJsonArray(sourceRequirement.prerequisitesJson)
            .map((id) => requirementIds.get(id))
            .filter((id): id is string => Boolean(id));
          if (prerequisites.length) {
            await tx.taskBookRequirement.update({
              where: { id: createdRequirement.id },
              data: { prerequisitesJson: JSON.stringify(prerequisites) },
            });
          }
        }
      }
      return created;
    });
    const refreshedVersion = await prisma.taskBookVersion.findFirst({
      where: { id: createdVersion.id },
      include: {
        template: true,
        sections: { orderBy: { sortOrder: "asc" }, include: { requirements: { orderBy: { sortOrder: "asc" } } } },
      },
    });
    if (!refreshedVersion) throw new HttpError(500, "Unable to prepare the next assignment cycle.");
    version = refreshedVersion;
    await writeAudit(ctx, "assignment.cycle_created", "TaskBookVersion", version.id, {
      templateId: version.templateId,
      version: version.version,
      previousVersionId: source.id,
    });
  }

  const dueDate = input.dueDate ? new Date(input.dueDate) : null;
  if (dueDate && Number.isNaN(dueDate.getTime())) {
    throw new HttpError(400, "Due date is invalid.");
  }
  const assignedDate = input.assignedDate ? new Date(input.assignedDate) : new Date();
  const created = [];
  for (const member of members) {
    const existing = await prisma.taskBookAssignment.findUnique({
      where: { versionId_membershipId: { versionId: version.id, membershipId: member.id } },
    });
    if (existing) continue;
    const assignment = await prisma.taskBookAssignment.create({
      data: {
        departmentId: ctx.departmentId,
        versionId: version.id,
        membershipId: member.id,
        assignedById: ctx.userId,
        assignedDate,
        dueDate,
        evaluatorId: input.evaluatorId || null,
        supervisorId: input.supervisorId || null,
        notes: input.notes?.trim() || "",
        gradingSnapshotJson,
        status: "NOT_STARTED",
      },
    });
    created.push(assignment);
    await writeAudit(ctx, "assignment.created", "TaskBookAssignment", assignment.id, {
      memberId: member.id,
      memberUserId: member.userId,
      memberName: member.user.name,
      templateId: version.template.id,
      template: version.template.title,
      version: version.version,
      assignmentKind: version.template.templateKind === "TRAINING_TASK" ? "TRAINING_TASK" : "TASK_BOOK",
      dueDate,
      evaluatorId: input.evaluatorId || null,
      supervisorId: input.supervisorId || null,
      status: "NOT_STARTED",
    });
    await writeActivity(ctx.departmentId, "TASKBOOK_ASSIGNED", {
      userId: member.userId,
      referenceId: assignment.id,
      metadata: {
        title: version.template.title,
        memberName: member.user.name,
        actorName: ctx.name,
        version: version.version,
      },
    });
    await notifyUser({
      departmentId: ctx.departmentId,
      userId: member.userId,
      type: "ASSIGNMENT_CREATED",
      title: version.template.templateKind === "TRAINING_TASK" ? "New training assignment" : "New Task Book assigned",
      body: `${ctx.name} assigned ${version.template.title}${dueDate ? `, due ${dueDate.toLocaleDateString()}` : ""}.`,
      referenceType: "TaskBookAssignment",
      referenceId: assignment.id,
      actionPath: assignmentRecordPath(assignment.id),
      dedupeKey: `assignment-created:${assignment.id}`,
    });
  }

  await writeAudit(ctx, "assignment.batch_created", "TaskBookVersion", version.id, {
    count: created.length,
    template: version.template.title,
    version: version.version,
    evaluatorId: input.evaluatorId || null,
    supervisorId: input.supervisorId || null,
    targetMode: targetsEntireDepartment ? "ALL" : hasIndividualTargets ? "INDIVIDUAL" : "GROUP",
  });
  return { created: created.length, skipped: members.length - created.length };
}

function roleCanSignLevel(role: Role, level: string) {
  if (role === "DEPARTMENT_ADMINISTRATOR") return true;
  if (role === "TRAINING_OFFICER") {
    return ["EVALUATOR", "COMPANY_OFFICER", "SUPERVISOR", "TRAINING_OFFICER", "TRAINING_CHIEF", "FTO"].includes(level);
  }
  if (role === "EVALUATOR") {
    return ["EVALUATOR", "PRECEPTOR", "FTO"].includes(level);
  }
  return false;
}

export async function listSignOffQueue(ctx: AuthContext, filter: { view?: string; kind?: string; includeDashboardWaiting?: boolean } = {}) {
  assertPermission(ctx, "signoff.review");
  await assertApprovedEvaluator(ctx);
  const view = normalizeEvaluationView(filter.view);
  const department = await prisma.department.findUnique({
    where: { id: ctx.departmentId },
    select: { evaluationEscalationHours: true },
  });
  const escalationHours = resolveEvaluationEscalationHours(department?.evaluationEscalationHours);
  const templateKind = evaluationTemplateKindFilter(filter.kind);
  const completions = await prisma.requirementCompletion.findMany({
    where: {
      assignment: { departmentId: ctx.departmentId, ...activeAssignee },
      ...(templateKind ? { requirement: { section: { version: { template: { templateKind } } } } } : {}),
      OR: [
        { status: { in: ["SUBMITTED", "RETURNED", "APPROVED"] } },
        { signOffs: { some: { evaluatorId: ctx.userId } } },
      ],
    },
    include: {
      membership: { include: { user: true } },
      requirement: { include: { section: { include: { version: { include: { template: true } } } } } },
      evidence: true,
      signOffs: { include: { evaluator: true }, orderBy: { signedAt: "asc" } },
      attempts: { include: { evaluator: true }, orderBy: { signedAt: "asc" } },
      assignment: { include: { evaluator: true, supervisor: true } },
    },
    orderBy: { submittedAt: "asc" },
  });

  const counts: Record<EvaluationWorkspaceView, number> = {
    needs_me: 0,
    waiting: 0,
    follow_up: 0,
    completed: 0,
  };

  const mapped = completions.map((item) => {
    const parsed = deserializeRequirement(item.requirement as unknown as Record<string, unknown>);
    const logicalStage = reviewStageForRequirement({
      evaluatorSignOffRequired: parsed.evaluatorSignOffRequired,
      supervisorApprovalRequired: item.requirement.supervisorApprovalRequired,
      signOffs: item.signOffs,
      submittedAt: item.submittedAt,
    });
    const approvedRepetitions = Math.max(0, item.repetitionCount, item.status === "APPROVED" ? 1 : 0);
    const repetitionsRequired = Math.max(1, item.requirement.repetitionsRequired);
    const waitingHours = item.submittedAt
      ? Math.max(0, Math.floor((Date.now() - item.submittedAt.getTime()) / 3_600_000))
      : 0;
    const expectedLevel = nextApprovalLevel(parsed.approvalPath, item.signOffs.filter(
      (signOff) => !item.submittedAt || signOff.signedAt >= item.submittedAt,
    )) || logicalStage;
    const assignedReviewerId = resolveAssignedReviewerId({
      reviewStage: logicalStage,
      requestedEvaluatorId: item.requestedEvaluatorId,
      assignmentEvaluatorId: item.assignment.evaluatorId,
      supervisorId: item.assignment.supervisorId,
    });
    const assignedReviewerName = logicalStage === "SUPERVISOR"
      ? item.assignment.supervisor?.name ?? null
      : item.assignment.evaluator?.name ?? null;
    const escalated = isEvaluationOverdue({ status: item.status, submittedAt: item.submittedAt, escalationHours });
    const followUpOnly = evaluationIsFollowUpOnly({
      role: ctx.role,
      userId: ctx.userId,
      status: item.status,
      reviewStage: logicalStage,
      assignedReviewerId,
      submittedAt: item.submittedAt,
      escalationHours,
    });
    const canAct = evaluationIsActionableForViewer({
      role: ctx.role,
      userId: ctx.userId,
      status: item.status,
      reviewStage: logicalStage,
      assignedReviewerId,
    });
    const hasViewerSignOff = item.signOffs.some((sign) => sign.evaluatorId === ctx.userId);
    const buckets = classifyEvaluationBuckets({
      role: ctx.role,
      userId: ctx.userId,
      status: item.status,
      reviewStage: logicalStage,
      assignedReviewerId,
      submittedAt: item.submittedAt,
      escalationHours,
      hasViewerSignOff,
    });
    for (const bucket of buckets) counts[bucket] += 1;

    const ownership = describeEvaluationOwnership({
      status: item.status,
      requirementTitle: item.requirement.title,
      reviewStage: expectedLevel,
      approvalPathLength: parsed.approvalPath.length,
      escalated,
      followUpOnly,
      memberName: item.membership.user.name,
      assignedReviewerName,
      viewerRole: ctx.role,
    });
    const sameReviewerConflict = reviewerSeparationConflict({
      signOffs: item.signOffs,
      reviewerId: ctx.userId,
      approvalLevel: expectedLevel,
      submittedAt: item.submittedAt,
    });
    const latestSigned = [...item.signOffs].reverse().find((sign) => sign.result === "APPROVED" || sign.result === "PASS" || sign.result === "NEEDS_REMEDIATION" || sign.result === "RETURNED" || sign.result === "CRITICAL_FAIL");
    const latestAttempt = item.attempts[item.attempts.length - 1] || null;
    // Follow-up without assignment is oversight only — it must not become a required TO approval stage.
    const readOnly = item.status !== "SUBMITTED" || !canAct || view === "completed" || view === "waiting";

    return {
      id: item.id,
      assignmentId: item.assignmentId,
      memberName: item.membership.user.name,
      memberId: item.membershipId,
      taskBookTitle: item.requirement.section.version.template.title,
      assignmentKind: item.requirement.section.version.template.templateKind === "TRAINING_TASK" ? "TRAINING_TASK" : "TASK_BOOK",
      templateId: item.requirement.section.version.template.id,
      version: item.requirement.section.version.version,
      sectionTitle: item.requirement.section.title,
      requirementId: item.requirement.id,
      requirementTitle: item.requirement.title,
      requirementDescription: item.requirement.description,
      instructions: item.requirement.instructions,
      objectives: parseJsonArray(item.requirement.objectivesJson),
      evidenceType: item.requirement.evidenceType,
      status: item.status,
      requirementComplete: requirementIsComplete(item.requirement, item),
      evaluationStatus: requirementIsComplete(item.requirement, item) ? "FULLY_COMPLETED" : item.status === "RETURNED" ? "RETURNED" : item.status === "SUBMITTED" ? "NEEDS_APPROVAL" : "IN_PROGRESS",
      submittedAt: item.submittedAt,
      waitingHours,
      escalationHours,
      escalated,
      assignedToMe: assignedReviewerId === ctx.userId,
      assignedElsewhere: !!assignedReviewerId && assignedReviewerId !== ctx.userId,
      followUpOnly,
      canAct,
      readOnly,
      nextAction: ownership.nextAction,
      owner: ownership.owner,
      currentOwner: ownership.currentOwner,
      escalationReason: ownership.escalationReason,
      buckets,
      memberNotes: item.memberNotes,
      evidence: item.evidence,
      repetitionCount: item.repetitionCount,
      evaluationSteps: parsed.evaluationSteps,
      criticalFailures: parsed.criticalFailures,
      scoringMethod: parsed.scoringMethod,
      completionType: parsed.completionType,
      standards: parsed.standards,
      approvalPath: parsed.approvalPath,
      evaluatorNotesEnabled: item.requirement.evaluatorNotesEnabled,
      reviewStage: expectedLevel,
      sameReviewerConflict,
      sameReviewerOverrideAllowed: ctx.role === "DEPARTMENT_ADMINISTRATOR",
      approvedRepetitions,
      repetitionsRequired,
      nextRepetition: Math.min(repetitionsRequired, approvedRepetitions + 1),
      evaluatorName: item.assignment.evaluator?.name ?? null,
      supervisorName: item.assignment.supervisor?.name ?? null,
      assignedEvaluatorName: item.assignment.evaluator?.name ?? null,
      result: latestSigned?.result ?? latestAttempt?.result ?? item.status,
      signedAt: latestSigned?.signedAt ?? latestAttempt?.signedAt ?? item.completedAt,
      signedByName: latestSigned?.evaluator.name ?? latestAttempt?.evaluator.name ?? null,
      numericScore: latestAttempt?.numericScore ?? null,
      assignmentGrading: readAssignmentGrading(item.assignment.gradingSnapshotJson),
      dueDate: null as string | null,
      history: item.signOffs.map((sign) => ({
        id: sign.id,
        result: sign.result,
        notes: sign.notes,
        signedAt: sign.signedAt,
        evaluatorName: sign.evaluator.name,
        approvalLevel: sign.approvalLevel || "EVALUATOR",
      })),
      attempts: item.attempts.map((attempt) => ({
        id: attempt.id,
        result: attempt.result,
        comments: attempt.comments,
        signedAt: attempt.signedAt,
        repetitionIndex: attempt.repetitionIndex,
        evaluatorName: attempt.evaluator.name,
        stepResults: JSON.parse(attempt.stepResultsJson || "[]"),
        criticalFailures: JSON.parse(attempt.criticalFailuresJson || "[]"),
        numericScore: attempt.numericScore,
        gradingValues: attempt.gradingValuesJson ? JSON.parse(attempt.gradingValuesJson) : null,
      })),
    };
  });

  const items = mapped
    .filter((item) => evaluationAppearsInView(view, item.buckets as EvaluationWorkspaceView[]))
    .sort((a, b) => {
      if (view === "completed") {
        const aTime = a.signedAt ? new Date(a.signedAt).getTime() : 0;
        const bTime = b.signedAt ? new Date(b.signedAt).getTime() : 0;
        return bTime - aTime;
      }
      if (view === "follow_up") return b.waitingHours - a.waitingHours;
      return (a.submittedAt ? new Date(a.submittedAt).getTime() : 0) - (b.submittedAt ? new Date(b.submittedAt).getTime() : 0);
    });

  return {
    view,
    items,
    ...(filter.includeDashboardWaiting ? {
      dashboardWaiting: mapped.filter((item) => !item.buckets.includes("needs_me") && (item.buckets.includes("waiting") || item.buckets.includes("follow_up"))),
    } : {}),
    counts: {
      needsMe: counts.needs_me,
      waiting: counts.waiting,
      followUp: counts.follow_up,
      completed: counts.completed,
    },
  };
}

export async function reviewSignOff(
  ctx: AuthContext,
  completionId: string,
  input: {
    result: SignOffResult | string;
    notes?: string;
    stepResults?: Array<{ id: string; rating: string }>;
    criticalFailuresTriggered?: string[];
    numericScore?: number | null;
    gradingValues?: unknown;
    approvalLevel?: string;
    sameReviewerOverride?: boolean;
    overrideReason?: string;
  },
) {
  assertPermission(ctx, "signoff.review");
  await assertApprovedEvaluator(ctx);
  const completion = await prisma.requirementCompletion.findFirst({
    where: { id: completionId, assignment: { departmentId: ctx.departmentId, ...activeAssignee } },
    include: {
      assignment: true,
      membership: { include: { user: true } },
      requirement: { include: { section: { include: { version: { include: { template: true } } } } } },
      signOffs: { orderBy: { signedAt: "asc" } },
      attempts: true,
    },
  });
  if (!completion) throw new HttpError(404, "Submission not found.");
  if (completion.status !== "SUBMITTED") {
    throw new HttpError(409, "This submission is no longer waiting for review. Refresh the queue before acting.");
  }
  if (input.numericScore != null && (!Number.isFinite(input.numericScore) || input.numericScore < 0 || input.numericScore > 100)) {
    throw new HttpError(400, "Skill score must be between 0 and 100.");
  }

  const parsed = deserializeRequirement(completion.requirement as unknown as Record<string, unknown>);
  const path = parsed.approvalPath;
  const verdict = evaluationPasses({
    result: input.result,
    criticalFailuresTriggered: input.criticalFailuresTriggered,
  });
  if (verdict.result === "RETURNED" && !input.notes?.trim()) {
    throw new HttpError(400, "Explain what the member must correct before returning this submission.");
  }
  // A returned submission starts a new approval cycle. Prior approvals remain in
  // history, but must never satisfy the current cycle.
  const currentCycleSignOffs = completion.signOffs.filter(
    (signOff) => !completion.submittedAt || signOff.signedAt >= completion.submittedAt,
  );
  const expectedLevel = nextApprovalLevel(path, currentCycleSignOffs) || "EVALUATOR";
  if (input.approvalLevel && input.approvalLevel !== expectedLevel) {
    throw new HttpError(409, `The next required approval is ${expectedLevel.replaceAll("_", " ").toLowerCase()}. Refresh before acting.`);
  }
  const level = expectedLevel;
  if (!roleCanSignLevel(ctx.role, level)) {
    throw new HttpError(403, `Your role cannot sign the ${level.replaceAll("_", " ").toLowerCase()} level.`);
  }
  // Backend authorization must match workspace canAct rules. Training Officers may
  // complete evaluator-stage work only when they are the assigned reviewer (or a
  // configured supervisor stage). Follow-up / escalation never grants approval power.
  const logicalStage = reviewStageForRequirement({
    evaluatorSignOffRequired: completion.requirement.evaluatorSignOffRequired,
    supervisorApprovalRequired: completion.requirement.supervisorApprovalRequired,
    signOffs: completion.signOffs,
    submittedAt: completion.submittedAt,
  });
  const assignedReviewerId = resolveAssignedReviewerId({
    reviewStage: logicalStage,
    requestedEvaluatorId: completion.requestedEvaluatorId,
    assignmentEvaluatorId: completion.assignment.evaluatorId,
    supervisorId: completion.assignment.supervisorId,
  });
  if (!evaluationIsActionableForViewer({
    role: ctx.role,
    userId: ctx.userId,
    status: completion.status,
    reviewStage: logicalStage,
    assignedReviewerId,
  })) {
    throw new HttpError(
      403,
      logicalStage === "SUPERVISOR"
        ? "This approval stage belongs to the assigned supervisor or training leadership required by the approval path."
        : "Only the assigned or authorized evaluator for this stage can record the approval. Follow-up is not an approval stage.",
    );
  }
  let gradingValues: GradeValues | undefined;
  const grading = readAssignmentGrading(completion.assignment.gradingSnapshotJson);
  if (grading && logicalStage !== "SUPERVISOR" && verdict.result !== "NOT_EVALUATED") {
    try { gradingValues = validateGrades(grading, input.gradingValues, verdict.passed); }
    catch (error) { throw new HttpError(400, error instanceof Error ? error.message : "Invalid grade."); }
  }
  const sameReviewerConflict = reviewerSeparationConflict({
    signOffs: completion.signOffs,
    reviewerId: ctx.userId,
    approvalLevel: level,
    submittedAt: completion.submittedAt,
  });
  const overrideReason = input.overrideReason?.trim().slice(0, 500) || "";
  const separationOverride = verdict.passed && sameReviewerConflict && input.sameReviewerOverride === true;
  if (verdict.passed && sameReviewerConflict) {
    if (ctx.role !== "DEPARTMENT_ADMINISTRATOR") {
      throw new HttpError(409, "A different reviewer must complete the next approval stage.");
    }
    if (!separationOverride || !overrideReason) {
      throw new HttpError(400, "Enter a reason to use the administrator same-reviewer override.");
    }
  }
  const recordedNotes = [
    input.notes?.trim(),
    separationOverride ? `Administrator same-reviewer override: ${overrideReason}` : "",
  ].filter(Boolean).join("\n\n");

  const nextRepIndex = completion.repetitionCount + 1;
  let nextStatus = completion.status;
  let repetitionCount = completion.repetitionCount;
  let completedAt = completion.completedAt;
  if (!verdict.passed) {
    nextStatus = verdict.result === "NOT_EVALUATED" ? "SUBMITTED" : "RETURNED";
  } else {
    const remaining = nextApprovalLevel(path, [...currentCycleSignOffs, { result: "APPROVED", approvalLevel: level }]);
    if (remaining) {
      nextStatus = "SUBMITTED";
    } else {
      repetitionCount = completion.repetitionCount + 1;
      const needed = Math.max(1, completion.requirement.repetitionsRequired);
      if (repetitionCount >= needed) {
        nextStatus = "APPROVED";
        completedAt = new Date();
      } else {
        nextStatus = "IN_PROGRESS";
      }
    }
  }

  const { attempt, signOff } = await prisma.$transaction(async (tx) => {
    const attempt = await tx.evaluationAttempt.create({
      data: {
        departmentId: ctx.departmentId,
        completionId: completion.id,
        repetitionIndex: nextRepIndex,
        evaluatorId: ctx.userId,
        result: verdict.result,
        stepResultsJson: JSON.stringify(input.stepResults ?? []),
        criticalFailuresJson: JSON.stringify(input.criticalFailuresTriggered ?? []),
        comments: recordedNotes,
        numericScore: input.numericScore ?? null,
        gradingValuesJson: gradingValues ? JSON.stringify(gradingValues) : undefined,
      },
    });

    const signOff = await tx.signOff.create({
      data: {
        completionId: completion.id,
        evaluatorId: ctx.userId,
        result: verdict.result,
        notes: recordedNotes,
        approvalLevel: level,
        repetitionIndex: nextRepIndex,
        attemptId: attempt.id,
      },
    });

    const claimed = await tx.requirementCompletion.updateMany({
      where: { id: completion.id, status: "SUBMITTED" },
      data: { status: nextStatus, completedAt, repetitionCount },
    });
    if (claimed.count !== 1) {
      throw new HttpError(409, "Another reviewer already acted on this submission. Refresh the queue.");
    }
    return { attempt, signOff };
  });

  await refreshAssignmentStatus(completion.assignmentId);
  await writeAudit(ctx, "signoff.recorded", "SignOff", signOff.id, {
    result: verdict.result,
    requirement: completion.requirement.title,
    memberId: completion.membershipId,
    level,
    attemptId: attempt.id,
    fromStatus: completion.status,
    toStatus: nextStatus,
    approvedRepetitions: repetitionCount,
    separationOverride,
    overrideReason: separationOverride ? overrideReason : undefined,
  });
  await writeActivity(ctx.departmentId, nextStatus === "RETURNED" ? "REQUIREMENT_RETURNED" : "REQUIREMENT_SIGNED", {
    userId: completion.membership.userId,
    referenceId: signOff.id,
    metadata: {
      actorName: ctx.name,
      memberName: completion.membership.user.name,
      requirement: completion.requirement.title,
      taskBook: completion.requirement.section.version.template.title,
      result: verdict.result,
    },
  });
  await notifyUser({
    departmentId: ctx.departmentId,
    userId: completion.membership.userId,
    type: nextStatus === "RETURNED" ? "SUBMISSION_RETURNED" : nextStatus === "APPROVED" ? "SUBMISSION_APPROVED" : "APPROVAL_PROGRESS",
    title: nextStatus === "RETURNED" ? "Corrections required" : nextStatus === "APPROVED" ? "Requirement approved" : "Approval recorded",
    body: nextStatus === "RETURNED"
      ? `${completion.requirement.title}: ${input.notes?.trim()}`
      : nextStatus === "APPROVED"
        ? `${completion.requirement.title} received final approval.`
        : `${completion.requirement.title} advanced to the next approval level.`,
    referenceType: "RequirementCompletion",
    referenceId: completion.id,
    actionPath: assignmentRecordPath(completion.assignmentId),
    dedupeKey: `review:${signOff.id}`,
  });
  if (nextStatus === "SUBMITTED" && verdict.passed) {
    const recipients = completion.assignment.supervisorId
      ? [{ userId: completion.assignment.supervisorId }]
      : await prisma.departmentMembership.findMany({
          where: { departmentId: ctx.departmentId, status: "ACTIVE", role: { in: ["TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"] } },
          select: { userId: true },
        });
    for (const recipient of recipients) {
      await notifyUser({
        departmentId: ctx.departmentId,
        userId: recipient.userId,
        type: "SUPERVISOR_APPROVAL_REQUESTED",
        title: "Supervisor approval requested",
        body: `${completion.membership.user.name}'s ${completion.requirement.title} is ready for final approval.`,
        referenceType: "RequirementCompletion",
        referenceId: completion.id,
        actionPath: "/evaluate",
        dedupeKey: `supervisor-requested:${signOff.id}`,
      });
    }
  }
  return { signOff, attempt, status: nextStatus, repetitionCount };
}

export async function submitRequirement(
  ctx: AuthContext,
  assignmentId: string,
  requirementId: string,
  input: {
    notes?: string;
    evidence?: Array<{ type: string; description?: string; fileUrl?: string | null }>;
    hours?: number;
    evaluatorId?: string | null;
    clientRequestId?: string | null;
    classSkillResultId?: string | null;
  } = {},
) {
  assertPermission(ctx, "assignments.write");
  const assignment = await assignmentWithGraph(assignmentId, ctx.departmentId);
  if (!assignment || assignment.membership.status !== "ACTIVE") throw new HttpError(404, "Assignment not found.");
  assertCanReadAssignment(ctx, assignment.membershipId);
  if (ctx.role === "MEMBER" && ctx.membershipId !== assignment.membershipId) {
    throw new HttpError(403, "You can only submit your own Task Book work.");
  }
  if (input.evaluatorId) {
    const requestedEvaluator = await prisma.departmentMembership.findFirst({
      where: { ...approvedEvaluatorWhere(ctx.departmentId), userId: input.evaluatorId },
      select: { id: true },
    });
    if (!requestedEvaluator) {
      throw new HttpError(400, "Choose an active, approved evaluator from this department.");
    }
  }

  const requirement = assignment.version.sections.flatMap((section) => section.requirements).find((item) => item.id === requirementId);
  if (!requirement) throw new HttpError(404, "Requirement not found on this Task Book version.");
  const parsed = deserializeRequirement(requirement as unknown as Record<string, unknown>);
  const existing = assignment.completions.find((item) => item.requirementId === requirementId);
  const clientRequestId = input.clientRequestId?.trim().slice(0, 120) || null;
  if (clientRequestId && existing?.lastSubmissionRequestId === clientRequestId) {
    return {
      ...(await getAssignmentDetail(ctx, assignmentId)),
      submissionReceipt: {
        receiptId: existing.id,
        clientRequestId,
        assignmentId,
        requirementId,
        status: existing.status,
        recordedAt: existing.submittedAt,
        replayed: true,
      },
    };
  }
  const repetitionsRequired = Math.max(1, requirement.repetitionsRequired);
  const currentRepetitionCount = Math.max(0, existing?.repetitionCount ?? 0);
  if (existing?.status === "APPROVED" && currentRepetitionCount >= repetitionsRequired) {
    throw new HttpError(409, "This requirement is fully approved and cannot be overwritten.");
  }
  if (existing?.status === "SUBMITTED") {
    throw new HttpError(409, "This requirement is already waiting for department review.");
  }
  const unmet = parsed.prerequisites.filter((id) => {
    const prerequisite = assignment.version.sections.flatMap((section) => section.requirements).find((item) => item.id === id);
    const other = assignment.completions.find((item) => item.requirementId === id);
    if (!prerequisite) return true;
    return !requirementIsComplete(prerequisite, other);
  });
  if (unmet.length) {
    throw new HttpError(400, "Complete the required prior tasks before submitting this one.");
  }

  if (repetitionsRequired > 1 && currentRepetitionCount > 0 && existing) {
    const previousPerformanceSignOff = [...existing.signOffs]
      .reverse()
      .find((signOff) => signOff.result === "APPROVED");
    if (previousPerformanceSignOff) {
      const department = await prisma.department.findUnique({
        where: { id: ctx.departmentId },
        select: { timezone: true },
      });
      const timezone = department?.timezone || "UTC";
      if (
        calendarDateInTimezone(previousPerformanceSignOff.signedAt, timezone) ===
        calendarDateInTimezone(new Date(), timezone)
      ) {
        throw new HttpError(400, "Each required performance must be signed on a different calendar day.");
      }
    }
  }

  if (parsed.maxAttempts) {
    const attempts = existing?.attempts.length ?? 0;
    const maxAttempts = Number(parsed.maxAttempts);
    if (Number.isFinite(maxAttempts) && attempts >= maxAttempts && existing?.status === "RETURNED") {
      throw new HttpError(400, "Maximum evaluation attempts have been reached.");
    }
  }

  // A Training Sheet result may be attached only by the member it documents,
  // for the exact same published requirement. Do not treat it as Task Book approval.
  const approvedLinks = input.classSkillResultId
    ? await prisma.skillEvidenceEquivalency.findMany({
        where: { departmentId: ctx.departmentId, targetRequirementId: requirementId, revokedAt: null },
        select: { id: true, sourceRequirementId: true },
      })
    : [];
  const approvedSourceIds = approvedLinks.map((item) => item.sourceRequirementId);
  const linkedClassResult = input.classSkillResultId
    ? await prisma.trainingClassSkillResult.findFirst({
        where: {
          id: input.classSkillResultId,
          requirementId: { in: [requirementId, ...approvedSourceIds] },
          result: "PASS",
          enrollment: {
            membershipId: assignment.membershipId,
            attendance: "PRESENT",
            class: { departmentId: ctx.departmentId, status: "COMPLETE", instructorApprovedAt: { not: null } },
          },
        },
        include: { enrollment: { include: { class: { select: { id: true, title: true } } } } },
      })
    : null;
  const approvedLink = linkedClassResult && linkedClassResult.requirementId !== requirementId
    ? approvedLinks.find((item) => item.sourceRequirementId === linkedClassResult.requirementId)
    : null;
  if (input.classSkillResultId && !linkedClassResult) {
    throw new HttpError(400, "Choose a finalized, instructor-approved Training Sheet pass for this same member and skill.");
  }

  const submittedRepetition = Math.min(repetitionsRequired, currentRepetitionCount + 1);
  const needsReview = parsed.evaluatorSignOffRequired || requirement.supervisorApprovalRequired;
  const storedRepetitionCount = needsReview ? currentRepetitionCount : submittedRepetition;
  const nextStatus = needsReview ? "SUBMITTED" : "APPROVED";
  const now = new Date();
  // Existing rows use a compare-and-set update keyed by the client request ID.
  // If two identical retries arrive together, only one may transition the row;
  // the other returns the already-recorded server receipt without duplicating
  // evidence, audit events, activity, or reviewer notifications.
  if (existing && clientRequestId) {
    const claimed = await prisma.requirementCompletion.updateMany({
      where: { id: existing.id, NOT: { lastSubmissionRequestId: clientRequestId } },
      data: {
        status: nextStatus,
        memberNotes: input.notes?.trim() || "",
        submittedAt: now,
        completedAt: !needsReview && storedRepetitionCount >= repetitionsRequired ? now : null,
        repetitionCount: storedRepetitionCount,
        hoursLogged: input.hours ?? undefined,
        requestedEvaluatorId: input.evaluatorId || assignment.evaluatorId,
        lastSubmissionRequestId: clientRequestId,
      },
    });
    if (claimed.count === 0) {
      const recorded = await prisma.requirementCompletion.findUnique({ where: { id: existing.id } });
      return {
        ...(await getAssignmentDetail(ctx, assignmentId)),
        submissionReceipt: {
          receiptId: existing.id,
          clientRequestId,
          assignmentId,
          requirementId,
          status: recorded?.status || existing.status,
          recordedAt: recorded?.submittedAt || existing.submittedAt,
          replayed: true,
        },
      };
    }
  }

  const completion = existing && clientRequestId
    ? (await prisma.requirementCompletion.findUnique({ where: { id: existing.id } }))!
    : await prisma.requirementCompletion.upsert({
    where: { assignmentId_requirementId: { assignmentId, requirementId } },
    create: {
      assignmentId,
      requirementId,
      membershipId: assignment.membershipId,
      status: nextStatus,
      memberNotes: input.notes?.trim() || "",
      submittedAt: now,
      completedAt: !needsReview && storedRepetitionCount >= repetitionsRequired ? now : null,
      repetitionCount: storedRepetitionCount,
      hoursLogged: input.hours ?? 0,
      requestedEvaluatorId: input.evaluatorId || assignment.evaluatorId,
      lastSubmissionRequestId: clientRequestId,
    },
    update: {
      status: nextStatus,
      memberNotes: input.notes?.trim() || "",
      submittedAt: now,
      completedAt: !needsReview && storedRepetitionCount >= repetitionsRequired ? now : null,
      repetitionCount: storedRepetitionCount,
      hoursLogged: input.hours ?? undefined,
      requestedEvaluatorId: input.evaluatorId || assignment.evaluatorId,
      lastSubmissionRequestId: clientRequestId,
    },
  });

  if (input.evidence?.length) {
    await prisma.evidence.createMany({
      data: input.evidence
        .filter((item) => item.description || item.fileUrl)
        .map((item) => ({
          completionId: completion.id,
          type: item.type || "WRITTEN_NOTE",
          description: item.description?.trim() || "",
          fileUrl: item.fileUrl || null,
        })),
    });
  }

  if (linkedClassResult) {
    await prisma.evidence.create({
      data: {
        completionId: completion.id,
        type: "TRAINING_SHEET_REFERENCE",
        description: `Training Sheet: ${linkedClassResult.enrollment.class.title} · source result ${linkedClassResult.id} · ${approvedLink ? `department-approved equivalency ${approvedLink.id}` : "exact skill match"} · PASS (separate Task Book approval required)`,
        fileUrl: null,
      },
    });
  }

  await refreshAssignmentStatus(assignmentId);
  await writeAudit(ctx, "member.requirement.submitted", "RequirementCompletion", completion.id, {
    assignmentId,
    requirementId,
    fromStatus: existing?.status ?? null,
    status: nextStatus,
    submittedRepetition,
    approvedRepetitions: storedRepetitionCount,
    repetitionsRequired,
  });
  await writeActivity(ctx.departmentId, needsReview ? "REQUIREMENT_SUBMITTED" : "REQUIREMENT_COMPLETED", {
    userId: assignment.membership.userId,
    referenceId: completion.id,
    metadata: {
      actorName: ctx.name,
      memberName: assignment.membership.user.name,
      requirement: requirement.title,
      taskBook: assignment.version.template.title,
    },
  });
  if (needsReview) {
    const recipientId = parsed.evaluatorSignOffRequired
      ? input.evaluatorId || assignment.evaluatorId
      : assignment.supervisorId;
    const recipients = recipientId
      ? [{ userId: recipientId }]
      : parsed.evaluatorSignOffRequired
        ? await prisma.departmentMembership.findMany({
            where: { departmentId: ctx.departmentId, status: "ACTIVE", role: "EVALUATOR", evaluatorStatus: { not: "SUSPENDED" } },
            select: { userId: true },
          })
        : [];
    for (const recipient of recipients) {
      await notifyUser({
        departmentId: ctx.departmentId,
        userId: recipient.userId,
        type: "EVALUATION_REQUESTED",
        title: "Evaluation requested",
        body: `${assignment.membership.user.name} submitted ${requirement.title} for review.`,
        referenceType: "RequirementCompletion",
        referenceId: completion.id,
        actionPath: "/evaluate",
        dedupeKey: `evaluation-requested:${completion.id}:${now.toISOString()}`,
      });
    }
  }
  return {
    ...(await getAssignmentDetail(ctx, assignmentId)),
    submissionReceipt: {
      receiptId: completion.id,
      clientRequestId,
      assignmentId,
      requirementId,
      status: nextStatus,
      recordedAt: now,
      replayed: false,
    },
  };
}

export async function getAssignment(ctx: AuthContext, assignmentId: string) {
  assertCanOpenAssignmentRecord(ctx);
  const assignment = await assignmentWithGraph(assignmentId, ctx.departmentId);
  if (!assignment) throw new HttpError(404, "Assignment not found.");
  assertCanReadAssignment(ctx, assignment.membershipId);
  return { ...toRow(assignment), completions: assignment.completions };
}

export async function getAssignmentDetail(ctx: AuthContext, assignmentId: string) {
  assertCanOpenAssignmentRecord(ctx);
  const assignment = await assignmentWithGraph(assignmentId, ctx.departmentId);
  if (!assignment) throw new HttpError(404, "Assignment not found.");
  assertCanReadAssignment(ctx, assignment.membershipId);

  const requirements = assignment.version.sections.flatMap((section) => section.requirements);
  const progress = computeAssignmentProgress({
    requirements,
    completions: assignment.completions,
    assignedDate: assignment.assignedDate,
    dueDate: assignment.dueDate,
  });
  const sections = assignment.version.sections.map((section) => {
    const reqs = section.requirements.map((requirement) => {
      const parsed = deserializeRequirement(requirement as unknown as Record<string, unknown>);
      const completion = assignment.completions.find((item) => item.requirementId === requirement.id);
      const unmet = parsed.prerequisites.filter((id) => {
        const prerequisite = requirements.find((item) => item.id === id);
        const other = assignment.completions.find((item) => item.requirementId === id);
        if (!prerequisite) return true;
        return !requirementIsComplete(prerequisite, other);
      });
      const titleById = new Map(requirements.map((item) => [item.id, item.title]));
      return {
        ...requirement,
        ...parsed,
        id: requirement.id,
        title: requirement.title,
        isRequired: requirement.isRequired,
        locked: unmet.length > 0,
        lockReason:
          unmet.length > 0 ? `Must complete: ${unmet.map((id) => titleById.get(id) || "a prior task").join(", ")}` : null,
        completion: completion
          ? {
              id: completion.id,
              status: completion.status,
              memberNotes: completion.memberNotes,
              submittedAt: completion.submittedAt,
              completedAt: completion.completedAt,
              repetitionCount: completion.repetitionCount,
              hoursLogged: completion.hoursLogged,
              evidence: completion.evidence,
              signOffs: completion.signOffs.map((sign) => ({
                id: sign.id,
                result: sign.result,
                notes: sign.notes,
                signedAt: sign.signedAt,
                evaluatorName: sign.evaluator.name,
                approvalLevel: sign.approvalLevel,
                repetitionIndex: sign.repetitionIndex,
              })),
              attempts: completion.attempts.map((attempt) => ({
                id: attempt.id,
                result: attempt.result,
                comments: attempt.comments,
                signedAt: attempt.signedAt,
                evaluatorName: attempt.evaluator.name,
                repetitionIndex: attempt.repetitionIndex,
                stepResults: JSON.parse(attempt.stepResultsJson || "[]"),
                criticalFailures: JSON.parse(attempt.criticalFailuresJson || "[]"),
                gradingValues: attempt.gradingValuesJson ? JSON.parse(attempt.gradingValuesJson) : null,
              })),
            }
          : null,
      };
    });
    // Section totals must use the same completion definition as assignment progress.
    const complete = reqs.filter((req) => {
      if (!req.isRequired || !req.completion) return false;
      return requirementIsComplete(req, {
        requirementId: req.id,
        status: req.completion.status,
        repetitionCount: req.completion.repetitionCount,
      });
    }).length;
    const total = reqs.filter((req) => req.isRequired).length;
    return { id: section.id, title: section.title, description: section.description, complete, total, requirements: reqs };
  });

  const upNext = computeUpNext({
    sections: sections.map((section) => ({
      title: section.title,
      requirements: section.requirements.map((req) => ({
        id: req.id as string,
        title: String(req.title),
        isRequired: Boolean(req.isRequired),
        prerequisites: req.prerequisites,
      })),
    })),
    completions: assignment.completions,
  });

  // Reuse only explicitly matched checklist requirement IDs for the same member
  // and department. A recorded class result never approves this Task Book.
  const equivalentRequirements = await prisma.skillEvidenceEquivalency.findMany({
    where: { departmentId: ctx.departmentId, targetRequirementId: { in: requirements.map((item) => item.id) }, revokedAt: null },
    select: { id: true, sourceRequirementId: true, targetRequirementId: true },
  });
  const targetRequirementIds = new Set(requirements.map((item) => item.id));
  const allowedSourceIds = [...new Set([...requirements.map((item) => item.id), ...equivalentRequirements.map((item) => item.sourceRequirementId)])];
  const relatedClassResults = await prisma.trainingClassSkillResult.findMany({
    where: {
      requirementId: { in: allowedSourceIds },
      result: "PASS",
      enrollment: {
        membershipId: assignment.membershipId,
        attendance: "PRESENT",
        class: { departmentId: ctx.departmentId, status: "COMPLETE", instructorApprovedAt: { not: null } },
      },
    },
    include: {
      evaluator: { select: { name: true } },
      enrollment: { include: { class: { select: { title: true, startsAt: true } } } },
    },
    orderBy: { evaluatedAt: "desc" },
    take: 100,
  });
  const relatedEvidence = relatedClassResults.flatMap((item) => {
    const targets = targetRequirementIds.has(item.requirementId)
      ? [{ requirementId: item.requirementId, matchType: "EXACT" }]
      : equivalentRequirements.filter((link) => link.sourceRequirementId === item.requirementId)
          .map((link) => ({ requirementId: link.targetRequirementId, matchType: "APPROVED_EQUIVALENCY" }));
    return targets.map((target) => ({
      id: item.id,
      requirementId: target.requirementId,
      sourceRequirementId: item.requirementId,
      matchType: target.matchType,
      classTitle: item.enrollment.class.title,
      classDate: item.enrollment.class.startsAt,
      result: item.result,
      notes: item.notes,
      evaluatedAt: item.evaluatedAt,
      evaluatorName: item.evaluator.name,
      source: "TRAINING_SHEET" as const,
      verification: "INSTRUCTOR_APPROVED_SOURCE" as const,
    }));
  });

  const evaluators = await prisma.departmentMembership.findMany({
    where: {
      departmentId: ctx.departmentId,
      status: "ACTIVE",
      role: { in: ["EVALUATOR", "TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"] },
    },
    include: { user: true },
  });

  const [rmsConfigEvent, rmsEntryEvent] = await Promise.all([
    prisma.activityEvent.findFirst({ where: { departmentId: ctx.departmentId, type: "TASKBOOK_RMS_CONFIG", referenceId: assignment.version.template.id }, orderBy: { timestamp: "desc" } }),
    prisma.activityEvent.findFirst({ where: { departmentId: ctx.departmentId, type: "TASKBOOK_RMS_ENTERED", referenceId: assignment.id }, orderBy: { timestamp: "desc" }, include: { user: { select: { name: true } } } }),
  ]);
  const rmsConfig = rmsConfigEvent ? parseMetadata(rmsConfigEvent.metadataJson) : {};
  const rmsEntry = rmsEntryEvent ? parseMetadata(rmsEntryEvent.metadataJson) : null;
  const approvedCompletions = assignment.completions.filter((item) => {
    const requirement = requirements.find((requirement) => requirement.id === item.requirementId);
    return requirement ? requirementIsComplete(requirement, item) : false;
  });
  const completionDates = approvedCompletions.map((item) => item.completedAt).filter((value): value is Date => Boolean(value));
  const completedAt = completionDates.length ? new Date(Math.max(...completionDates.map((value) => value.getTime()))) : null;
  const loggedHours = approvedCompletions.reduce((sum, item) => sum + Number(item.hoursLogged || 0), 0);
  const configuredHours = rmsConfig.defaultHours == null ? null : Number(rmsConfig.defaultHours);
  const evaluatorNames = [...new Set(approvedCompletions.flatMap((item) => item.signOffs.filter((sign) => sign.result === "APPROVED").map((sign) => sign.evaluator.name)))];
  const generatedNarrative = `${assignment.membership.user.name} completed ${assignment.version.template.title}, version ${assignment.version.version}${completedAt ? ` on ${completedAt.toLocaleDateString("en-US")}` : ""}. All ${progress.totalRequired} required items were completed through the department evaluation and approval workflow${evaluatorNames.length ? `. Evaluators: ${evaluatorNames.join(", ")}` : ""}. Total documented training: ${configuredHours ?? loggedHours} hours.`;

  return {
    ...toRow(assignment),
    assignmentGrading: readAssignmentGrading(assignment.gradingSnapshotJson),
    description: assignment.version.template.description,
    intendedPosition: assignment.version.template.intendedPosition,
    progressDetail: progress,
    sections,
    upNext,
    relatedEvidence,
    evaluators: evaluators.map((item) => ({ id: item.userId, name: item.user.name, role: item.role })),
    isComplete: progress.status === "COMPLETE",
    canConfirmRmsEntry: ["TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"].includes(ctx.role),
    rmsHandoff: {
      status: rmsEntryEvent ? "RMS_ENTERED" : progress.status === "COMPLETE" ? "AWAITING_ENTRY" : "NOT_READY",
      category: String(rmsConfig.category || ""),
      code: String(rmsConfig.code || ""),
      hours: configuredHours ?? loggedHours,
      narrative: String(rmsConfig.narrative || "").trim() || generatedNarrative,
      includeSkillDates: rmsConfig.includeSkillDates === true,
      completedAt,
      evaluatorNames,
      enteredAt: rmsEntryEvent?.timestamp || null,
      enteredBy: rmsEntryEvent?.user?.name || null,
      reference: rmsEntry ? String(rmsEntry.reference || "") : "",
      note: rmsEntry ? String(rmsEntry.note || "") : "",
    },
  };
}

export async function markTaskBookEnteredIntoRms(ctx: AuthContext, assignmentId: string, input: Record<string, unknown>) {
  assertPermission(ctx, "taskbooks.write");
  const detail = await getAssignmentDetail(ctx, assignmentId);
  if (!detail.isComplete) throw new HttpError(409, "This Task Book is not fully completed and approved.");
  if (detail.assignmentKind !== "TASK_BOOK") throw new HttpError(400, "Use the Training Sheet RMS workflow for assignments.");
  if (detail.rmsHandoff.status === "RMS_ENTERED") return detail;
  const metadata = { reference: String(input.reference || "").trim().slice(0, 180), note: String(input.note || "").trim().slice(0, 1000) };
  await writeActivity(ctx.departmentId, "TASKBOOK_RMS_ENTERED", { userId: ctx.userId, referenceId: assignmentId, metadata });
  await writeAudit(ctx, "taskbook.rms_entered", "TaskBookAssignment", assignmentId, metadata);
  return getAssignmentDetail(ctx, assignmentId);
}

export async function getPrintRecord(ctx: AuthContext, assignmentId: string) {
  const detail = await getAssignmentDetail(ctx, assignmentId);
  const [department, assignment] = await Promise.all([
    prisma.department.findUnique({ where: { id: ctx.departmentId } }),
    prisma.taskBookAssignment.findFirst({
      where: { id: assignmentId, departmentId: ctx.departmentId },
      select: { versionId: true, createdAt: true, updatedAt: true },
    }),
  ]);
  if (!assignment) throw new HttpError(404, "Assignment not found.");

  return {
    recordGeneratedAt: new Date(),
    recordType: detail.assignmentKind === "TRAINING_TASK" ? "OFFICIAL_ASSIGNMENT_RECORD" : "OFFICIAL_TASK_BOOK_RECORD",
    department: {
      name: department?.name,
      city: department?.city,
      state: department?.state,
    },
    issuedVersionId: assignment.versionId,
    recordCreatedAt: assignment.createdAt,
    recordUpdatedAt: assignment.updatedAt,
    ...detail,
  };
}

export async function listEvaluators(ctx: AuthContext) {
  assertPermission(ctx, "assignments.read");
  const people = await prisma.departmentMembership.findMany({
    where: approvedEvaluatorWhere(ctx.departmentId),
    include: { user: true },
  });
  return people.map((item) => ({ id: item.userId, membershipId: item.id, name: item.user.name, role: item.role }));
}
