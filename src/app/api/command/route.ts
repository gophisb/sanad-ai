import { requireOwnerApi } from "@/lib/auth";
import { createTask, runTask } from "@/lib/engine";
import { logEvent } from "@/lib/audit";
import { MAX_COMMAND_LENGTH, commandLimiter, tooManyRequests } from "@/lib/ratelimit";
import { clientKey } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const limited = commandLimiter.consume(clientKey(request.headers));
  if (!limited.ok) return tooManyRequests(limited.retryAfterMs);
  try {
    const body = (await request.json()) as { command?: string; useLlm?: boolean };
    const command = typeof body.command === "string" ? body.command : "";
    if (command.trim().length < 3) {
      return Response.json({ ok: false, error: "اكتب طلباً واضحاً (3 أحرف على الأقل)." }, { status: 400 });
    }
    if (command.length > MAX_COMMAND_LENGTH) {
      return Response.json(
        { ok: false, error: `الطلب طويل جداً (الحد ${MAX_COMMAND_LENGTH} حرف).` },
        { status: 413 },
      );
    }
    const created = await createTask(command, { useLlm: Boolean(body.useLlm) });
    const advanced = await runTask(created.task.id);
    return Response.json({ ok: true, task: advanced ?? created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطأ غير متوقع";
    await logEvent("COMMAND_FAILED", { severity: "warning", detail: { error: message.slice(0, 200) } });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
