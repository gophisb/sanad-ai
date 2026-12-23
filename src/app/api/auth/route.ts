import { AttemptLimiter, buildSessionCookie, checkStateChangingRequest, clearSessionCookie, clientKey, createSessionPayload, hashPassphrase, isSecureRequest, safeEqual, signSession, validatePassphrase, verifyPassphrase } from "@/lib/session";
import { createOwnerCredentialOnce, getOwnerCredential, getSessionSecret, saveOwnerCredential, verifyOwnerCookie } from "@/lib/auth";
import { logEvent, logEventStrict } from "@/lib/audit";

export const dynamic = "force-dynamic";

const limiter = new AttemptLimiter(5, 15 * 60_000, 15 * 60_000);
const MAX_AUTH_BODY_BYTES = 8_192;

async function readAuthBody(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("invalid_body");
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_AUTH_BODY_BYTES) {
        await reader.cancel();
        throw new Error("body_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("invalid_body");
  return parsed as Record<string, unknown>;
}

function responseCookie(request: Request, token: string): string {
  return buildSessionCookie(token, isSecureRequest(request.headers, request.url));
}

function csrfDiagnosticCode(reason: string): string {
  if (reason.startsWith("cross-site request blocked")) return "CROSS_SITE";
  if (reason === "origin mismatch") return "ORIGIN_MISMATCH";
  if (reason === "request URL unavailable") return "REQUEST_URL_UNAVAILABLE";
  if (reason === "invalid origin") return "INVALID_ORIGIN";
  return "INVALID_CONTENT_TYPE";
}

export async function GET(request: Request) {
  try {
    const credential = await getOwnerCredential();
    const authenticated = credential
      ? await verifyOwnerCookie(request.headers.get("cookie"))
      : false;
    return Response.json({ ok: true, authenticated, setupRequired: !credential }, {
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return Response.json(
      { ok: false, error: "خدمة المصادقة غير متاحة حالياً؛ تحقق من اتصال قاعدة البيانات." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function POST(request: Request) {
  const csrf = checkStateChangingRequest("POST", request.headers, request.url);
  if (!csrf.ok) {
    const code = csrfDiagnosticCode(csrf.reason);
    // Log only the fixed diagnostic code; never log Origin, Host, cookies, or body.
    console.warn("[auth] CSRF request rejected:", code);
    return Response.json(
      { ok: false, error: "تم رفض الطلب لأسباب أمنية.", code },
      { status: csrf.status, headers: { "cache-control": "no-store" } },
    );
  }

  const key = process.env.COMMANDER_TRUST_PROXY === "true" ? clientKey(request.headers) : "local-client";
  const retry = limiter.retryAfterMs(key);
  if (retry > 0) {
    return Response.json({ ok: false, error: "محاولات كثيرة. انتظر قبل إعادة المحاولة." }, {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(retry / 1000)) },
    });
  }

  let body: Record<string, unknown>;
  try {
    const declaredLength = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declaredLength) && declaredLength > MAX_AUTH_BODY_BYTES) {
      return Response.json({ ok: false, error: "حجم طلب المصادقة أكبر من الحد المسموح." }, { status: 413 });
    }
    body = await readAuthBody(request);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === "body_too_large";
    return Response.json({ ok: false, error: tooLarge ? "حجم طلب المصادقة أكبر من الحد المسموح." : "صيغة طلب المصادقة غير صالحة." }, { status: tooLarge ? 413 : 400 });
  }

  try {
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "setup") {
      if (await getOwnerCredential()) {
        return Response.json({ ok: false, error: "تم إعداد حساب المالك مسبقاً." }, { status: 409 });
      }
      const setupToken = process.env.COMMANDER_SETUP_TOKEN;
      if (!setupToken || Buffer.byteLength(setupToken, "utf8") < 32) {
        return Response.json({ ok: false, error: "الإعداد متوقف حتى تضبط COMMANDER_SETUP_TOKEN عشوائياً بطول 32 بايتاً على الأقل في ملف البيئة." }, { status: 503 });
      }
      if (typeof body.setupToken !== "string" || !safeEqual(body.setupToken, setupToken)) {
        limiter.fail(key);
        return Response.json({ ok: false, error: "تعذر التحقق من رمز الإعداد." }, { status: 403 });
      }

      const validation = validatePassphrase(body.passphrase);
      if (validation) return Response.json({ ok: false, error: validation }, { status: 400 });
      if (body.passphrase !== body.confirmPassphrase) {
        return Response.json({ ok: false, error: "عبارتا المرور غير متطابقتين." }, { status: 400 });
      }

      const credential = await hashPassphrase(body.passphrase as string, 1);
      await logEventStrict("OWNER_SETUP_REQUESTED", { actor: "owner", severity: "notice", detail: { method: "passphrase" } });
      if (!(await createOwnerCredentialOnce(credential))) {
        return Response.json({ ok: false, error: "تم إعداد حساب المالك بالتزامن. أعد تحميل الصفحة وسجّل الدخول." }, { status: 409 });
      }
      const secret = await getSessionSecret();
      const token = signSession(secret, createSessionPayload(credential.version));
      limiter.reset(key);
      await logEvent("OWNER_INITIALISED", { actor: "owner", severity: "notice", detail: { method: "passphrase" } });
      return Response.json({ ok: true }, { headers: { "set-cookie": responseCookie(request, token), "cache-control": "no-store" } });
    }

    if (action === "login") {
      const credential = await getOwnerCredential();
      if (!credential) return Response.json({ ok: false, error: "يلزم إعداد حساب المالك أولاً.", code: "SETUP_REQUIRED" }, { status: 409 });
      const valid = await verifyPassphrase(body.passphrase, credential);
      if (!valid) {
        limiter.fail(key);
        await logEventStrict("OWNER_LOGIN_FAILED", { severity: "warning", detail: { client: key.slice(0, 80) } });
        return Response.json({ ok: false, error: "عبارة المرور غير صحيحة." }, { status: 401 });
      }
      limiter.reset(key);
      await logEventStrict("OWNER_LOGIN_SESSION_REQUESTED", { actor: "owner", severity: "notice" });
      const secret = await getSessionSecret();
      const token = signSession(secret, createSessionPayload(credential.version));
      return Response.json({ ok: true }, { headers: { "set-cookie": responseCookie(request, token), "cache-control": "no-store" } });
    }

    if (action === "logout") {
      if (!(await verifyOwnerCookie(request.headers.get("cookie")))) {
        return Response.json({ ok: false, error: "يلزم تسجيل الدخول أولاً." }, { status: 401 });
      }
      const credential = await getOwnerCredential();
      await logEventStrict("OWNER_LOGOUT_ALL_SESSIONS_REQUESTED", { actor: "owner", severity: "notice" });
      if (credential) await saveOwnerCredential({ ...credential, version: credential.version + 1 });
      return Response.json({ ok: true }, {
        headers: { "set-cookie": clearSessionCookie(isSecureRequest(request.headers, request.url)), "cache-control": "no-store" },
      });
    }

    return Response.json({ ok: false, error: "إجراء مصادقة غير معروف." }, { status: 400 });
  } catch {
    return Response.json({ ok: false, error: "تعذرت معالجة طلب المصادقة." }, { status: 500 });
  }
}
