import { AttemptLimiter, buildSessionCookie, checkStateChangingRequest, clearSessionCookie, clientKey, createSessionPayload, hashPassphrase, isSecureRequest, safeEqual, signSession, validatePassphrase, verifyPassphrase } from "@/lib/session";
import { createOwnerCredentialOnce, getOwnerCredential, getSessionSecret, saveOwnerCredential, verifyOwnerCookie } from "@/lib/auth";
import { logEvent } from "@/lib/audit";

export const dynamic = "force-dynamic";

const limiter = new AttemptLimiter(5, 15 * 60_000, 15 * 60_000);

function isLoopbackRequest(request: Request): boolean {
  const host = request.headers.get("host") ?? "";
  try {
    const hostname = new URL(`http://${host}`).hostname.toLowerCase();
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

function responseCookie(request: Request, token: string): string {
  return buildSessionCookie(token, isSecureRequest(request.headers, request.url));
}

export async function GET(request: Request) {
  let authenticated = false;
  let setupRequired = false;
  try {
    authenticated = await verifyOwnerCookie(request.headers.get("cookie"));
    setupRequired = !(await getOwnerCredential());
  } catch {
    setupRequired = true;
  }
  return Response.json({ ok: true, authenticated, setupRequired }, {
    headers: { "cache-control": "no-store" },
  });
}

export async function POST(request: Request) {
  const csrf = checkStateChangingRequest("POST", request.headers);
  if (!csrf.ok) {
    return Response.json({ ok: false, error: "تم رفض الطلب لأسباب أمنية." }, { status: csrf.status });
  }

  const key = clientKey(request.headers);
  const retry = limiter.retryAfterMs(key);
  if (retry > 0) {
    return Response.json({ ok: false, error: "محاولات كثيرة. انتظر قبل إعادة المحاولة." }, {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(retry / 1000)) },
    });
  }

  try {
    const body = await request.json() as Record<string, unknown>;
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "setup") {
      if (await getOwnerCredential()) {
        return Response.json({ ok: false, error: "تم إعداد حساب المالك مسبقاً." }, { status: 409 });
      }
      const setupToken = process.env.COMMANDER_SETUP_TOKEN;
      if (setupToken) {
        if (Buffer.byteLength(setupToken, "utf8") < 32 || typeof body.setupToken !== "string" || !safeEqual(body.setupToken, setupToken)) {
          limiter.fail(key);
          return Response.json({ ok: false, error: "تعذر التحقق من رمز الإعداد." }, { status: 403 });
        }
      } else if (!isLoopbackRequest(request)) {
        return Response.json({ ok: false, error: "الإعداد الأولي مسموح محلياً فقط. اضبط COMMANDER_SETUP_TOKEN بطول 32 بايتاً على الأقل للإعداد عبر الشبكة." }, { status: 403 });
      }

      const validation = validatePassphrase(body.passphrase);
      if (validation) return Response.json({ ok: false, error: validation }, { status: 400 });
      if (body.passphrase !== body.confirmPassphrase) {
        return Response.json({ ok: false, error: "عبارتا المرور غير متطابقتين." }, { status: 400 });
      }

      const credential = await hashPassphrase(body.passphrase as string, 1);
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
        await logEvent("OWNER_LOGIN_FAILED", { severity: "warning", detail: { client: key.slice(0, 80) } });
        return Response.json({ ok: false, error: "عبارة المرور غير صحيحة." }, { status: 401 });
      }
      limiter.reset(key);
      const secret = await getSessionSecret();
      const token = signSession(secret, createSessionPayload(credential.version));
      await logEvent("OWNER_LOGIN", { actor: "owner", severity: "notice" });
      return Response.json({ ok: true }, { headers: { "set-cookie": responseCookie(request, token), "cache-control": "no-store" } });
    }

    if (action === "logout") {
      if (!(await verifyOwnerCookie(request.headers.get("cookie")))) {
        return Response.json({ ok: false, error: "يلزم تسجيل الدخول أولاً." }, { status: 401 });
      }
      const credential = await getOwnerCredential();
      if (credential) await saveOwnerCredential({ ...credential, version: credential.version + 1 });
      await logEvent("OWNER_LOGOUT_ALL_SESSIONS", { actor: "owner", severity: "notice" });
      return Response.json({ ok: true }, {
        headers: { "set-cookie": clearSessionCookie(isSecureRequest(request.headers, request.url)), "cache-control": "no-store" },
      });
    }

    return Response.json({ ok: false, error: "إجراء مصادقة غير معروف." }, { status: 400 });
  } catch {
    return Response.json({ ok: false, error: "تعذرت معالجة طلب المصادقة." }, { status: 500 });
  }
}
