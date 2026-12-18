import { requireOwnerApi } from "@/lib/auth";
import { actionLimiter, tooManyRequests } from "@/lib/ratelimit";
import { clientKey } from "@/lib/session";
import { parseOwnerApprovalDecision } from "@/lib/approval";
import { applyTaskAction, decideApproval, getTaskDetail, type TaskAction } from "@/lib/engine";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const { id } = await params;
  const taskId = Number(id);
  if (!Number.isFinite(taskId)) {
    return Response.json({ ok: false, error: "معرّف غير صالح" }, { status: 400 });
  }
  const detail = await getTaskDetail(taskId);
  if (!detail) return Response.json({ ok: false, error: "المهمة غير موجودة" }, { status: 404 });
  return Response.json({ ok: true, task: detail });
}

export async function POST(request: Request, { params }: Ctx) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const limited = actionLimiter.consume(clientKey(request.headers));
  if (!limited.ok) return tooManyRequests(limited.retryAfterMs);
  const { id } = await params;
  const taskId = Number(id);
  if (!Number.isFinite(taskId)) {
    return Response.json({ ok: false, error: "معرّف غير صالح" }, { status: 400 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const action = typeof body.action === "string" ? body.action : "run";

  if (action === "approve") {
    const decision = parseOwnerApprovalDecision(body.decision);
    if (!decision) {
      return Response.json({ ok: false, error: "قرار الموافقة غير صالح؛ يجب تحديد granted أو denied صراحةً" }, { status: 400 });
    }
    const stepId = Number(body.stepId);
    if (!Number.isFinite(stepId)) {
      return Response.json({ ok: false, error: "معرّف الخطوة غير صالح" }, { status: 400 });
    }
    const note = typeof body.note === "string" ? body.note : undefined;
    const expected = body.expectedExternal && typeof body.expectedExternal === "object"
      ? body.expectedExternal as Record<string, unknown>
      : undefined;
    const expectedActionDigest = typeof body.expectedActionDigest === "string"
      ? body.expectedActionDigest
      : undefined;
    const result = await decideApproval(
      taskId, stepId, decision, note,
      expected && typeof expected.provider === "string" && typeof expected.host === "string"
        ? { provider: expected.provider, host: expected.host }
        : undefined,
      expectedActionDigest,
    );
    if (!result.ok) return Response.json({ ok: false, error: result.error }, { status: 400 });
    return Response.json({ ok: true, task: result.task });
  }

  const allowed: TaskAction[] = ["run", "pause", "resume", "cancel", "retry"];
  if (!allowed.includes(action as TaskAction)) {
    return Response.json({ ok: false, error: "إجراء غير معروف" }, { status: 400 });
  }
  const result = await applyTaskAction(taskId, action as TaskAction);
  if (!result.ok) return Response.json({ ok: false, error: result.error }, { status: 400 });
  return Response.json({ ok: true, task: result.task });
}
