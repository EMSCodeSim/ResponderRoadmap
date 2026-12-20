import { prisma } from "@/server/db";
import { assertPermission, type AuthContext } from "@/server/permissions";
import { computeAssignmentProgress } from "@/lib/progress";
import { credentialStatus } from "@/lib/dates";
import { parseMetadata } from "@/server/http";

export async function taskBookProgressReport(
  ctx: AuthContext,
  filters: { templateId?: string; memberId?: string; station?: string; shift?: string; rank?: string; status?: string } = {},
) {
  assertPermission(ctx, "reports.read");
  const assignments = await prisma.taskBookAssignment.findMany({
    where: {
      departmentId: ctx.departmentId,
      ...(filters.templateId ? { version: { templateId: filters.templateId } } : {}),
      ...(filters.memberId ? { membershipId: filters.memberId } : {}),
      membership: {
        status: "ACTIVE",
        ...(filters.station ? { station: filters.station } : {}),
        ...(filters.shift ? { shift: filters.shift } : {}),
        ...(filters.rank ? { rank: filters.rank } : {}),
      },
    },
    include: {
      membership: { include: { user: true } },
      version: { include: { template: true, sections: { include: { requirements: true } } } },
      completions: true,
    },
    orderBy: { assignedDate: "desc" },
  });

  const rows = assignments.map((assignment) => {
    const progress = computeAssignmentProgress({
      requirements: assignment.version.sections.flatMap((section) => section.requirements),
      completions: assignment.completions,
      assignedDate: assignment.assignedDate,
      dueDate: assignment.dueDate,
    });
    return {
      memberName: assignment.membership.user.name,
      memberId: assignment.membershipId,
      rank: assignment.membership.rank,
      station: assignment.membership.station,
      shift: assignment.membership.shift,
      taskBook: assignment.version.template.title,
      version: assignment.version.version,
      percent: progress.percent,
      complete: progress.complete,
      totalRequired: progress.totalRequired,
      pendingApproval: progress.pendingApproval,
      overdue: progress.overdue,
      status: progress.status,
      dueDate: assignment.dueDate,
    };
  });

  return filters.status ? rows.filter((row) => row.status === filters.status) : rows;
}

export async function certificationReport(
  ctx: AuthContext,
  filters: { credential?: string; window?: string; station?: string; shift?: string; memberId?: string } = {},
) {
  assertPermission(ctx, "reports.read");
  const { listCredentials } = await import("@/server/services/credentials");
  const { credentials } = await listCredentials(ctx, filters);
  return credentials;
}

