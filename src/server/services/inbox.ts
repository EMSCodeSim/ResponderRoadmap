import { activeAssignee } from "./active-assignment";
import { GoogleAuth } from "google-auth-library";
import { reviewStageForRequirement } from "@/lib/signoff";
import { assignmentRecordPath } from "@/lib/routes";
import { prisma } from "@/server/db";
import { HttpError } from "@/server/http";
import type { AuthContext } from "@/server/permissions";
import { isEvaluationOverdue, resolveEvaluationEscalationHours } from "@/lib/evaluation-routing";

type NotificationInput = {
  departmentId: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  referenceType?: string;
  referenceId?: string;
  actionPath?: string;
  dedupeKey?: string;
};

function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function pushPreferenceKey(type: string): "credentialExpiryPush" | "assignmentPush" | "evaluationPush" | "dueDatePush" | null {
  if (type.startsWith("CREDENTIAL_")) return "credentialExpiryPush";
  if (type.includes("EVALUATION") || type.includes("SUPERVISOR_APPROVAL") || type.includes("EVALUATOR_")) return "evaluationPush";
  if (type.includes("DUE_DATE")) return "dueDatePush";
  if (type.startsWith("ASSIGNMENT_")) return "assignmentPush";
  return null;
}

async function sendPush(notification: { id: string; userId: string; departmentId: string; title: string; body: string; type: string; referenceId: string | null; actionPath: string | null }) {
  const preferenceKey = pushPreferenceKey(notification.type);
  if (preferenceKey) {
    const preferences = await prisma.notificationPreference.findUnique({
      where: { departmentId_userId: { departmentId: notification.departmentId, userId: notification.userId } },
      select: { credentialExpiryPush: true, assignmentPush: true, evaluationPush: true, dueDatePush: true },
    });
    if (preferences && !preferences[preferenceKey]) {
      await prisma.inboxNotification.update({ where: { id: notification.id }, data: { pushStatus: "DISABLED_BY_PREFERENCE" } });
      return;
    }
  }
  const account = serviceAccount();
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || String(account?.project_id || "");
  if (!account || !projectId) {
    await prisma.inboxNotification.update({ where: { id: notification.id }, data: { pushStatus: "NOT_CONFIGURED" } });
    return;
  }
  const devices = await prisma.pushDevice.findMany({ where: { userId: notification.userId, enabled: true } });
  if (!devices.length) {
    await prisma.inboxNotification.update({ where: { id: notification.id }, data: { pushStatus: "NO_DEVICE" } });
    return;
  }
  try {
    const auth = new GoogleAuth({ credentials: account, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
    const client = await auth.getClient();
    const access = await client.getAccessToken();
    const token = typeof access === "string" ? access : access.token;
    if (!token) throw new Error("Firebase access token was unavailable.");
    const failures: string[] = [];
    for (const device of devices) {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: device.token,
            notification: { title: notification.title, body: notification.body },
            data: {
              notificationId: notification.id,
              type: notification.type,
              referenceId: notification.referenceId || "",
              actionPath: notification.actionPath || "",
            },
            android: { priority: "high" },
            apns: { payload: { aps: { sound: "default", badge: 1 } } },
          },
        }),
      });
      if (!response.ok) failures.push(`${device.platform}:${response.status}`);
    }
    await prisma.inboxNotification.update({
      where: { id: notification.id },
      data: {
        pushStatus: failures.length === devices.length ? "FAILED" : failures.length ? "PARTIAL" : "SENT",
        pushAttemptedAt: new Date(),
        pushError: failures.length ? failures.join(", ") : null,
      },
    });
  } catch (error) {
    await prisma.inboxNotification.update({
      where: { id: notification.id },
      data: { pushStatus: "FAILED", pushAttemptedAt: new Date(), pushError: error instanceof Error ? error.message.slice(0, 500) : "Push failed" },
    });
  }
}

export async function notifyUser(input: NotificationInput) {
  const notification = await prisma.inboxNotification.upsert({
    where: { userId_dedupeKey: { userId: input.userId, dedupeKey: input.dedupeKey || `event:${crypto.randomUUID()}` } },
    create: { ...input, dedupeKey: input.dedupeKey || null },
    update: {},
  });
  if (notification.pushStatus === "PENDING") await sendPush(notification);
  return notification;
}

