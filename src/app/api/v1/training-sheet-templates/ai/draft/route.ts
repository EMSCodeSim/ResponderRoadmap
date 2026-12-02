import { DEMO_DEPARTMENT_ID } from "@/lib/demo-accounts";
import { withDemoDatabase } from "@/server/db";
import { handleError, jsonError, jsonOk } from "@/server/http";
import { getRequestSession, requireDepartmentSession } from "@/server/session";
import { generateTrainingTemplateDraft } from "@/server/services/responder-ai";
export const maxDuration = 60;
async function run(req: Request) {
  try {
    const session = await getRequestSession(req);
    if (!session) return jsonError("Authentication required.", 401);
    const ctx = await requireDepartmentSession(session);
    const body = await req.json().catch(() => ({}));
    return jsonOk(await generateTrainingTemplateDraft(ctx, String(body.kind || ""), String(body.prompt || "")));
  } catch (error) { return handleError(error); }
}
export async function POST(req: Request) {
  const session = await getRequestSession(req);
  if (session?.departmentId === DEMO_DEPARTMENT_ID) return withDemoDatabase(() => run(req));
  return run(req);
}