export async function memberTrainingRecord(ctx: AuthContext, membershipId: string) {
  assertPermission(ctx, "reports.read");
  const membership = await prisma.departmentMembership.findFirst({
    where: { id: membershipId, departmentId: ctx.departmentId },
    include: { user: true },
  });
  if (!membership) return [];
  const events = await prisma.activityEvent.findMany({
    where: { departmentId: ctx.departmentId, userId: membership.userId },
    include: { user: true },
    orderBy: { timestamp: "desc" },
  });
  const signOffs = await prisma.signOff.findMany({
    where: { completion: { membershipId, assignment: { departmentId: ctx.departmentId } } },
    include: { evaluator: true, completion: { include: { requirement: true } } },
    orderBy: { signedAt: "desc" },
  });
  const credentials = await prisma.credential.findMany({
    where: { membershipId, departmentId: ctx.departmentId },
  });

  const timeline = [
    ...events.map((event) => ({
      at: event.timestamp,
      kind: "activity" as const,
      title: event.type,
      detail: JSON.stringify(parseMetadata(event.metadataJson)),
      metadata: parseMetadata(event.metadataJson),
    })),
    ...signOffs.map((sign) => ({
      at: sign.signedAt,
      kind: "signoff" as const,
      title: `${sign.result === "APPROVED" ? "Signed" : "Returned"} ${sign.completion.requirement.title}`,
      detail: sign.notes,
      metadata: { evaluator: sign.evaluator.name, result: sign.result },
    })),
    ...credentials.map((credential) => ({
      at: credential.updatedAt,
      kind: "credential" as const,
      title: credential.credentialName,
      detail: credential.issuer,
      metadata: { expirationDate: credential.expirationDate },
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return { memberName: membership.user.name, timeline };
}

export async function complianceSnapshot(ctx: AuthContext) {
  assertPermission(ctx, "reports.read");
  const members = await prisma.departmentMembership.count({
    where: { departmentId: ctx.departmentId, status: "ACTIVE" },
  });
  const types = ["EMT", "CPR", "ACLS", "Firefighter I", "HazMat Operations"];
  const credentials = await prisma.credential.findMany({
    where: { departmentId: ctx.departmentId, membership: { status: "ACTIVE" } },
  });
  const byName = (name: string) => {
    const records = credentials.filter((item) => item.credentialName === name);
    const current = records.filter((item) => credentialStatus(item.expirationDate, undefined, item.doesNotExpire).health === "current").length;
    return { name, current, total: members };
  };
  const expiring = credentials.filter((item) => credentialStatus(item.expirationDate, undefined, item.doesNotExpire).health === "expiring").length;
  const expired = credentials.filter((item) => credentialStatus(item.expirationDate, undefined, item.doesNotExpire).health === "expired").length;
  return {
    members,
    credentials: types.map(byName),
    expiringWithin60: expiring,
    expired,
  };
}


function trainingBatchKey(input: { versionId: string; assignedById: string; assignedDate: Date; dueDate: Date | null }) {
  return [
    input.versionId,
    input.assignedById,
    input.assignedDate.toISOString(),
    input.dueDate?.toISOString() || "no-due-date",
  ].join("|");
}

export async function listTrainingSheetBatches(ctx: AuthContext) {
  assertPermission(ctx, "reports.read");
  const assignments = await prisma.taskBookAssignment.findMany({
    where: {
      departmentId: ctx.departmentId,
      version: { template: { templateKind: "TRAINING_TASK" } },
    },
    include: {
      assignedBy: true,
      membership: { include: { user: true } },
      version: { include: { template: true, sections: { include: { requirements: true } } } },
      completions: true,
    },
    orderBy: { assignedDate: "desc" },
  });

  const groups = new Map<string, {
    id: string;
    title: string;
    assignedDate: Date;
    dueDate: Date | null;
    assignedByName: string;
    assigned: number;
    completed: number;
    awaitingEvaluation: number;
    incomplete: number;
    reportReady: boolean;
  }>();

  for (const assignment of assignments) {
    const progress = computeAssignmentProgress({
      requirements: assignment.version.sections.flatMap((section) => section.requirements),
      completions: assignment.completions,
      assignedDate: assignment.assignedDate,
      dueDate: assignment.dueDate,
    });
    const key = trainingBatchKey(assignment);
    const existing = groups.get(key);
    const complete = progress.status === "COMPLETE";
    if (!existing) {
      groups.set(key, {
        id: assignment.id,
        title: assignment.version.template.title,
        assignedDate: assignment.assignedDate,
        dueDate: assignment.dueDate,
        assignedByName: assignment.assignedBy.name,
        assigned: 1,
        completed: complete ? 1 : 0,
        awaitingEvaluation: progress.pendingApproval > 0 ? 1 : 0,
        incomplete: complete ? 0 : 1,
        reportReady: complete || Boolean(assignment.dueDate && assignment.dueDate.getTime() <= Date.now()),
      });
    } else {
      existing.assigned += 1;
      existing.completed += complete ? 1 : 0;
      existing.awaitingEvaluation += progress.pendingApproval > 0 ? 1 : 0;
      existing.incomplete += complete ? 0 : 1;
      existing.reportReady =
        existing.reportReady ||
        complete ||
        Boolean(assignment.dueDate && assignment.dueDate.getTime() <= Date.now());
    }
  }

  return [...groups.values()].sort((a, b) => b.assignedDate.getTime() - a.assignedDate.getTime());
}

export async function trainingSheetReport(ctx: AuthContext, assignmentId: string) {
  assertPermission(ctx, "reports.read");
  const anchor = await prisma.taskBookAssignment.findFirst({
    where: { id: assignmentId, departmentId: ctx.departmentId },
    include: {
      department: true,
      assignedBy: true,
      version: { include: { template: true } },
    },
  });
  if (!anchor) throw new Error("Training assignment not found.");

  const assignments = await prisma.taskBookAssignment.findMany({
    where: {
      departmentId: ctx.departmentId,
      versionId: anchor.versionId,
      assignedById: anchor.assignedById,
      assignedDate: anchor.assignedDate,
      dueDate: anchor.dueDate,
    },
    include: {
      membership: { include: { user: true } },
      evaluator: true,
      supervisor: true,
      version: { include: { template: true, sections: { include: { requirements: true } } } },
      completions: {
        include: {
          signOffs: { include: { evaluator: true }, orderBy: { signedAt: "asc" } },
        },
      },
    },
    orderBy: { membership: { user: { name: "asc" } } },
  });

  const rows = assignments.map((assignment) => {
    const requirements = assignment.version.sections.flatMap((section) => section.requirements);
    const progress = computeAssignmentProgress({
      requirements,
      completions: assignment.completions,
      assignedDate: assignment.assignedDate,
      dueDate: assignment.dueDate,
    });
    const completedAtCandidates = assignment.completions.flatMap((completion) => [
      completion.completedAt,
      ...completion.signOffs.filter((sign) => sign.result === "APPROVED").map((sign) => sign.signedAt),
    ]).filter((value): value is Date => Boolean(value));
    const completedAt =
      progress.status === "COMPLETE" && completedAtCandidates.length
        ? new Date(Math.max(...completedAtCandidates.map((value) => value.getTime())))
        : null;
    const approvers = [...new Set(
      assignment.completions.flatMap((completion) =>
        completion.signOffs
          .filter((sign) => sign.result === "APPROVED")
          .map((sign) => sign.evaluator.name),
      ),
    )];
    const hours = assignment.completions.reduce((sum, completion) => sum + completion.hoursLogged, 0);
    const ready = progress.status === "COMPLETE";
    const statusLabel = ready
      ? "Ready for RMS"
      : progress.pendingApproval > 0
        ? "Evaluation pending"
        : progress.status === "OVERDUE"
          ? "Incomplete — overdue"
          : "Incomplete";

    return {
      assignmentId: assignment.id,
      memberId: assignment.membershipId,
      memberName: assignment.membership.user.name,
      rank: assignment.membership.rank,
      station: assignment.membership.station,
      shift: assignment.membership.shift,
      status: progress.status,
      statusLabel,
      readyForRms: ready,
      percent: progress.percent,
      complete: progress.complete,
      totalRequired: progress.totalRequired,
      pendingApproval: progress.pendingApproval,
      overdue: progress.overdue,
      completedAt,
      hours,
      approvedBy: approvers,
      evaluatorName: assignment.evaluator?.name ?? null,
      supervisorName: assignment.supervisor?.name ?? null,
      notes: assignment.notes,
    };
  });

  const completed = rows.filter((row) => row.readyForRms).length;
  const reportReady = rows.every((row) => row.readyForRms) || Boolean(anchor.dueDate && anchor.dueDate.getTime() <= Date.now());

  return {
    generatedAt: new Date(),
    reportReady,
    windowStatus: reportReady ? "Training window closed or all members complete" : "Training window still open",
    department: {
      name: anchor.department.name,
      city: anchor.department.city,
      state: anchor.department.state,
    },
    training: {
      title: anchor.version.template.title,
      version: anchor.version.version,
      assignedDate: anchor.assignedDate,
      dueDate: anchor.dueDate,
      assignedByName: anchor.assignedBy.name,
      notes: anchor.notes,
    },
    summary: {
      assigned: rows.length,
      completed,
      incomplete: rows.length - completed,
      awaitingEvaluation: rows.filter((row) => row.pendingApproval > 0).length,
    },
    rows,
  };
}


const TRAINING_HOUR_CATEGORIES = ["COMPANY", "FACILITY", "HAZMAT", "DRIVER", "OFFICER", "EMS", "OTHER"] as const;

export async function trainingHoursReport(ctx: AuthContext, rawYear?: string) {
  assertPermission(ctx, "reports.read");
  const now = new Date();
  const parsedYear = Number(rawYear || now.getFullYear());
  const year = Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100 ? parsedYear : now.getFullYear();
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));

  const classes = await prisma.trainingClass.findMany({
    where: {
      departmentId: ctx.departmentId,
      status: "COMPLETE",
      startsAt: { gte: start, lt: end },
    },
    include: {
      createdBy: true,
      proctors: { include: { user: true } },
      roster: {
        where: { attendance: "PRESENT", membershipId: { not: null } },
        include: { membership: { include: { user: true } } },
      },
    },
    orderBy: { startsAt: "asc" },
  });

  const categoryTotals: Record<string, number> = Object.fromEntries(TRAINING_HOUR_CATEGORIES.map((category) => [category, 0]));
  const members = new Map<string, {
    memberId: string;
    memberName: string;
    rank: string | null;
    station: string | null;
    shift: string | null;
    totalHours: number;
    categories: Record<string, number>;
  }>();
  const records: Array<{
    classId: string;
    date: Date;
    title: string;
    category: string;
    hours: number;
    memberId: string;
    memberName: string;
    shift: string | null;
    instructor: string;
  }> = [];

  for (const training of classes) {
    const fallbackHours = training.endsAt
      ? Math.max(0, (training.endsAt.getTime() - training.startsAt.getTime()) / 3_600_000)
      : 0;
    const hours = training.creditHours > 0 ? training.creditHours : Math.round(fallbackHours * 100) / 100;
    if (hours <= 0) continue;
    const category = TRAINING_HOUR_CATEGORIES.includes(training.trainingCategory as typeof TRAINING_HOUR_CATEGORIES[number])
      ? training.trainingCategory
      : "OTHER";
    const instructor = training.proctors.map((item) => item.user.name).join(", ") || training.createdBy.name;

    for (const enrollment of training.roster) {
      if (!enrollment.membership) continue;
      categoryTotals[category] = (categoryTotals[category] || 0) + hours;
      const current = members.get(enrollment.membershipId!) || {
        memberId: enrollment.membershipId!,
        memberName: enrollment.membership.user.name,
        rank: enrollment.membership.rank,
        station: enrollment.membership.station,
        shift: enrollment.membership.shift,
        totalHours: 0,
        categories: Object.fromEntries(TRAINING_HOUR_CATEGORIES.map((item) => [item, 0])),
      };
      current.totalHours += hours;
      current.categories[category] = (current.categories[category] || 0) + hours;
      members.set(current.memberId, current);
      records.push({
        classId: training.id,
        date: training.startsAt,
        title: training.title,
        category,
        hours,
        memberId: current.memberId,
        memberName: current.memberName,
        shift: current.shift,
        instructor,
      });
    }
  }

  const round = (value: number) => Math.round(value * 100) / 100;
  const roundedCategories = Object.fromEntries(Object.entries(categoryTotals).map(([key, value]) => [key, round(value)]));
  const memberRows = [...members.values()]
    .map((member) => ({
      ...member,
      totalHours: round(member.totalHours),
      categories: Object.fromEntries(Object.entries(member.categories).map(([key, value]) => [key, round(value)])),
    }))
    .sort((a, b) => a.memberName.localeCompare(b.memberName));

  return {
    year,
    departmentTotalHours: round(memberRows.reduce((sum, member) => sum + member.totalHours, 0)),
    categoryTotals: roundedCategories,
    members: memberRows,
    records,
  };
}


type TrainingGap = {
  kind: "MISSING" | "MISSING_DATE" | "EXPIRED" | "EXPIRING" | "OVERDUE_TASK_BOOK" | "INCOMPLETE_TASK_BOOK" | "TRAINING_HOURS";
  name: string;
  detail: string;
};

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export async function trainingGapsReport(ctx: AuthContext) {
  assertPermission(ctx, "reports.read");
  const year = new Date().getFullYear();
  const yearStart = new Date(year, 0, 1);
  const yearEnd = new Date(year + 1, 0, 1);
  const [members, types, expectations, completedTraining] = await Promise.all([
    prisma.departmentMembership.findMany({
      where: { departmentId: ctx.departmentId, status: "ACTIVE" },
      include: { user: true, credentials: true, assignments: { include: { version: { include: { template: true, sections: { include: { requirements: true } } } }, completions: { include: { signOffs: { select: { result: true, signedAt: true } } } } } } },
      orderBy: { user: { name: "asc" } },
    }),
    prisma.credentialType.findMany({ where: { departmentId: ctx.departmentId }, orderBy: { name: "asc" } }),
    prisma.trainingExpectation.findMany({ where: { departmentId: ctx.departmentId, active: true } }),
    prisma.trainingClass.findMany({
      where: { departmentId: ctx.departmentId, status: "COMPLETE", startsAt: { gte: yearStart, lt: yearEnd } },
      select: { title: true, trainingCategory: true, creditHours: true, startsAt: true, endsAt: true, checklistVersion: { select: { templateId: true, template: { select: { title: true } } } }, roster: { where: { attendance: "PRESENT", membershipId: { not: null } }, select: { membershipId: true, skillResults: { select: { result: true, requirement: { select: { title: true } } } } } } },
    }),
  ]);

  const requiredTypes = types.map((type) => ({
    ...type,
    requiredRanks: parseStringArray(type.requiredRanksJson),
    requiredPositions: parseStringArray(type.requiredPositionsJson),
  }));
  const profiles = expectations.map((profile) => ({
    ...profile,
    matchRanks: parseStringArray(profile.matchRanksJson),
    matchPositions: parseStringArray(profile.matchPositionsJson),
    credentialTypeIds: parseStringArray(profile.credentialTypeIdsJson),
    taskBookTemplateIds: parseStringArray(profile.taskBookTemplateIdsJson),
    annualHours: (() => { try { const value = JSON.parse(profile.annualHoursJson); return value && typeof value === "object" ? value as Record<string, number> : {}; } catch { return {}; } })(),
  }));
  const expectationTemplateIds = [...new Set(profiles.flatMap((profile) => profile.taskBookTemplateIds))];
  const targetTemplates = expectationTemplateIds.length
    ? await prisma.taskBookTemplate.findMany({
        where: { departmentId: ctx.departmentId, id: { in: expectationTemplateIds } },
        select: {
          id: true,
          title: true,
          versions: {
            where: { status: "PUBLISHED" },
            orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
            take: 1,
            select: { sections: { select: { requirements: { where: { isRequired: true }, select: { id: true, title: true } } } } },
          },
        },
      })
    : [];
  const targetTemplatesById = new Map(targetTemplates.map((template) => [template.id, template]));
  const topicKey = (templateId: string, title: string) => templateId + "|" + title.toLocaleLowerCase().replace(/\s+/g, " ").trim();
  type TopicObservation = { practiceCount: number; passCount: number; followUpCount: number };
  const observationsByMember = new Map<string, Map<string, TopicObservation>>();
  function recordTopic(memberId: string, key: string, outcome: string) {
    const current = observationsByMember.get(memberId) || new Map<string, TopicObservation>();
    const value = current.get(key) || { practiceCount: 0, passCount: 0, followUpCount: 0 };
    value.practiceCount += 1;
    if (outcome === "PASS" || outcome === "APPROVED") value.passCount += 1;
    if (outcome === "NEEDS_REMEDIATION" || outcome === "FAIL") value.followUpCount += 1;
    current.set(key, value);
    observationsByMember.set(memberId, current);
  }
  const hoursByMember = new Map<string, Record<string, number>>();
  const classesByMember = new Map<string, Record<string, { count: number; titles: string[] }>>();
  for (const training of completedTraining) {
    const fallback = training.endsAt ? Math.max(0, (training.endsAt.getTime() - training.startsAt.getTime()) / 3_600_000) : 0;
    const hours = training.creditHours > 0 ? training.creditHours : fallback;
    for (const enrollment of training.roster) {
      if (!enrollment.membershipId) continue;
      const current = hoursByMember.get(enrollment.membershipId) || {};
      current[training.trainingCategory] = (current[training.trainingCategory] || 0) + hours;
      hoursByMember.set(enrollment.membershipId, current);
      const sessions = classesByMember.get(enrollment.membershipId) || {};
      const categorySessions = sessions[training.trainingCategory] || { count: 0, titles: [] };
      categorySessions.count += 1;
      if (!categorySessions.titles.includes(training.title)) categorySessions.titles.push(training.title);
      sessions[training.trainingCategory] = categorySessions;
      classesByMember.set(enrollment.membershipId, sessions);
      const templateId = training.checklistVersion.templateId;
      for (const skill of enrollment.skillResults) {
        if (skill.result === "NOT_EVALUATED" || skill.result === "NOT_APPLICABLE") continue;
        recordTopic(enrollment.membershipId, topicKey(templateId, skill.requirement.title), skill.result);
      }
    }
  }

  const rows = members.map((member) => {
    const matchingProfiles = profiles.filter((profile) =>
      (member.rank ? profile.matchRanks.includes(member.rank) : false) ||
      (member.position ? profile.matchPositions.includes(member.position) : false),
    );
    const profileCredentialIds = new Set(matchingProfiles.flatMap((profile) => profile.credentialTypeIds));
    const applicable = requiredTypes.filter((type) =>
      profileCredentialIds.has(type.id) || type.requiredForAll ||
      (member.rank ? type.requiredRanks.includes(member.rank) : false) ||
      (member.position ? type.requiredPositions.includes(member.position) : false),
    );
    const credentialGaps = applicable.flatMap<TrainingGap>((type) => {
      const matching = member.credentials.filter((credential) =>
        credential.credentialTypeId === type.id || credential.credentialName.toLowerCase() === type.name.toLowerCase(),
      );
      if (!matching.length) return [{ kind: "MISSING" as const, name: type.name, detail: "Required credential not on file" }];
      const best = matching.map((credential) => ({ credential, status: credentialStatus(credential.expirationDate, undefined, credential.doesNotExpire) }))
        .sort((a, b) => (a.status.health === "current" ? -1 : b.status.health === "current" ? 1 : 0))[0];
      if (!best) return [];
      if (!best.credential.doesNotExpire && !best.credential.expirationDate) return [{ kind: "MISSING_DATE" as const, name: type.name, detail: "Expiration date missing" }];
      if (best.status.health === "expired") return [{ kind: "EXPIRED" as const, name: type.name, detail: best.status.label }];
      if (best.status.health === "expiring") return [{ kind: "EXPIRING" as const, name: type.name, detail: best.status.label }];
      return [];
    });

    const normalTaskBookGaps = member.assignments.flatMap<TrainingGap>((assignment) => {
      const progress = computeAssignmentProgress({ requirements: assignment.version.sections.flatMap((section) => section.requirements), completions: assignment.completions, assignedDate: assignment.assignedDate, dueDate: assignment.dueDate });
      if (progress.status === "COMPLETE") return [];
      return [{ kind: progress.status === "OVERDUE" ? "OVERDUE_TASK_BOOK" as const : "INCOMPLETE_TASK_BOOK" as const, name: assignment.version.template.title, detail: `${progress.percent}% complete` }];
    });
    const requiredTemplateIds = new Set(matchingProfiles.flatMap((profile) => profile.taskBookTemplateIds));
    const missingTaskBooks: TrainingGap[] = [...requiredTemplateIds].flatMap((templateId) => {
      const assignments = member.assignments.filter((assignment) => assignment.version.templateId === templateId);
      if (assignments.length) return [];
      const profile = matchingProfiles.find((item) => item.taskBookTemplateIds.includes(templateId));
      return [{ kind: "INCOMPLETE_TASK_BOOK" as const, name: "Required task book", detail: `Not assigned · ${profile?.name || "role expectation"}` }];
    });

    const expectedHours: Record<string, number> = {};
    for (const profile of matchingProfiles) for (const [category, target] of Object.entries(profile.annualHours)) expectedHours[category] = Math.max(expectedHours[category] || 0, Number(target) || 0);
    const actualHours = hoursByMember.get(member.id) || {};
    const classSessions = classesByMember.get(member.id) || {};
    const applicableTemplateIds = new Set(matchingProfiles.flatMap((profile) => profile.taskBookTemplateIds));
    const memberObservations = new Map<string, TopicObservation>(observationsByMember.get(member.id) || []);
    for (const assignment of member.assignments) {
      if (!applicableTemplateIds.has(assignment.version.templateId)) continue;
      const requirementTitles = new Map(assignment.version.sections.flatMap((section) => section.requirements.map((requirement) => [requirement.id, requirement.title] as const)));
      for (const completion of assignment.completions) {
        for (const signOff of completion.signOffs) {
          if (signOff.result !== "APPROVED" || signOff.signedAt < yearStart || signOff.signedAt >= yearEnd) continue;
          const title = requirementTitles.get(completion.requirementId);
          if (title) {
            const key = topicKey(assignment.version.templateId, title);
            const value = memberObservations.get(key) || { practiceCount: 0, passCount: 0, followUpCount: 0 };
            value.practiceCount += 1;
            value.passCount += 1;
            memberObservations.set(key, value);
          }
        }
      }
    }
    const expectedTopics = new Map<string, { templateId: string; templateTitle: string; topic: string }>();
    for (const templateId of applicableTemplateIds) {
      const template = targetTemplatesById.get(templateId);
      for (const requirement of template?.versions[0]?.sections.flatMap((section) => section.requirements) || []) {
        expectedTopics.set(topicKey(templateId, requirement.title), { templateId, templateTitle: template?.title || "Required task book", topic: requirement.title });
      }
    }
    const topicCoverage = [...expectedTopics.entries()].map(([key, target]) => {
      const observation = memberObservations.get(key) || { practiceCount: 0, passCount: 0, followUpCount: 0 };
      const status = observation.followUpCount > 0 ? "NEEDS_FOLLOW_UP" : observation.practiceCount === 0 ? "NOT_COVERED" : observation.practiceCount === 1 ? "LIMITED" : "REPEATED";
      return { ...target, practiceCount: observation.practiceCount, passCount: observation.passCount, followUpCount: observation.followUpCount, status };
    });
    const hourGaps: TrainingGap[] = Object.entries(expectedHours).flatMap(([category, target]) => {
      const actual = Math.round((actualHours[category] || 0) * 100) / 100;
      return actual >= target ? [] : [{ kind: "TRAINING_HOURS" as const, name: `${category.replaceAll("_", " ")} training`, detail: `${actual} / ${target} hours in ${year}` }];
    });

    const gaps = [...credentialGaps, ...normalTaskBookGaps, ...missingTaskBooks, ...hourGaps];
    const trainingHoursByCategory = Object.fromEntries(
      [...new Set([...Object.keys(expectedHours), ...Object.keys(actualHours), ...Object.keys(classSessions)])].map((category) => [
        category,
        {
          actual: Math.round((actualHours[category] || 0) * 100) / 100,
          target: Math.round((expectedHours[category] || 0) * 100) / 100,
          completedClasses: classSessions[category]?.count || 0,
          classTitles: classSessions[category]?.titles || [],
        },
      ]),
    );
    return { memberId: member.id, memberName: member.displayName?.trim() || member.user.name, rank: member.rank, position: member.position, station: member.station, shift: member.shift, expectationProfiles: matchingProfiles.map((profile) => profile.name), trainingHoursByCategory, topicCoverage, gaps, gapCount: gaps.length };
  });

  const withGaps = rows.filter((row) => row.gapCount > 0);
  const categories = [...new Set(rows.flatMap((row) => Object.keys(row.trainingHoursByCategory)))].sort();
  const topicMap = new Map<string, { templateId: string; templateTitle: string; topic: string; expectedMembers: number; membersUncovered: number; membersLimited: number; membersNeedingFollowUp: number; practiceCount: number; passCount: number }>();
  for (const row of rows) for (const topic of row.topicCoverage) {
    const key = topicKey(topic.templateId, topic.topic);
    const aggregate = topicMap.get(key) || { templateId: topic.templateId, templateTitle: topic.templateTitle, topic: topic.topic, expectedMembers: 0, membersUncovered: 0, membersLimited: 0, membersNeedingFollowUp: 0, practiceCount: 0, passCount: 0 };
    aggregate.expectedMembers += 1;
    if (topic.status === "NOT_COVERED") aggregate.membersUncovered += 1;
    if (topic.status === "LIMITED") aggregate.membersLimited += 1;
    if (topic.status === "NEEDS_FOLLOW_UP") aggregate.membersNeedingFollowUp += 1;
    aggregate.practiceCount += topic.practiceCount;
    aggregate.passCount += topic.passCount;
    topicMap.set(key, aggregate);
  }
  const topicCoverageByRequirement = [...topicMap.values()].sort((a, b) => b.membersUncovered - a.membersUncovered || b.membersNeedingFollowUp - a.membersNeedingFollowUp || b.membersLimited - a.membersLimited || a.topic.localeCompare(b.topic));
  const coverageByCategory = categories.map((category) => {
    const expected = rows.filter((row) => (row.trainingHoursByCategory[category]?.target || 0) > 0);
    return {
      category,
      targetHours: Math.round(expected.reduce((sum, row) => sum + (row.trainingHoursByCategory[category]?.target || 0), 0) * 100) / 100,
      recordedHours: Math.round(rows.reduce((sum, row) => sum + (row.trainingHoursByCategory[category]?.actual || 0), 0) * 100) / 100,
      membersExpected: expected.length,
      membersBelowTarget: expected.filter((row) => (row.trainingHoursByCategory[category]?.actual || 0) < (row.trainingHoursByCategory[category]?.target || 0)).length,
      membersWithRecordedHours: rows.filter((row) => (row.trainingHoursByCategory[category]?.actual || 0) > 0).length,
    };
  });
  return {
    year, members: rows.length, membersWithGaps: withGaps.length, totalGaps: withGaps.reduce((sum, row) => sum + row.gapCount, 0),
    missingCredentials: withGaps.reduce((sum, row) => sum + row.gaps.filter((gap) => gap.kind === "MISSING").length, 0),
    missingCredentialDates: withGaps.reduce((sum, row) => sum + row.gaps.filter((gap) => gap.kind === "MISSING_DATE").length, 0),
    expiredCredentials: withGaps.reduce((sum, row) => sum + row.gaps.filter((gap) => gap.kind === "EXPIRED").length, 0),
    expiringCredentials: withGaps.reduce((sum, row) => sum + row.gaps.filter((gap) => gap.kind === "EXPIRING").length, 0),
    trainingHourGaps: withGaps.reduce((sum, row) => sum + row.gaps.filter((gap) => gap.kind === "TRAINING_HOURS").length, 0),
    coverageByCategory,
    topicCoverageByRequirement,
    rows: withGaps,
    allRows: rows,
  };
}

export async function classTrainingSheetReport(ctx: AuthContext, classId: string) {
  assertPermission(ctx, "reports.read");
  const training = await prisma.trainingClass.findFirst({
    where: { id: classId, departmentId: ctx.departmentId },
    include: {
      department: true,
      createdBy: true,
      proctors: { include: { user: true } },
      checklistVersion: {
        include: {
          sections: {
            orderBy: { sortOrder: "asc" },
            include: { requirements: { orderBy: { sortOrder: "asc" } } },
          },
        },
      },
      stations: {
        orderBy: { sortOrder: "asc" },
        include: {
          proctor: true,
          checklistVersion: {
            include: {
              sections: {
                orderBy: { sortOrder: "asc" },
                include: { requirements: { orderBy: { sortOrder: "asc" } } },
              },
            },
          },
        },
      },
      roster: {
        include: { membership: { include: { user: true } } },
        orderBy: { enrolledAt: "asc" },
      },
    },
  });
  if (!training) throw new Error("Training record not found.");

  const fallbackHours = training.endsAt
    ? Math.max(0, (training.endsAt.getTime() - training.startsAt.getTime()) / 3_600_000)
    : 0;
  const creditHours = training.creditHours > 0
    ? training.creditHours
    : Math.round(fallbackHours * 100) / 100;
  const instructors = training.proctors.map((item) => item.user.name);
  const instructor = instructors.length ? instructors.join(", ") : training.createdBy.name;

  const stationSections = (version: typeof training.checklistVersion) =>
    version.sections.map((section) => ({
      id: section.id,
      title: section.title,
      description: section.description,
      requirements: section.requirements.map((requirement) => ({
        id: requirement.id,
        title: requirement.title,
        description: requirement.description,
        instructions: requirement.instructions,
      })),
    }));
  const stations = training.stations.length
    ? training.stations.map((station) => ({
        id: station.id,
        title: station.title,
        proctor: station.proctor?.name || null,
        sections: stationSections(station.checklistVersion),
      }))
    : [{
        id: training.id,
        title: "Station 1",
        proctor: instructors.length ? instructors.join(", ") : null,
        sections: stationSections(training.checklistVersion),
      }];

  const rows = training.roster.map((enrollment) => ({
    enrollmentId: enrollment.id,
    membershipId: enrollment.membershipId,
    memberName: enrollment.membership?.user.name || enrollment.guestName || "Unknown student",
    rank: enrollment.membership?.rank || null,
    station: enrollment.membership?.station || null,
    shift: enrollment.membership?.shift || null,
    isGuest: enrollment.membershipId == null,
    organization: enrollment.guestOrganization,
    attendance: enrollment.attendance,
    finalResult: enrollment.finalResult,
    completedAt: enrollment.completedAt,
    creditHours: enrollment.attendance === "PRESENT" && enrollment.membershipId ? creditHours : 0,
    notes: enrollment.notes,
    customValues: JSON.parse(enrollment.customValuesJson || "{}"),
  }));

  return {
    generatedAt: new Date(),
    department: {
      name: training.department.name,
      city: training.department.city,
      state: training.department.state,
    },
    customFields: JSON.parse(training.customFieldsJson || "[]"),
    training: {
      id: training.id,
      title: training.title,
      date: training.startsAt,
      endsAt: training.endsAt,
      location: training.location,
      category: training.trainingCategory,
      classType: training.classType,
      status: training.status,
      notes: training.notes,
      creditHours,
      instructor,
    },
    stations,
    summary: {
      roster: rows.length,
      present: rows.filter((row) => row.attendance === "PRESENT").length,
      absent: rows.filter((row) => row.attendance === "ABSENT").length,
      excused: rows.filter((row) => row.attendance === "EXCUSED").length,
      unmarked: rows.filter((row) => row.attendance === "REGISTERED").length,
      departmentMemberHours: rows.reduce((sum, row) => sum + row.creditHours, 0),
    },
    rows,
  };
}


type SkillObservation = {
  memberId: string;
  memberName: string;
  skillId: string;
  skillName: string;
  source: "TASK_BOOK" | "CLASS";
  observedAt: Date;
  result: string;
  numericScore: number | null;
  evaluatorName: string;
  referenceTitle: string;
};

function normalizeSkillTitle(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function qualitativePass(result: string) {
  return result === "APPROVED" || result === "PASS";
}

function qualitativeFail(result: string) {
  return result === "RETURNED" || result === "NEEDS_REMEDIATION" || result === "FAIL";
}

function skillTrend(latest: SkillObservation, previous: SkillObservation | null) {
  if (!previous) return "FIRST_OBSERVATION";
  if (latest.numericScore != null && previous.numericScore != null) {
    const delta = latest.numericScore - previous.numericScore;
    if (delta >= 5) return "IMPROVING";
    if (delta <= -5) return "DECLINING";
    return "RETAINED";
  }
  if (qualitativePass(latest.result) && qualitativeFail(previous.result)) return "IMPROVING";
  if (qualitativeFail(latest.result) && qualitativePass(previous.result)) return "DECLINING";
  return "RETAINED";
}

export async function skillMasteryReport(ctx: AuthContext) {
  assertPermission(ctx, "reports.read");
  const department = await prisma.department.findUnique({
    where: { id: ctx.departmentId },
    select: { skillProficiencyThreshold: true, skillReassessmentDays: true },
  });
  const threshold = Math.max(1, Math.min(100, department?.skillProficiencyThreshold ?? 80));
  const reassessmentDays = Math.max(1, Math.min(3650, department?.skillReassessmentDays ?? 180));
  const staleBefore = new Date(Date.now() - reassessmentDays * 86_400_000);

  const [attempts, classResults] = await Promise.all([
    prisma.evaluationAttempt.findMany({
      where: { completion: { assignment: { departmentId: ctx.departmentId } } },
      include: {
        evaluator: true,
        completion: {
          include: {
            membership: { include: { user: true } },
            requirement: { include: { section: { include: { version: { include: { template: true } } } } } },
          },
        },
      },
      orderBy: { signedAt: "asc" },
    }),
    prisma.trainingClassSkillResult.findMany({
      where: {
        enrollment: {
          class: { departmentId: ctx.departmentId },
          membershipId: { not: null },
        },
      },
      include: {
        evaluator: true,
        requirement: true,
        enrollment: {
          include: {
            membership: { include: { user: true } },
            class: true,
          },
        },
      },
      orderBy: { evaluatedAt: "asc" },
    }),
  ]);

  const observations: SkillObservation[] = [];
  for (const attempt of attempts) {
    const completion = attempt.completion;
    observations.push({
      memberId: completion.membershipId,
      memberName: completion.membership.user.name,
      skillId: completion.requirement.id,
      skillName: completion.requirement.title,
      source: "TASK_BOOK",
      observedAt: attempt.signedAt,
      result: attempt.result,
      numericScore: attempt.numericScore,
      evaluatorName: attempt.evaluator.name,
      referenceTitle: completion.requirement.section.version.template.title,
    });
  }
  for (const result of classResults) {
    if (!result.enrollment.membershipId || !result.enrollment.membership) continue;
    if (result.result === "NOT_EVALUATED" || result.result === "NOT_APPLICABLE") continue;
    observations.push({
      memberId: result.enrollment.membershipId,
      memberName: result.enrollment.membership.user.name,
      skillId: result.requirementId,
      skillName: result.requirement.title,
      source: "CLASS",
      observedAt: result.evaluatedAt,
      result: result.result,
      numericScore: result.numericScore,
      evaluatorName: result.evaluator.name,
      referenceTitle: result.enrollment.class.title,
    });
  }

  const byMemberSkill = new Map<string, SkillObservation[]>();
  for (const observation of observations) {
    const key = observation.memberId + "|" + normalizeSkillTitle(observation.skillName);
    const list = byMemberSkill.get(key) || [];
    list.push(observation);
    byMemberSkill.set(key, list);
  }

  const memberSkills = [...byMemberSkill.values()].map((history) => {
    history.sort((a, b) => a.observedAt.getTime() - b.observedAt.getTime());
    const latest = history[history.length - 1];
    const previous = history.length > 1 ? history[history.length - 2] : null;
    const stale = latest.observedAt < staleBefore;
    const meetsThreshold = latest.numericScore != null
      ? latest.numericScore >= threshold
      : qualitativePass(latest.result);
    const needsImprovement = latest.numericScore != null
      ? latest.numericScore < threshold
      : qualitativeFail(latest.result);
    const status = needsImprovement
      ? "NEEDS_IMPROVEMENT"
      : stale
        ? "REASSESS"
        : meetsThreshold
          ? "PROFICIENT"
          : "OBSERVED";
    return {
      memberId: latest.memberId,
      memberName: latest.memberName,
      skillId: latest.skillId,
      skillName: latest.skillName,
      status,
      stale,
      trend: skillTrend(latest, previous),
      latestScore: latest.numericScore,
      previousScore: previous?.numericScore ?? null,
      latestResult: latest.result,
      lastEvaluatedAt: latest.observedAt,
      observations: history.length,
      evaluatorName: latest.evaluatorName,
      source: latest.source,
      referenceTitle: latest.referenceTitle,
      history: [...history].reverse().slice(0, 12).map((item) => ({
        observedAt: item.observedAt,
        result: item.result,
        numericScore: item.numericScore,
        evaluatorName: item.evaluatorName,
        source: item.source,
        referenceTitle: item.referenceTitle,
      })),
    };
  }).sort((a, b) => a.memberName.localeCompare(b.memberName) || a.skillName.localeCompare(b.skillName));

  const bySkill = new Map<string, typeof memberSkills>();
  for (const item of memberSkills) {
    const key = normalizeSkillTitle(item.skillName);
    const list = bySkill.get(key) || [];
    list.push(item);
    bySkill.set(key, list);
  }

  const skills = [...bySkill.values()].map((rows) => {
    const latestScores = rows.map((row) => row.latestScore).filter((score): score is number => score != null);
    const previousScores = rows.map((row) => row.previousScore).filter((score): score is number => score != null);
    return {
      skillName: rows[0]?.skillName || "Skill",
      membersEvaluated: rows.length,
      proficient: rows.filter((row) => row.status === "PROFICIENT").length,
      needsImprovement: rows.filter((row) => row.status === "NEEDS_IMPROVEMENT").length,
      reassess: rows.filter((row) => row.status === "REASSESS").length,
      improving: rows.filter((row) => row.trend === "IMPROVING").length,
      declining: rows.filter((row) => row.trend === "DECLINING").length,
      retained: rows.filter((row) => row.trend === "RETAINED").length,
      averageLatestScore: latestScores.length
        ? Math.round((latestScores.reduce((sum, score) => sum + score, 0) / latestScores.length) * 10) / 10
        : null,
      averagePreviousScore: previousScores.length
        ? Math.round((previousScores.reduce((sum, score) => sum + score, 0) / previousScores.length) * 10) / 10
        : null,
    };
  }).sort((a, b) =>
    (b.needsImprovement + b.reassess + b.declining) - (a.needsImprovement + a.reassess + a.declining) ||
    a.skillName.localeCompare(b.skillName),
  );

  return {
    generatedAt: new Date(),
    settings: { proficiencyThreshold: threshold, reassessmentDays },
    summary: {
      skillsTracked: skills.length,
      memberSkillRecords: memberSkills.length,
      proficient: memberSkills.filter((row) => row.status === "PROFICIENT").length,
      needsImprovement: memberSkills.filter((row) => row.status === "NEEDS_IMPROVEMENT").length,
      reassess: memberSkills.filter((row) => row.status === "REASSESS").length,
      improving: memberSkills.filter((row) => row.trend === "IMPROVING").length,
      declining: memberSkills.filter((row) => row.trend === "DECLINING").length,
    },
    skills,
    members: memberSkills,
  };
}

export async function updateSkillMasterySettings(
  ctx: AuthContext,
  input: { proficiencyThreshold?: number; reassessmentDays?: number },
) {
  assertPermission(ctx, "taskbooks.write");
  if (input.proficiencyThreshold !== undefined && !Number.isFinite(input.proficiencyThreshold)) {
    throw new Error("Proficiency threshold must be a number.");
  }
  if (input.reassessmentDays !== undefined && !Number.isFinite(input.reassessmentDays)) {
    throw new Error("Reassessment days must be a number.");
  }
  const threshold = input.proficiencyThreshold === undefined
    ? undefined
    : Math.max(1, Math.min(100, Math.round(input.proficiencyThreshold)));
  const days = input.reassessmentDays === undefined
    ? undefined
    : Math.max(1, Math.min(3650, Math.round(input.reassessmentDays)));
  return prisma.department.update({
    where: { id: ctx.departmentId },
    data: {
      skillProficiencyThreshold: threshold,
      skillReassessmentDays: days,
    },
    select: {
      skillProficiencyThreshold: true,
      skillReassessmentDays: true,
    },
  });
}