export async function registerDevice(ctx: AuthContext, input: { token?: string; platform?: string }) {
  const token = input.token?.trim();
  if (!token) throw new HttpError(400, "Push token is required.");
  const platform = input.platform === "ios" ? "ios" : input.platform === "android" ? "android" : "unknown";
  return prisma.pushDevice.upsert({
    where: { token },
    create: { token, platform, userId: ctx.userId, departmentId: ctx.departmentId },
    update: { platform, userId: ctx.userId, departmentId: ctx.departmentId, enabled: true, lastSeenAt: new Date() },
    select: { id: true, platform: true, enabled: true, lastSeenAt: true },
  });
}

export async function unregisterDevice(ctx: AuthContext, tokenValue: string) {
  const token = tokenValue.trim();
  if (!token) return { ok: true };
  await prisma.pushDevice.updateMany({ where: { token, userId: ctx.userId }, data: { enabled: false, lastSeenAt: new Date() } });
  return { ok: true };
}

async function createEscalationsForDepartment(departmentId: string) {
  const department = await prisma.department.findUnique({ where: { id: departmentId }, select: { evaluationEscalationHours: true } });
  const hours = resolveEvaluationEscalationHours(department?.evaluationEscalationHours);
  const cutoff = new Date(Date.now() - hours * 3_600_000);
  const pending = await prisma.requirementCompletion.findMany({
    where: { status: "SUBMITTED", submittedAt: { lte: cutoff }, assignment: { departmentId, ...activeAssignee } },
    include: {
      signOffs: true,
      membership: { include: { user: true } },
      requirement: { include: { section: { include: { version: { include: { template: true } } } } } },
      assignment: true,
    },
    take: 100,
  });
  for (const item of pending) {
    const stage = reviewStageForRequirement({
      evaluatorSignOffRequired: item.requirement.evaluatorSignOffRequired,
      supervisorApprovalRequired: item.requirement.supervisorApprovalRequired,
      signOffs: item.signOffs,
      submittedAt: item.submittedAt,
    });
    const assignedReviewer = stage === "SUPERVISOR" ? item.assignment.supervisorId : item.requestedEvaluatorId || item.assignment.evaluatorId;
    const officers = await prisma.departmentMembership.findMany({
      where: { departmentId, status: "ACTIVE", role: { in: ["TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"] } },
      select: { userId: true },
    });
    const recipients = [...new Set([assignedReviewer, ...officers.map((row) => row.userId)].filter(Boolean) as string[])].map((userId) => ({ userId }));
    for (const recipient of recipients) {
      await notifyUser({
        departmentId,
        userId: recipient.userId,
        type: "EVALUATION_ESCALATED",
        title: "Evaluation overdue — follow up",
        body: `${item.membership.user.name} has waited more than ${hours} hours for ${item.requirement.title}. This is a follow-up alert, not an additional approval stage.`,
        referenceType: "RequirementCompletion",
        referenceId: item.id,
        actionPath: `/evaluate?view=follow_up&focus=${encodeURIComponent(item.id)}`,
        dedupeKey: `evaluation-escalation:${item.id}:${item.submittedAt?.toISOString() || "unknown"}`,
      });
    }
  }
}

