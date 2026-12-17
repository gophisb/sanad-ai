import { requireOwnerApi } from "@/lib/auth";
import { createTask, runTask } from "@/lib/engine";
import { getPolicy } from "@/lib/policy";
import { resolveProvider } from "@/lib/llm";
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
    const body = (await request.json()) as { command?: string; useLlm?: boolean; approvedProvider?: string; approvedModel?: string; approvedHost?: string | null };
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
    if (body.useLlm === true) {\n      const policy = await getPolicy();\n      if (!policy.internet.enabled || !policy.cloud_model.enabled) {\n        return Response.json({ ok: false, error: "الاتصال الخارجي معطّل في السياسة الأمنية." }, { status: 403 });\n      }\n      const provider = resolveProvider(policy.cloud_model.provider);\n      if (!provider) return Response.json({ ok: false, error: "لا يوجد مزوّد نموذج مهيأ." }, { status: 409 });\n      let actualHost = "";\n      try { actualHost = new URL(provider.baseUrl).host; } catch {\n        return Response.json({ ok: false, error: "عنوان مزوّد النموذج غير صالح." }, { status: 503 });\n      }\n      if (body.approvedProvider !== provider.name || body.approvedModel !== provider.model || body.approvedHost !== actualHost) {\n        return Response.json({ ok: false, error: "تغيّرت وجهة النموذج أو هويته منذ عرض الموافقة. حدّث الصفحة وراجع الوجهة قبل إعادة المحاولة.", code: "EXTERNAL_CONSENT_MISMATCH" }, { status: 409 });\n      }\n    }\n    const created = await createTask(command, { useLlm: Boolean(body.useLlm) });
    const advanced = await runTask(created.task.id);
    return Response.json({ ok: true, task: advanced ?? created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطأ غير متوقع";
    await logEvent("COMMAND_FAILED", { severity: "warning", detail: { error: message.slice(0, 200) } });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
