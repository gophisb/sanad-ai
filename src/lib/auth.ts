import { db } from "@/db";
import { settings } from "@/db/schema";
import { eq } from "drizzle-orm";
import {
  SESSION_COOKIE,
  checkStateChangingRequest,
  readCookie,
  verifySessionToken,
  type OwnerCredential,
} from "@/lib/session";

const CREDENTIAL_KEY = "owner_credential";
const SESSION_SECRET_KEY = "session_signing_secret";

export async function getOwnerCredential(): Promise<OwnerCredential | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, CREDENTIAL_KEY)).limit(1);
  const value = row?.value;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (
    candidate.algo !== "scrypt" ||
    typeof candidate.salt !== "string" ||
    typeof candidate.hash !== "string" ||
    typeof candidate.n !== "number" ||
    typeof candidate.r !== "number" ||
    typeof candidate.p !== "number" ||
    typeof candidate.keylen !== "number" ||
    typeof candidate.version !== "number"
  ) return null;
  return candidate as OwnerCredential;
}

export async function createOwnerCredentialOnce(credential: OwnerCredential): Promise<boolean> {
  const inserted = await db.insert(settings).values({ key: CREDENTIAL_KEY, value: credential })
    .onConflictDoNothing().returning({ key: settings.key });
  return inserted.length === 1;
}

export async function saveOwnerCredential(credential: OwnerCredential): Promise<void> {
  await db.insert(settings).values({ key: CREDENTIAL_KEY, value: credential })
    .onConflictDoUpdate({ target: settings.key, set: { value: credential, updatedAt: new Date() } });
}

/** A configured secret is preferred; otherwise a random secret is persisted once in PostgreSQL. */
export async function getSessionSecret(): Promise<Buffer> {
  const configured = process.env.COMMANDER_SESSION_SECRET;
  if (configured) {
    if (Buffer.byteLength(configured, "utf8") < 32) {
      throw new Error("COMMANDER_SESSION_SECRET must contain at least 32 bytes");
    }
    return Buffer.from(configured, "utf8");
  }

  const [existing] = await db.select().from(settings).where(eq(settings.key, SESSION_SECRET_KEY)).limit(1);
  if (typeof existing?.value === "string" && existing.value.length >= 40) {
    return Buffer.from(existing.value, "base64url");
  }

  const generated = (await import("node:crypto")).randomBytes(48).toString("base64url");
  await db.insert(settings).values({ key: SESSION_SECRET_KEY, value: generated }).onConflictDoNothing();
  const [stored] = await db.select().from(settings).where(eq(settings.key, SESSION_SECRET_KEY)).limit(1);
  if (typeof stored?.value !== "string" || stored.value.length < 40) {
    throw new Error("Unable to initialise the session signing secret");
  }
  return Buffer.from(stored.value, "base64url");
}

export async function verifyOwnerCookie(cookieHeader: string | null): Promise<boolean> {
  const credential = await getOwnerCredential();
  if (!credential) return false;
  const token = readCookie(cookieHeader, SESSION_COOKIE);
  if (!token) return false;
  const secret = await getSessionSecret();
  return verifySessionToken(secret, token, credential.version) !== null;
}

export async function requireOwnerApi(request: Request): Promise<Response | null> {
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) {
    const csrf = checkStateChangingRequest(request.method, request.headers);
    if (!csrf.ok) {
      return Response.json({ ok: false, error: "تم رفض الطلب لأسباب أمنية.", code: "CSRF_REJECTED" }, {
        status: csrf.status,
        headers: { "cache-control": "no-store" },
      });
    }
  }

  try {
    if (await verifyOwnerCookie(request.headers.get("cookie"))) return null;
  } catch {
    // Fail closed if the credential store or signing secret is unavailable.
  }
  return Response.json(
    { ok: false, error: "يلزم تسجيل الدخول بصفة المالك.", code: "OWNER_AUTH_REQUIRED" },
    { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Session" } },
  );
}
