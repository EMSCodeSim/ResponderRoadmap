import * as classAssignmentWorkflow from "@/server/services/class-assignment-workflow";
import { prisma } from "@/server/db";
import { clearSessionCookie, getRequestSession, requireDepartmentSession, signSession } from "@/server/session";
import { handleError, jsonError, jsonOk } from "@/server/http";
import * as auth from "@/server/services/auth";
import * as members from "@/server/services/members";
import * as taskbooks from "@/server/services/taskbooks";
import * as taskbookAi from "@/server/services/taskbook-ai";
import * as assignments from "@/server/services/assignments";
import * as skillEvidenceEquivalencies from "@/server/services/skill-evidence-equivalencies";
import * as credentials from "@/server/services/credentials";
import * as dashboard from "@/server/services/dashboard";
import * as reports from "@/server/services/reports";
import { isoTrainingReadinessReport } from "@/server/services/iso-training-readiness";
import * as department from "@/server/services/department";
import * as memberApp from "@/server/services/memberApp";
import * as inbox from "@/server/services/inbox";
import * as classes from "@/server/services/classes";
import * as evaluators from "@/server/services/evaluators";
import * as trainingExpectations from "@/server/services/training-expectations";
import * as trainingSheetTemplates from "@/server/services/training-sheet-templates";
import * as trainingSheetComponents from "@/server/services/training-sheet-components";
import * as skillChecklists from "@/server/services/skill-checklists";
import * as trainingCleanup from "@/server/services/training-cleanup";
import * as mobilePreferences from "@/server/services/mobile-preferences";
import * as qualifications from "@/server/services/qualifications";
import * as workQueue from "@/server/services/work-queue";
import { activityText } from "@/lib/activity";
import { parseMetadata } from "@/server/http";
import { navItemsForRole, rolePermissionPreview } from "@/server/permissions";
import { taskBookAttestationRecord } from "@/lib/taskbook-attestation";
import type { Role } from "@/lib/constants";
import { isDepartmentInviteOrJoinRegistration, isOpenAccountCreationAvailable } from "@/lib/account-access";

function match(path: string[], pattern: string) {
  const parts = pattern.split("/").filter(Boolean);
  if (parts.length !== path.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(":")) params[parts[i].slice(1)] = decodeURIComponent(path[i]);
    else if (parts[i] !== path[i]) return null;
  }
  return params;
}

async function readBody(req: Request) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