export async function getInbox(ctx: AuthContext) {
  await createEscalationsForDepartment(ctx.departmentId);
  const [items, unreadCount, memberActions, evaluatorActions, evaluatorMembership, department] = await Promise.all([
    prisma.inboxNotification.findMany({ where: { userId: ctx.userId, departmentId: ctx.departmentId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.inboxNotification.count({ where: { userId: ctx.userId, departmentId: ctx.departmentId, readAt: null } }),
    prisma.requirementCompletion.findMany({
      where: { membershipId: ctx.membershipId, status: "RETURNED" },
      include: { requirement: { include: { section: { include: { version: { include: { template: true } } } } } } },
      orderBy: { submittedAt: "desc" }, take: 50,
    }),
    ctx.role === "MEMBER" ? Promise.resolve([]) : prisma.requirementCompletion.findMany({
      where: { status: "SUBMITTED", assignment: { departmentId: ctx.departmentId, ...activeAssignee } },
      include: { membership: { include: { user: true } }, requirement: true, assignment: true, signOffs: true },
      orderBy: { submittedAt: "asc" }, take: 100,
    }),
    ctx.role === "MEMBER"
      ? Promise.resolve(null)
      : prisma.departmentMembership.findUnique({ where: { id: ctx.membershipId }, select: { evaluatorStatus: true } }),
    prisma.department.findUnique({ where: { id: ctx.departmentId }, select: { evaluationEscalationHours: true } }),
  ]);
  const escalationHours = resolveEvaluationEscalationHours(department?.evaluationEscalationHours);
  const canReview = ["EVALUATOR", "TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"].includes(ctx.role);
  const reviewerItems = !canReview || evaluatorMembership?.evaluatorStatus === "SUSPENDED" ? [] : evaluatorActions.filter((item) => {
    const stage = reviewStageForRequirement({
      evaluatorSignOffRequired: item.requirement.evaluatorSignOffRequired,
      supervisorApprovalRequired: item.requirement.supervisorApprovalRequired,
      signOffs: item.signOffs,
      submittedAt: item.submittedAt,
    });

    if (stage === "SUPERVISOR") {
      const supervisor = item.assignment.supervisorId;
      if (supervisor) {
        return supervisor === ctx.userId ||
          ((ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR") &&
            isEvaluationOverdue({ status: item.status, submittedAt: item.submittedAt, escalationHours }));
      }
      return ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR";
    }

    if (stage !== "EVALUATOR") return false;
    const evaluator = item.requestedEvaluatorId || item.assignment.evaluatorId;
    if (ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR") {
      return evaluator === ctx.userId || isEvaluationOverdue({ status: item.status, submittedAt: item.submittedAt, escalationHours });
    }
    if (evaluator) return evaluator === ctx.userId;
    return ctx.role === "EVALUATOR";
  });
  return {
    serverTime: new Date(),
    unreadCount,
    items,
    needsAction: [
      ...memberActions.map((item) => ({ id: item.id, kind: "MEMBER_CORRECTION", title: item.requirement.title, subtitle: item.requirement.section.version.template.title, submittedAt: item.submittedAt, actionPath: assignmentRecordPath(item.assignmentId) })),
      ...reviewerItems.map((item) => {
        const stage = reviewStageForRequirement({
          evaluatorSignOffRequired: item.requirement.evaluatorSignOffRequired,
          supervisorApprovalRequired: item.requirement.supervisorApprovalRequired,
          signOffs: item.signOffs,
          submittedAt: item.submittedAt,
        });
        return {
          id: item.id,
          kind: stage === "SUPERVISOR" ? ((item.assignment.supervisorId && item.assignment.supervisorId !== ctx.userId) ? "EVALUATION_FOLLOW_UP" : "SUPERVISOR_REVIEW") : ((ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR") && (item.requestedEvaluatorId || item.assignment.evaluatorId) !== ctx.userId ? "EVALUATION_FOLLOW_UP" : "EVALUATOR_REVIEW"),
          title: item.requirement.title,
          subtitle: `${item.membership.user.name} · ${stage === "SUPERVISOR" ? ((item.assignment.supervisorId && item.assignment.supervisorId !== ctx.userId) ? "Overdue supervisor sign-off — follow-up" : "Supervisor approval") : ((ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR") && (item.requestedEvaluatorId || item.assignment.evaluatorId) !== ctx.userId ? "Overdue — Training Officer follow-up" : "Awaiting evaluator sign-off")}`,
          submittedAt: item.submittedAt,
          actionPath: stage === "SUPERVISOR"
            ? ((item.assignment.supervisorId && item.assignment.supervisorId !== ctx.userId)
              ? `/evaluate?view=follow_up&focus=${encodeURIComponent(item.id)}`
              : `/evaluate?focus=${encodeURIComponent(item.id)}`)
            : ((ctx.role === "TRAINING_OFFICER" || ctx.role === "DEPARTMENT_ADMINISTRATOR") && (item.requestedEvaluatorId || item.assignment.evaluatorId) !== ctx.userId
              ? `/evaluate?view=follow_up&focus=${encodeURIComponent(item.id)}`
              : `/evaluate?focus=${encodeURIComponent(item.id)}`),
        };
      }),
    ],
  };
}

export async function runEvaluationEscalations() {
  const departments = await prisma.department.findMany({ select: { id: true } });
  for (const department of departments) await createEscalationsForDepartment(department.id);
  return { departmentsChecked: departments.length, completedAt: new Date() };
}

export async function markRead(ctx: AuthContext, id: string) {
  const result = await prisma.inboxNotification.updateMany({ where: { id, userId: ctx.userId, departmentId: ctx.departmentId }, data: { readAt: new Date() } });
  if (!result.count) throw new HttpError(404, "Inbox item not found.");
  return { id, readAt: new Date() };
}

export async function markAllRead(ctx: AuthContext) {
  await prisma.inboxNotification.updateMany({ where: { userId: ctx.userId, departmentId: ctx.departmentId, readAt: null }, data: { readAt: new Date() } });
  return { ok: true };
}
