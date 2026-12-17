import { requireOwnerApi } from "@/lib/auth";
import { createTask, runTask } from "@/lib/engine";
import { resolveProvider } from "@/lib/llm";
import { logEvent } from "@/lib/audit";
import { getPolicy } from "@/lib/policy";
import { MAX_COMMAND_LENGTH, commandLimiter, tooManyRequests } from "@/lib/ratelimit";
import { clientKey } from "@/lib/session";
import { digestConsentContext, issueExternalConsent } from "@/lib/external-consent";

export const dynamic = "force-dynamic";

type CommandBody = {
  command?: string;
  useLlm?: boolean;
  approvedProvider?: string;
  approvedModel?: string;
  approvedHost?: string | null;
};

export async function POST(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;

  const limited = commandLimiter.consume(clientKey(request.headers));
  if (!limited.ok) return tooManyRequests(limited.retryAfterMs);

  try {
    const body = (await request.json()) as CommandBody;
    const command = typeof body.command === "string" ? body.command : "";

    if (command.trim().length < 3) {
      return Response.json(
        { ok: false, error: "اكتب طلباً واضحاً (3 أحرف على الأقل)." },
        { status: 400 },
      );
    }
    if (command.length > MAX_COMMAND_LENGTH) {
      return Response.json(
        { ok: false, error: `الطلب طويل جداً (الحد ${MAX_COMMAND_LENGTH} حرف).` },
        { status: 413 },
      );
    }

    let externalConsentToken: string | undefined;
    // Authenticated owner confirmation becomes a short-lived server-side token.
    if (body.useLlm === true) {
      const policy = await getPolicy();
      if (!policy.internet.enabled || !policy.cloud_model.enabled) {
        return Response.json(
          { ok: false, error: "الاتصال الخارجي معطّل في السياسة الأمنية." },
          { status: 403 },
        );
      }

      const provider = resolveProvider(policy.cloud_model.provider);
      if (!provider) {
        return Response.json({ ok: false, error: "لا يوجد مزوّد نموذج مهيأ." }, { status: 409 });
      }

      let actualHost: string;
      try {
        actualHost = new URL(provider.baseUrl).host;
      } catch {
        return Response.json(
          { ok: false, error: "عنوان مزوّد النموذج غير صالح." },
          { status: 503 },
        );
      }

      if (
        body.approvedProvider !== provider.name ||
        body.approvedModel !== provider.model ||
        body.approvedHost !== actualHost
      ) {
        return Response.json(
          {
            ok: false,
            error:
              "تغيّرت وجهة النموذج أو هويته منذ عرض الموافقة. حدّث الصفحة وراجع الوجهة قبل إعادة المحاولة.",
            code: "EXTERNAL_CONSENT_MISMATCH",
          },
          { status: 409 },
        );
      }

      externalConsentToken = await issueExternalConsent({
        purpose: "cloud_model",
        provider: provider.name,
        model: provider.model,
        host: actualHost,
        requestDigest: digestConsentContext(command.trim()),
        metadata: {
          commandLength: command.trim().length,
          includesToolCatalog: true,
          includesWorkspaceFileNames: true,
          includesFileContents: false,
        },
      });
    }

    const created = await createTask(command, {
      useLlm: body.useLlm === true,
      externalConsentToken,
    });
    const advanced = await runTask(created.task.id);
    return Response.json({ ok: true, task: advanced ?? created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "خطأ غير متوقع";
    await logEvent("COMMAND_FAILED", {
      severity: "warning",
      detail: { error: message.slice(0, 200) },
    });
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