export async function handleApi(req: Request, path: string[]) {
  try {
    const method = req.method;
    const url = new URL(req.url);
    const q = Object.fromEntries(url.searchParams.entries());
    const publicClass = match(path, "public/classes/:token");
    if (publicClass && method === "GET") return jsonOk(await classes.getPublicClassRegistration(publicClass.token));
    if (publicClass && method === "POST") {
      const source = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      return jsonOk(await classes.registerGuestStudent(publicClass.token, await readBody(req), source), 201);
    }

    if (method === "POST" && match(path, "auth/login")) {
      const body = await readBody(req);
      const result = await auth.login(body.email || "", body.password || "");
      return jsonOk(result);
    }
    if (method === "POST" && match(path, "auth/app-login")) {
      const body = await readBody(req);
      const result = await auth.login(body.email || "", body.password || "");
      const token = await signSession(result.session);
      return jsonOk({ ...result, token });
    }
    if (method === "POST" && match(path, "auth/department-code")) {
      const body = await readBody(req);
      return jsonOk(await auth.validateDepartmentJoinCode(body.joinCode || ""));
    }
    if (method === "POST" && match(path, "auth/register")) {
      const body = await readBody(req);
      if (!isDepartmentInviteOrJoinRegistration(body) && !isOpenAccountCreationAvailable()) {
        return jsonError("Open account creation has ended. Submit an account request for access.", 403);
      }
      const result = await auth.register(body);
      return jsonOk(result);
    }
    if (method === "POST" && match(path, "auth/app-register")) {
      const body = await readBody(req);
      if (!isDepartmentInviteOrJoinRegistration(body) && !isOpenAccountCreationAvailable()) {
        return jsonError("Open account creation has ended. Submit an account request for access.", 403);
      }
      const result = await auth.register(body);
      const token = result.session ? await signSession(result.session) : null;
      return jsonOk({ ...result, token });
    }
    if (method === "POST" && match(path, "auth/logout")) {
      await clearSessionCookie();
      return jsonOk({ ok: true });
    }
    if (method === "POST" && match(path, "auth/web-signin/request")) {
      return jsonOk(await auth.createWebSignInRequest(), 201);
    }
    if (method === "POST" && match(path, "auth/web-signin/consume")) {
      const body = await readBody(req);
      return jsonOk(await auth.consumeWebSignInRequest(body.requestId || "", body.browserSecret || ""));
    }
    if (method === "POST" && match(path, "auth/web-signin/approve")) {
      const appSession = await getRequestSession(req);
      if (!appSession) return jsonError("Authentication required.", 401);
      const body = await readBody(req);
      return jsonOk(await auth.approveWebSignInRequest(appSession, body.requestId || "", body.approvalToken || ""));
    }
    if (method === "GET" && match(path, "auth/me")) {
      const session = await getRequestSession(req);
      if (!session) return jsonError("Authentication required.", 401);
      const ctx = session.departmentId ? await requireDepartmentSession(session) : null;
      // Session bootstrap must work for every active role, including members and evaluators.
      // The department administration endpoint requires department.read and is not
      // appropriate here; only fetch the feature flags for this authenticated department.
      const features = ctx ? await prisma.department.findUnique({
        where: { id: ctx.departmentId },
        select: { enabledFeaturesJson: true },
      }) : null;
      const enabled = features ? JSON.parse(features.enabledFeaturesJson || "[]") as string[] : [];
      const nav = ctx ? navItemsForRole(ctx.role) : ["dashboard", "settings"];
      const featureNav: Record<string, string> = { classes: "CLASSES", "skill-mastery": "TRAINING_GAPS", certifications: "CREDENTIALS", reports: "REPORTS" };
      return jsonOk({ ...session, ...(ctx ? { role: ctx.role, rank: ctx.rank, departmentName: ctx.departmentName } : {}), nav: nav.filter(key => !featureNav[key] || enabled.includes(featureNav[key])), enabledFeatures: enabled });
    }

    const session = await getRequestSession(req);
    if (!session) return jsonError("Authentication required.", 401);

    if (method === "POST" && match(path, "departments")) {
      const body = await readBody(req);
      const created = await auth.createDepartment(session.userId, body);
      return jsonOk(created, 201);
    }
    if (method === "POST" && match(path, "join")) {
      const body = await readBody(req);
      const result = await department.joinByCode(session.userId, body.joinCode || "", body.shift || "");
      return jsonOk(result);
    }
    if (method === "POST" && match(path, "invitations/accept")) {
      const body = await readBody(req);
      const result = await department.acceptInvitation(session.userId, body.token || "");
      return jsonOk(result);
    }
    if (method === "PATCH" && match(path, "account")) {
      const body = await readBody(req);
      const updated = await department.updateAccount(session.userId, body);
      return jsonOk({ id: updated.id, name: updated.name, email: updated.email, phone: updated.phone });
    }
    if (method === "GET" && match(path, "account")) {
      return jsonOk(await department.getAccount(session.userId));
    }

    const ctx = await requireDepartmentSession(session);

    if (method === "GET" && match(path, "training-cleanup")) {
      return jsonOk(await trainingCleanup.listTrainingCleanupItems(ctx));
    }
    if (method === "DELETE" && match(path, "training-cleanup")) {
      const body = await readBody(req);
      return jsonOk(await trainingCleanup.deleteTrainingCleanupItem(ctx, String(body.type || "") as trainingCleanup.CleanupType, String(body.id || "")));
    }
    if (method === "GET" && match(path, "audit-history")) return jsonOk(await trainingCleanup.listAuditHistory(ctx));
    const trainingRecovery = match(path, "training-cleanup/restore/:id");
    if (method === "POST" && trainingRecovery) return jsonOk(await trainingCleanup.restoreTrainingCleanupItem(ctx, trainingRecovery.id));

    if (method === "GET" && match(path, "my-credentials")) {
      return jsonOk(await credentials.listMyCredentials(ctx));
    }
    if (method === "POST" && match(path, "my-credentials")) {
      return jsonOk(await credentials.upsertMyCredential(ctx, await readBody(req)), 201);
    }

    const appClassRegistration = match(path, "app/classes/register/:token");
    if (method === "POST" && appClassRegistration) {
      return jsonOk(await classes.registerDepartmentMember(ctx, appClassRegistration.token), 201);
    }

    // Companion Roadmap app endpoints. These are intentionally scoped to the
    // authenticated member's own membership and never expose other members or
    // the user's private, device-local Career Road data.
    if (method === "GET" && match(path, "app/assignments")) {
      return jsonOk(await memberApp.listMyAssignments(ctx));
    }
    if (method === "GET" && match(path, "app/work-queue")) {
      return jsonOk(await workQueue.getWorkQueue(ctx, { trainingOfficerDashboard: q.view === "training_officer" }));
    }
    if (method === "GET" && match(path, "app/skill-mastery")) {
      return jsonOk(await memberApp.listMySkillMastery(ctx));
    }
    if (method === "GET" && match(path, "app/evaluators")) {
      return jsonOk(await memberApp.listMyEvaluators(ctx));
    }
    if (method === "GET" && match(path, "app/sign-offs")) {
      return jsonOk(await assignments.listSignOffQueue(ctx, { ...q, view: q.view || "needs_me" }));
    }
    const appSignOff = match(path, "app/sign-offs/:id");
    if (method === "POST" && appSignOff) {
      const body = await readBody(req);
      if (body.result === "APPROVED" && body.attested !== true) {
        return jsonError("Confirm the electronic attestation before approving this requirement.", 400);
      }
      const notes =
        body.result === "APPROVED"
          ? [
              String(body.notes || "").trim(),
              taskBookAttestationRecord({ reviewerName: ctx.name, reviewerRole: ctx.role }),
            ]
              .filter(Boolean)
              .join("\n\n")
          : body.notes;
      const signed = await assignments.reviewSignOff(ctx, appSignOff.id, { ...body, notes });
      return jsonOk({ ...signed, attested: body.result === "APPROVED", signedByName: ctx.name });
    }
    if (method === "GET" && match(path, "app/inbox")) return jsonOk(await inbox.getInbox(ctx));
    const inboxRead = match(path, "app/inbox/:id/read");
    if (method === "POST" && inboxRead) return jsonOk(await inbox.markRead(ctx, inboxRead.id));
    if (method === "POST" && match(path, "app/inbox/read-all")) return jsonOk(await inbox.markAllRead(ctx));
    if (method === "POST" && match(path, "app/push-devices")) {
      const body = await readBody(req);
      return jsonOk(await inbox.registerDevice(ctx, body), 201);
    }
    if (method === "POST" && match(path, "app/push-devices/unregister")) {
      const body = await readBody(req);
      return jsonOk(await inbox.unregisterDevice(ctx, body.token || ""));
    }
    if (method === "GET" && match(path, "app/certifications/sharing")) {
      return jsonOk(await memberApp.listMySharedCertifications(ctx));
    }
    if (method === "POST" && match(path, "app/certifications/sharing")) {
      const body = await readBody(req);
      return jsonOk(await memberApp.syncMySharedCertifications(ctx, body.certifications));
    }
    if (method === "POST" && match(path, "app/activities/sharing")) {
      const body = await readBody(req);
      return jsonOk(await memberApp.syncMySharedActivities(ctx, body.activities));
    }
    const appEvidence = match(path, "app/assignments/:id/training-evidence");
    if (method === "GET" && appEvidence) {
      const detail = await assignments.getAssignmentDetail(ctx, appEvidence.id);
      if (ctx.membershipId !== detail.memberId) return jsonError("Only the assigned member may use mobile evidence.", 403);
      return jsonOk({ assignmentId: appEvidence.id, items: detail.relatedEvidence });
    }
    const appAssignment = match(path, "app/assignments/:id");
    if (method === "GET" && appAssignment) {
      return jsonOk(await memberApp.getMyAssignment(ctx, appAssignment.id));
    }
    const appSubmit = match(path, "app/assignments/:id/requirements/:requirementId/submit");
    if (method === "POST" && appSubmit) {
      const body = await readBody(req);
      return jsonOk(
        await memberApp.submitRequirement(ctx, appSubmit.id, appSubmit.requirementId, {
          memberNotes: body.memberNotes,
          evidenceDescription: body.evidenceDescription,
          evidenceType: body.evidenceType,
          clientRequestId: body.clientRequestId,
          evaluatorId: body.evaluatorId,
          checkedStepIds: body.checkedStepIds,
          memberAttested: body.memberAttested,
          classSkillResultId: body.classSkillResultId,
        }),
      );
    }

    if (method === "GET" && match(path, "app/qualifications")) return jsonOk(await qualifications.myQualifications(ctx));
    if (method === "GET" && match(path, "app/department-qualifications")) return jsonOk(await qualifications.departmentQualificationsForApp(ctx));
    if (method === "GET" && match(path, "app/certifications")) return jsonOk(await credentials.listMyCredentials(ctx));
    if (method === "POST" && match(path, "app/certifications")) return jsonOk(await credentials.upsertMyCredential(ctx, await readBody(req)), 201);
    if (method === "GET" && match(path, "app/notification-preferences")) return jsonOk(await mobilePreferences.getNotificationPreferences(ctx));
    if (method === "PATCH" && match(path, "app/notification-preferences")) return jsonOk(await mobilePreferences.updateNotificationPreferences(ctx, await readBody(req)));
    // Mobile instructors use the same class authorization, grading and audit
    // services as desktop rather than creating a second record system.
    if (method === "GET" && match(path, "app/training-sheets")) return jsonOk(await classes.listClasses(ctx, q));
    if (method === "GET" && match(path, "app/training-sheets/setup")) return jsonOk(await classes.getClassSetup(ctx));
    if (method === "POST" && match(path, "app/training-sheets")) return jsonOk(await classes.createClass(ctx, await readBody(req)), 201);
    const appRegistrationManage = match(path, "app/training-sheets/:id/registration");
    if (method === "POST" && appRegistrationManage) {
      const body = await readBody(req);
      return jsonOk(await classes.manageClassRegistration(ctx, appRegistrationManage.id, body.action));
    }
    const appRosterMember = match(path, "app/training-sheets/:id/roster/:enrollmentId");
    if (method === "POST" && appRosterMember) {
      return jsonOk(await classes.updateEnrollment(ctx, appRosterMember.id, appRosterMember.enrollmentId, await readBody(req)));
    }
    const appRosterSkill = match(path, "app/training-sheets/:id/roster/:enrollmentId/skills/:requirementId");
    if (method === "POST" && appRosterSkill) {
      return jsonOk(await classes.recordSkillResult(ctx, appRosterSkill.id, appRosterSkill.enrollmentId, appRosterSkill.requirementId, await readBody(req)));
    }
    const appClassSkillsBatch = match(path, "app/training-sheets/:id/skills/batch");
    if (method === "POST" && appClassSkillsBatch) {
      return jsonOk(await classes.recordSkillResultsBatch(ctx, appClassSkillsBatch.id, await readBody(req)));
    }
    const appEvaluationSetup = match(path, "app/training-sheets/:id/evaluation-setup");
    if (method === "PATCH" && appEvaluationSetup) {
      return jsonOk(await classes.updateClassEvaluationSetup(ctx, appEvaluationSetup.id, await readBody(req)));
    }
    if (method === "GET" && match(path, "app/training-sheet-templates")) return jsonOk(await trainingSheetTemplates.listTrainingSheetTemplates(ctx, false));
    if (method === "GET" && match(path, "app/training-sheet-components")) return jsonOk(await trainingSheetComponents.listTrainingSheetComponents(ctx, false));
    if (method === "GET" && match(path, "app/training-sheets/my-attention")) return jsonOk(await classes.listInstructorTrainingAttention(ctx));
    if (method === "GET" && match(path, "app/training-sheets/rms-actions")) return jsonOk(await classes.listRmsActionQueue(ctx));
    const appTrainingSheet = match(path, "app/training-sheets/:id");
    if (method === "GET" && appTrainingSheet) return jsonOk(await classes.getClass(ctx, appTrainingSheet.id));
    const appTrainingDocumentation = match(path, "app/training-sheets/:id/documentation");
    if (method === "PATCH" && appTrainingDocumentation) return jsonOk(await classes.updateClassDocumentation(ctx, appTrainingDocumentation.id, await readBody(req)));
    const appTrainingApprove = match(path, "app/training-sheets/:id/approve");
    if (method === "POST" && appTrainingApprove) return jsonOk(await classes.approveTrainingSheet(ctx, appTrainingApprove.id));
    const appTrainingRms = match(path, "app/training-sheets/:id/rms-entered");
    if (method === "POST" && appTrainingRms) return jsonOk(await classes.markClassEnteredIntoRms(ctx, appTrainingRms.id, await readBody(req)));

    if (method === "GET" && match(path, "qualification-roles")) return jsonOk(await qualifications.listRoles(ctx));
    if (method === "POST" && match(path, "qualification-roles")) return jsonOk(await qualifications.createRole(ctx, await readBody(req)), 201);
    const qualificationAuth = match(path, "members/:membershipId/qualifications/:roleId");
    if (method === "PATCH" && qualificationAuth) return jsonOk(await qualifications.setAuthorization(ctx, qualificationAuth.membershipId, qualificationAuth.roleId, await readBody(req)));

    if (method === "GET" && match(path, "dashboard")) return jsonOk(await dashboard.getDashboard(ctx));
    if (method === "GET" && match(path, "inbox")) return jsonOk(await inbox.getInbox(ctx));
    const portalInboxRead = match(path, "inbox/:id/read");
    if (method === "POST" && portalInboxRead) return jsonOk(await inbox.markRead(ctx, portalInboxRead.id));
    if (method === "POST" && match(path, "inbox/read-all")) return jsonOk(await inbox.markAllRead(ctx));

    if (method === "GET" && match(path, "evaluator-management/candidates")) {
      return jsonOk(await evaluators.listEvaluatorCandidates(ctx));
    }
    if (method === "POST" && match(path, "evaluator-management")) {
      const body = await readBody(req);
      return jsonOk(await evaluators.addEvaluator(ctx, body.membershipId, body.approvalLevel), 201);
    }
    if (method === "GET" && match(path, "evaluator-management")) {
      return jsonOk(await evaluators.listEvaluatorManagement(ctx));
    }
    const evaluatorStatus = match(path, "evaluator-management/:membershipId");
    if (method === "DELETE" && evaluatorStatus) {
      return jsonOk(await evaluators.removeEvaluator(ctx, evaluatorStatus.membershipId));
    }
    if (method === "PATCH" && evaluatorStatus) {
      return jsonOk(await evaluators.updateEvaluator(ctx, evaluatorStatus.membershipId, await readBody(req)));
    }
    const evaluatorReassign = match(path, "evaluator-management/:userId/reassign");
    if (method === "POST" && evaluatorReassign) {
      const body = await readBody(req);
      return jsonOk(await evaluators.reassignEvaluator(ctx, evaluatorReassign.userId, body.newEvaluatorId));
    }

    if (method === "GET" && match(path, "training-sheet-templates")) {
      return jsonOk(await trainingSheetTemplates.listTrainingSheetTemplates(ctx, q.archived === "all"));
    }
    if (method === "GET" && match(path, "training-sheet-components")) {
      return jsonOk(await trainingSheetComponents.listTrainingSheetComponents(ctx, q.archived === "all"));
    }
    if (method === "GET" && match(path, "skill-checklists")) return jsonOk(await skillChecklists.listSkillChecklists(ctx, q.archived === "all"));
    if (method === "POST" && match(path, "skill-checklists")) return jsonOk(await skillChecklists.saveSkillChecklist(ctx, await readBody(req)), 201);
    const skillChecklist = match(path, "skill-checklists/:id");
    if (method === "PATCH" && skillChecklist) return jsonOk(await skillChecklists.saveSkillChecklist(ctx, await readBody(req), skillChecklist.id));
    const archiveSkillChecklist = match(path, "skill-checklists/:id/archive");
    if (method === "POST" && archiveSkillChecklist) return jsonOk(await skillChecklists.archiveSkillChecklist(ctx, archiveSkillChecklist.id));
    if (method === "POST" && match(path, "training-sheet-components")) {
      return jsonOk(await trainingSheetComponents.saveTrainingSheetComponent(ctx, await readBody(req)), 201);
    }
    const trainingSheetComponent = match(path, "training-sheet-components/:id");
    if (method === "PATCH" && trainingSheetComponent) {
      return jsonOk(await trainingSheetComponents.saveTrainingSheetComponent(ctx, await readBody(req), trainingSheetComponent.id));
    }
    const archiveTrainingSheetComponent = match(path, "training-sheet-components/:id/archive");
    if (method === "POST" && archiveTrainingSheetComponent) {
      return jsonOk(await trainingSheetComponents.archiveTrainingSheetComponent(ctx, archiveTrainingSheetComponent.id));
    }
    if (method === "POST" && match(path, "training-sheet-templates")) {
      return jsonOk(await trainingSheetTemplates.createTrainingSheetTemplate(ctx, await readBody(req)), 201);
    }
    const trainingSheetTemplate = match(path, "training-sheet-templates/:id");
    if (method === "PATCH" && trainingSheetTemplate) {
      return jsonOk(await trainingSheetTemplates.updateTrainingSheetTemplate(ctx, trainingSheetTemplate.id, await readBody(req)));
    }
    const archiveTrainingSheetTemplate = match(path, "training-sheet-templates/:id/archive");
    if (method === "POST" && archiveTrainingSheetTemplate) {
      return jsonOk(await trainingSheetTemplates.archiveTrainingSheetTemplate(ctx, archiveTrainingSheetTemplate.id));
    }

    if (method === "GET" && match(path, "classes/setup")) return jsonOk(await classes.getClassSetup(ctx));
    if (method === "GET" && match(path, "classes")) return jsonOk(await classes.listClasses(ctx, q));
    if (method === "POST" && match(path, "classes/quick-draft")) {
      return jsonOk(await classes.createClass(ctx, await readBody(req), { quickDraft: true }), 201);
    }
    if (method === "POST" && match(path, "classes")) {
      const body = await readBody(req);
      return jsonOk(await classes.createClass(ctx, body), 201);
    }
    const classTaskBook = match(path, "classes/:id/assign-task-book");
    if (method === "POST" && classTaskBook)
      return jsonOk(await classAssignmentWorkflow.assignClassTaskBook(ctx, classTaskBook.id, await readBody(req)));
    const manualGuest = match(path, "classes/:id/roster/manual");
    if (method === "POST" && manualGuest)
      return jsonOk(await classes.addManualGuestToClass(ctx, manualGuest.id, await readBody(req)), 201);
    const classProctor = match(path, "classes/:id/proctors");
    if (method === "POST" && classProctor) {
      return jsonOk(await classes.assignClassProctor(ctx, classProctor.id, await readBody(req)));
    }
    const classRosterImport = match(path, "classes/:id/roster/import");
    if (method === "POST" && classRosterImport) {
      const body = await readBody(req);
      return jsonOk(await classes.importClassRoster(ctx, classRosterImport.id, body.membershipIds));
    }
    const classRegistration = match(path, "classes/:id/registration");
    if (method === "POST" && classRegistration) {
      const body = await readBody(req);
      return jsonOk(await classes.manageClassRegistration(ctx, classRegistration.id, body.action));
    }
    const classCloseValidation = match(path, "classes/:id/close-validation");
    if (method === "GET" && classCloseValidation) {
      return jsonOk(await classes.validateClassClosure(ctx, classCloseValidation.id));
    }
    const classDocumentation = match(path, "classes/:id/documentation");
    if (method === "PATCH" && classDocumentation) return jsonOk(await classes.updateClassDocumentation(ctx, classDocumentation.id, await readBody(req)));
    const classApprove = match(path, "classes/:id/approve");
    if (method === "POST" && classApprove) return jsonOk(await classes.approveTrainingSheet(ctx, classApprove.id));
    const classRmsEntered = match(path, "classes/:id/rms-entered");
    if (method === "POST" && classRmsEntered) return jsonOk(await classes.markClassEnteredIntoRms(ctx, classRmsEntered.id, await readBody(req)));
    const classStatus = match(path, "classes/:id/status");
    if (method === "POST" && classStatus) {
      const body = await readBody(req);
      return jsonOk(await classes.updateClassStatus(ctx, classStatus.id, body.status));
    }
    const classEnrollment = match(path, "classes/:id/roster/:enrollmentId");
    if (method === "POST" && classEnrollment) {
      const body = await readBody(req);
      return jsonOk(await classes.updateEnrollment(ctx, classEnrollment.id, classEnrollment.enrollmentId, body));
    }
    const classSkill = match(path, "classes/:id/roster/:enrollmentId/skills/:requirementId");
    if (method === "POST" && classSkill) {
      const body = await readBody(req);
      return jsonOk(await classes.recordSkillResult(ctx, classSkill.id, classSkill.enrollmentId, classSkill.requirementId, body));
    }
    const classSkillsBatch = match(path, "classes/:id/skills/batch");
    if (method === "POST" && classSkillsBatch) {
      return jsonOk(await classes.recordSkillResultsBatch(ctx, classSkillsBatch.id, await readBody(req)));
    }
    const classEvaluationSetup = match(path, "classes/:id/evaluation-setup");
    if (method === "PATCH" && classEvaluationSetup) {
      return jsonOk(await classes.updateClassEvaluationSetup(ctx, classEvaluationSetup.id, await readBody(req)));
    }
    const classCsvExport = match(path, "classes/:id/export.csv");
    if (method === "GET" && classCsvExport) {
      const csv = await classes.getClassCsvExport(ctx, classCsvExport.id);
      return new Response(csv, { status: 200, headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="training-${classCsvExport.id}.csv"`, "cache-control": "private, no-store" } });
    }
    const classExportRecord = match(path, "classes/:id/export");
    if (method === "GET" && classExportRecord) return jsonOk(await classes.getClassExportRecord(ctx, classExportRecord.id));
    const classDetail = match(path, "classes/:id");
    if (method === "GET" && classDetail) return jsonOk(await classes.getClass(ctx, classDetail.id));

    if (method === "GET" && match(path, "members")) return jsonOk(await members.listMembers(ctx, q));
    const memberId = match(path, "members/:id");
    if (method === "GET" && match(path, "role-permissions")) return jsonOk(rolePermissionPreview(ctx));
    const memberTrainingHistory = match(path, "members/:id/training-history");
    if (method === "GET" && memberTrainingHistory) return jsonOk(await members.getMemberTrainingHistory(ctx, memberTrainingHistory.id, { start: q.start, end: q.end, cursor: q.cursor, limit: q.limit }));
    const memberQualifications = match(path, "members/:id/qualifications");
    if (method === "GET" && memberQualifications) return jsonOk(await qualifications.memberQualifications(ctx, memberQualifications.id));
    if (method === "GET" && memberId) return jsonOk(await members.getMember(ctx, memberId.id));
    if (method === "PATCH" && memberId) {
      const body = await readBody(req);
      return jsonOk(await members.updateMember(ctx, memberId.id, body));
    }
    if (method === "POST" && match(path, `members/${memberId?.id}/notes`)) {
      /* handled below */
    }
    const memberNotes = match(path, "members/:id/notes");
    if (method === "POST" && memberNotes) {
      const body = await readBody(req);
      return jsonOk(await members.addMemberNote(ctx, memberNotes.id, body.body || ""), 201);
    }
    const memberApprove = match(path, "members/:id/approve");
    if (method === "POST" && memberApprove) {
      const body = await readBody(req);
      return jsonOk(await members.approveMembership(ctx, memberApprove.id, body.approve !== false));
    }

    if (method === "POST" && match(path, "task-books/ai/draft")) {
      const body = await readBody(req);
      return jsonOk(await taskbookAi.generateTaskBookDraft(ctx, String(body.prompt || "")));
    }
    if (method === "POST" && match(path, "task-books/ai/import-pdf")) {
      const body = await readBody(req);
      return jsonOk(await taskbookAi.importPdfTaskBookDraft(ctx, body));
    }
    if (method === "GET" && match(path, "task-books")) return jsonOk(await taskbooks.listTaskBooks(ctx, q));
    if (method === "GET" && match(path, "task-books/starters")) return jsonOk(taskbooks.listStarters());
    if (method === "POST" && match(path, "task-books")) {
      const body = await readBody(req);
      return jsonOk(await taskbooks.createTaskBook(ctx, body), 201);
    }
    const tbDup = match(path, "task-books/:id/duplicate");
    if (method === "POST" && tbDup) return jsonOk(await taskbooks.duplicateTaskBook(ctx, tbDup.id), 201);
    const tbReview = match(path, "task-books/:id/review");
    if (method === "GET" && tbReview) return jsonOk(await taskbooks.getTaskBookReview(ctx, tbReview.id));
    const tb = match(path, "task-books/:id");
    if (method === "GET" && tb) return jsonOk(await taskbooks.getTaskBook(ctx, tb.id));
    if (method === "PATCH" && tb) {
      const body = await readBody(req);
      return jsonOk(await taskbooks.updateTaskBookMeta(ctx, tb.id, body));
    }
    const tbDraft = match(path, "task-books/:id/draft");
    if (method === "PUT" && tbDraft) {
      const body = await readBody(req);
      return jsonOk(await taskbooks.saveDraftStructure(ctx, tbDraft.id, body.sections || []));
    }
    const tbPublish = match(path, "task-books/:id/publish");
    if (method === "POST" && tbPublish) {
      const body = await readBody(req);
      return jsonOk(await taskbooks.publishTaskBook(ctx, tbPublish.id, { force: Boolean(body.force) }));
    }
    const tbVersion = match(path, "task-books/:id/new-version");
    if (method === "POST" && tbVersion) return jsonOk(await taskbooks.startNewVersion(ctx, tbVersion.id));

    if (method === "GET" && match(path, "assignments")) return jsonOk(await assignments.listAssignments(ctx));
    if (method === "POST" && match(path, "assignments")) {
      const body = await readBody(req);
      return jsonOk(await assignments.createAssignments(ctx, body), 201);
    }
    if (method === "GET" && match(path, "evaluators")) return jsonOk(await assignments.listEvaluators(ctx));
    const asgPrint = match(path, "assignments/:id/print");
    if (method === "GET" && asgPrint) return jsonOk(await assignments.getPrintRecord(ctx, asgPrint.id));
    const asgDetail = match(path, "assignments/:id/detail");
    if (method === "GET" && asgDetail) return jsonOk(await assignments.getAssignmentDetail(ctx, asgDetail.id));
    if (method === "GET" && match(path, "skill-evidence-equivalencies/skills")) return jsonOk(await skillEvidenceEquivalencies.listEligibleSkillRequirements(ctx));
    if (method === "GET" && match(path, "skill-evidence-equivalencies")) return jsonOk(await skillEvidenceEquivalencies.listSkillEvidenceEquivalencies(ctx));
    if (method === "POST" && match(path, "skill-evidence-equivalencies")) return jsonOk(await skillEvidenceEquivalencies.approveSkillEvidenceEquivalency(ctx, await readBody(req)));
    const revokeEquivalency = match(path, "skill-evidence-equivalencies/:id/revoke");
    if (method === "POST" && revokeEquivalency) return jsonOk(await skillEvidenceEquivalencies.revokeSkillEvidenceEquivalency(ctx, revokeEquivalency.id));
    const asgSubmit = match(path, "assignments/:id/requirements/:reqId/submit");
    if (method === "POST" && asgSubmit) {
      const body = await readBody(req);
      return jsonOk(await assignments.submitRequirement(ctx, asgSubmit.id, asgSubmit.reqId, body));
    }
    const asg = match(path, "assignments/:id");
    if (method === "GET" && asg) return jsonOk(await assignments.getAssignmentDetail(ctx, asg.id));
    if (method === "PATCH" && asg) return jsonOk(await assignments.updateAssignmentMetadata(ctx, asg.id, await readBody(req)));
    const taskBookRmsEntered = match(path, "assignments/:id/rms-entered");
    if (method === "POST" && taskBookRmsEntered) return jsonOk(await assignments.markTaskBookEnteredIntoRms(ctx, taskBookRmsEntered.id, await readBody(req)));

    if (method === "GET" && match(path, "sign-offs")) return jsonOk(await assignments.listSignOffQueue(ctx, q));
    const so = match(path, "sign-offs/:id");
    if (method === "POST" && so) {
      const body = await readBody(req);
      if (body.result === "APPROVED" && body.attested !== true) {
        return jsonError("Confirm the electronic attestation before approving this requirement.", 400);
      }
      const notes =
        body.result === "APPROVED"
          ? [
              String(body.notes || "").trim(),
              taskBookAttestationRecord({ reviewerName: ctx.name, reviewerRole: ctx.role }),
            ]
              .filter(Boolean)
              .join("\n\n")
          : body.notes;
      const signed = await assignments.reviewSignOff(ctx, so.id, { ...body, notes });
      return jsonOk({
        ...signed,
        attested: body.result === "APPROVED",
        signedByName: ctx.name,
      });
    }

    if (method === "GET" && match(path, "credentials")) return jsonOk(await credentials.listCredentials(ctx, q));
    if (method === "POST" && match(path, "credentials")) {
      const body = await readBody(req);
      return jsonOk(await credentials.upsertCredential(ctx, body), 201);
    }
    if (method === "GET" && match(path, "credential-types")) return jsonOk(await credentials.listCredentialTypes(ctx));
    if (method === "POST" && match(path, "credential-types")) {
      const body = await readBody(req);
      return jsonOk(await credentials.createCredentialType(ctx, body), 201);
    }
    const credentialTypeRequirements = match(path, "credential-types/:id/requirements");
    if (method === "PATCH" && credentialTypeRequirements) {
      return jsonOk(await credentials.updateCredentialTypeRequirements(ctx, credentialTypeRequirements.id, await readBody(req)));
    }

    if (method === "GET" && match(path, "training-expectations")) return jsonOk(await trainingExpectations.listTrainingExpectations(ctx));
    if (method === "POST" && match(path, "training-expectations")) return jsonOk(await trainingExpectations.createTrainingExpectation(ctx, await readBody(req)), 201);
    const trainingExpectation = match(path, "training-expectations/:id");
    if (method === "PATCH" && trainingExpectation) return jsonOk(await trainingExpectations.updateTrainingExpectation(ctx, trainingExpectation.id, await readBody(req)));
    if (method === "DELETE" && trainingExpectation) return jsonOk(await trainingExpectations.deleteTrainingExpectation(ctx, trainingExpectation.id));

    if (method === "GET" && match(path, "department")) return jsonOk(await department.getDepartment(ctx));
    if (method === "PATCH" && match(path, "department")) {
      const body = await readBody(req);
      return jsonOk(await department.updateDepartment(ctx, body));
    }
    if (method === "GET" && match(path, "invitations")) return jsonOk(await department.listInvitations(ctx));
    if (method === "GET" && match(path, "enrollment")) return jsonOk(await department.getEnrollment(ctx));
    if (method === "POST" && match(path, "invitations")) {
      const body = await readBody(req);
      return jsonOk(await department.createInvitation(ctx, body), 201);
    }
    if (method === "POST" && match(path, "invitations/bulk")) {
      const body = await readBody(req);
      return jsonOk(await department.bulkCreateInvitations(ctx, body.rows, body.manual === true), 201);
    }
    const invitationResend = match(path, "invitations/:id/resend");
    if (method === "POST" && invitationResend) {
      const body = req.body ? await readBody(req) : {};
      return jsonOk(await department.resendInvitation(ctx, invitationResend.id, body.manual === true));
    }
    const invitationRevoke = match(path, "invitations/:id/revoke");
    if (method === "POST" && invitationRevoke) {
      return jsonOk(await department.revokeInvitation(ctx, invitationRevoke.id));
    }

    if (method === "GET" && match(path, "activity")) {
      const events = await department.listActivity(ctx);
      return jsonOk(
        events.map((event) => ({
          id: event.id,
          type: event.type,
          timestamp: event.timestamp,
          text: activityText(event.type, parseMetadata(event.metadataJson), event.user?.name ?? null),
          metadata: parseMetadata(event.metadataJson),
        })),
      );
    }

    if (method === "GET" && match(path, "reports/task-book-progress")) {
      return jsonOk(await reports.taskBookProgressReport(ctx, q));
    }
    if (method === "GET" && match(path, "reports/certifications")) {
      return jsonOk(await reports.certificationReport(ctx, q));
    }
    if (method === "GET" && match(path, "reports/training-sheets")) {
      return jsonOk(await reports.listTrainingSheetBatches(ctx));
    }
    if (method === "GET" && match(path, "reports/iso-training-readiness")) {
      return jsonOk(await isoTrainingReadinessReport(ctx, q.period));
    }
    if (method === "GET" && match(path, "reports/training-hours")) {
      return jsonOk(await reports.trainingHoursReport(ctx, q.year));
    }
    if (method === "GET" && match(path, "reports/training-gaps")) {
      return jsonOk(await reports.trainingGapsReport(ctx));
    }
    if (method === "GET" && match(path, "reports/skill-mastery")) {
      return jsonOk(await reports.skillMasteryReport(ctx));
    }
    if (method === "PATCH" && match(path, "reports/skill-mastery/settings")) {
      return jsonOk(await reports.updateSkillMasterySettings(ctx, await readBody(req)));
    }
    const trainingSheet = match(path, "reports/training-sheet/:id");
    if (method === "GET" && trainingSheet) return jsonOk(await reports.trainingSheetReport(ctx, trainingSheet.id));
    const classTrainingSheet = match(path, "reports/class-training-sheet/:id");
    if (method === "GET" && classTrainingSheet) return jsonOk(await reports.classTrainingSheetReport(ctx, classTrainingSheet.id));
    const training = match(path, "reports/training-record/:id");
    if (method === "GET" && training) return jsonOk(await reports.memberTrainingRecord(ctx, training.id));
    if (method === "GET" && match(path, "reports/compliance")) return jsonOk(await reports.complianceSnapshot(ctx));

    return jsonError("Not found.", 404);
  } catch (error) {
    return handleError(error);
  }
}

export type { Role };
