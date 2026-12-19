import crypto from "node:crypto";

/**
 * CB-3 — owner authentication primitives (pure, dependency-free, unit-tested).
 * - passphrase: scrypt (N=16384, r=8, p=1, 64-byte key, random 16-byte salt)
 * - session: HMAC-SHA256 signed token {v, iat, exp, n} in an httpOnly cookie
 * - CSRF: Sec-Fetch-Site / Origin checks + JSON-only state-changing requests
 */

export const SESSION_COOKIE = "commander_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
export const PASSPHRASE_MIN = 10;
export const PASSPHRASE_MAX = 256;

export type OwnerCredential = {
  algo: "scrypt";
  salt: string;
  hash: string;
  n: number;
  r: number;
  p: number;
  keylen: number;
  /** Bumped to invalidate every existing session. */
  version: number;
  createdAt: string;
};

export type SessionPayload = { v: number; iat: number; exp: number; n: string };

const SCRYPT_PARAMS = { n: 16_384, r: 8, p: 1, keylen: 64 };

function scrypt(
  passphrase: string,
  salt: Buffer,
  keylen: number,
  params: { n: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      passphrase,
      salt,
      keylen,
      { N: params.n, r: params.r, p: params.p, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

/** Arabic text can arrive composed or decomposed depending on the keyboard. */
export function normalizePassphrase(input: string): string {
  return input.normalize("NFC");
}

export function validatePassphrase(input: unknown): string | null {
  if (typeof input !== "string") return "عبارة المرور مطلوبة";
  const value = normalizePassphrase(input);
  if (value.trim().length < PASSPHRASE_MIN) {
    return `عبارة المرور يجب أن تكون ${PASSPHRASE_MIN} أحرف على الأقل`;
  }
  if (value.length > PASSPHRASE_MAX) return "عبارة المرور طويلة جداً";
  return null;
}

export async function hashPassphrase(passphrase: string, version = 1): Promise<OwnerCredential> {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(normalizePassphrase(passphrase), salt, SCRYPT_PARAMS.keylen, SCRYPT_PARAMS);
  return {
    algo: "scrypt",
    salt: salt.toString("base64"),
    hash: key.toString("base64"),
    ...SCRYPT_PARAMS,
    version,
    createdAt: new Date().toISOString(),
  };
}

export function isCredential(value: unknown): value is OwnerCredential {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (
    v.algo !== "scrypt" ||
    v.n !== SCRYPT_PARAMS.n ||
    v.r !== SCRYPT_PARAMS.r ||
    v.p !== SCRYPT_PARAMS.p ||
    v.keylen !== SCRYPT_PARAMS.keylen ||
    typeof v.version !== "number" ||
    !Number.isSafeInteger(v.version) ||
    v.version < 1 ||
    typeof v.salt !== "string" ||
    typeof v.hash !== "string"
  ) return false;
  try {
    return Buffer.from(v.salt, "base64").length === 16 && Buffer.from(v.hash, "base64").length === SCRYPT_PARAMS.keylen;
  } catch {
    return false;
  }
}

export async function verifyPassphrase(
  passphrase: unknown,
  credential: OwnerCredential,
): Promise<boolean> {
  if (!isCredential(credential) || typeof passphrase !== "string" || passphrase.length === 0) return false;
  if (passphrase.length > PASSPHRASE_MAX) return false;
  const expected = Buffer.from(credential.hash, "base64");
  if (expected.length === 0) return false;
  const key = await scrypt(
    normalizePassphrase(passphrase),
    Buffer.from(credential.salt, "base64"),
    expected.length,
    credential,
  );
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

/** Constant-time comparison for arbitrary-length strings. */
export function safeEqual(a: string, b: string): boolean {
  const left = crypto.createHash("sha256").update(a, "utf8").digest();
  const right = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(left, right);
}

export function createSessionPayload(version: number, now = Date.now()): SessionPayload {
  const iat = Math.floor(now / 1000);
  return { v: version, iat, exp: iat + SESSION_TTL_SECONDS, n: crypto.randomBytes(12).toString("base64url") };
}

export function signSession(secret: Buffer, payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${signature}`;
}

export function verifySessionToken(
  secret: Buffer,
  token: string | null | undefined,
  expectedVersion: number,
  now = Date.now(),
): SessionPayload | null {
  if (!token || token.length > 1024) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, signature] = parts;
  const expected = crypto.createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const p = parsed as Record<string, unknown>;
  if (
    typeof p.v !== "number" ||
    typeof p.iat !== "number" ||
    typeof p.exp !== "number" ||
    typeof p.n !== "string"
  ) {
    return null;
  }
  const nowSec = Math.floor(now / 1000);
  if (p.exp <= nowSec || p.iat > nowSec + 60 || p.v !== expectedVersion) return null;
  return { v: p.v, iat: p.iat, exp: p.exp, n: p.n };
}

export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

export function isSecureRequest(headers: Headers, url: string): boolean {
  // Forwarded headers are attacker-controlled unless the deployment explicitly
  // places this app behind a proxy that overwrites them.
  if (process.env.COMMANDER_TRUST_PROXY === "true") {
    const forwarded = headers.get("x-forwarded-proto");
    if (forwarded) return forwarded.split(",")[0].trim().toLowerCase() === "https";
  }
  return url.toLowerCase().startsWith("https:");
}

/**
 * HTTPS: SameSite=None + Secure + Partitioned so the console also works inside
 * an embedded preview frame (CSRF is then covered by checkStateChangingRequest).
 * Plain HTTP (localhost / Termux): SameSite=Lax.
 */
export function buildSessionCookie(token: string, secure: boolean, maxAge = SESSION_TTL_SECONDS): string {
  const parts = [`${SESSION_COOKIE}=${token}`, "Path=/", "HttpOnly", `Max-Age=${maxAge}`];
  if (secure) parts.push("Secure", "SameSite=None", "Partitioned");
  else parts.push("SameSite=Lax");
  return parts.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  return buildSessionCookie("", secure, 0);
}

export type RequestVerdict = { ok: true } | { ok: false; status: number; reason: string };

/** CSRF defence for state-changing requests. Non-browser clients send neither header. */
export function checkStateChangingRequest(
  method: string,
  headers: Headers,
  requestUrl?: string,
): RequestVerdict {
  if (["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase())) return { ok: true };

  const site = headers.get("sec-fetch-site")?.toLowerCase();
  if (site && site !== "same-origin" && site !== "none") {
    return { ok: false, status: 403, reason: `cross-site request blocked (sec-fetch-site=${site})` };
  }

  // Validate Origin whenever the browser supplies it, even if Fetch Metadata
  // claims same-origin. Never derive the expected host from forwarded headers.
  const origin = headers.get("origin");
  if (origin) {
    let supplied: URL;
    let expected: URL;
    try {
      supplied = new URL(origin);
      if (!requestUrl) return { ok: false, status: 403, reason: "request URL unavailable" };
      expected = new URL(requestUrl);
      if (process.env.COMMANDER_TRUST_PROXY === "true") {
        const forwardedHost = headers.get("x-forwarded-host")?.split(",")[0].trim();
        const forwardedProto = headers.get("x-forwarded-proto")?.split(",")[0].trim();
        const trustedHost = forwardedHost || expected.host;
        const trustedProto =
          forwardedProto === "http" || forwardedProto === "https"
            ? forwardedProto
            : expected.protocol.slice(0, -1);
        const trustedOrigin = new URL(`${trustedProto}://${trustedHost}`).origin;
        if (supplied.origin !== trustedOrigin) {
          return { ok: false, status: 403, reason: "origin mismatch" };
        }
        return { ok: true };
      }
    } catch {
      return { ok: false, status: 403, reason: "invalid origin" };
    }
    if (supplied.origin !== expected.origin) {
      return { ok: false, status: 403, reason: "origin mismatch" };
    }
  }

  const contentType = (headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    return { ok: false, status: 415, reason: "content-type must be application/json" };
  }
  return { ok: true };
}

export function clientKey(headers: Headers): string {
  // Forwarded IP headers are untrusted unless the operator explicitly enables
  // a reverse proxy that overwrites them. Otherwise use one local bucket.
  if (process.env.COMMANDER_TRUST_PROXY !== "true") return "local-client";
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || "proxied-client";
  return headers.get("x-real-ip") ?? "proxied-client";
}

/**
 * In-memory failed-attempt limiter (per client key).
 *
 * This limiter is process-local: it resets on restart and is not shared across
 * multiple Node.js workers/instances. One slot is reserved for overflow traffic
 * when the bounded per-key map is full, so new keys cannot bypass limiting by
 * forcing unbounded Map growth. Overflow keys share that conservative bucket.
 */
export class AttemptLimiter {
  private static readonly OVERFLOW_KEY = "\u0000attempt-limiter-overflow";
  private readonly entries = new Map<string, { failures: number; first: number; lockedUntil: number }>();
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly lockMs: number;
  private readonly maxEntries: number;

  constructor(
    maxFailures = 5,
    windowMs = 15 * 60_000,
    lockMs = 15 * 60_000,
    maxEntries = 10_000,
  ) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 2) {
      throw new RangeError("AttemptLimiter maxEntries must be a safe integer of at least 2");
    }
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.lockMs = lockMs;
    this.maxEntries = maxEntries;
  }

  /** Remove expired, unlocked records. Work is bounded by maxEntries. */
  private pruneExpired(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.lockedUntil <= now && now - entry.first > this.windowMs) {
        this.entries.delete(key);
      }
    }
  }

  retryAfterMs(key: string, now = Date.now()): number {
    let entry = this.entries.get(key);

    if (entry) {
      if (entry.lockedUntil > now) return Math.max(0, entry.lockedUntil - now);
      if (now - entry.first > this.windowMs) {
        // Expire this key before checking the shared overflow bucket. Otherwise
        // a stale per-key record could mask an active overflow lock for one try.
        this.entries.delete(key);
        entry = undefined;
      } else {
        return 0;
      }
    }

    if (key === AttemptLimiter.OVERFLOW_KEY) return 0;
    const overflow = this.entries.get(AttemptLimiter.OVERFLOW_KEY);
    if (!overflow) return 0;
    if (overflow.lockedUntil > now) return Math.max(0, overflow.lockedUntil - now);
    if (now - overflow.first > this.windowMs) {
      this.entries.delete(AttemptLimiter.OVERFLOW_KEY);
    }
    return 0;
  }

  fail(key: string, now = Date.now()): void {
    this.pruneExpired(now);

    let storageKey = key;
    let entry = this.entries.get(storageKey);

    // A live lock always wins, even if the original failure window elapsed.
    if (entry && entry.lockedUntil > now) return;

    if (entry && now - entry.first > this.windowMs) {
      this.entries.delete(storageKey);
      entry = undefined;
    }

    if (!entry && this.entries.size >= this.maxEntries - 1) {
      // Reserve the final slot for all otherwise-untracked clients. This is
      // fail-closed under saturation and prevents attacker-controlled key churn
      // from bypassing the limiter or growing memory without bound.
      storageKey = AttemptLimiter.OVERFLOW_KEY;
      entry = this.entries.get(storageKey);
      if (entry && entry.lockedUntil > now) return;
      if (entry && now - entry.first > this.windowMs) {
        this.entries.delete(storageKey);
        entry = undefined;
      }
    }

    if (!entry) {
      this.entries.set(storageKey, { failures: 1, first: now, lockedUntil: 0 });
      return;
    }

    entry.failures += 1;
    if (entry.failures >= this.maxFailures) entry.lockedUntil = now + this.lockMs;
  }

  reset(key: string): void {
    // Do not clear the shared overflow bucket when one client authenticates.
    this.entries.delete(key);
  }
}
