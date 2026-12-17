import crypto from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { logEventStrict } from "@/lib/audit";

export type ExternalConsentScope = {
  purpose: "cloud_model" | "web_search";
  provider: string;
  model?: string;
  host: string;
  requestDigest: string;
  metadata?: Record<string, unknown>;
};

type StoredConsent = ExternalConsentScope & {
  issuedAt: string;
  expiresAt: string;
};

const CONSENT_PREFIX = "external_consent:";
const CONSENT_TTL_MS = 60_000;

export function digestConsentContext(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/** Issue a short-lived, server-generated bearer token for one exact outbound request. */
export async function issueExternalConsent(scope: ExternalConsentScope): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  const key = CONSENT_PREFIX + digestConsentContext(token);
  const now = new Date();
  const stored: StoredConsent = {
    ...scope,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + CONSENT_TTL_MS).toISOString(),
  };

  // Opportunistically remove abandoned consent records; this never touches audit history.
  await db.delete(settings).where(
    and(sql`left(${settings.key}, ${CONSENT_PREFIX.length}) = ${CONSENT_PREFIX}`, lt(settings.updatedAt, new Date(now.getTime() - 10 * 60_000))),
  );

  await db.insert(settings).values({ key, value: stored, updatedAt: now });
  try {
    await logEventStrict("EXTERNAL_CONSENT_ISSUED", {
      actor: "owner",
      severity: "notice",
      detail: {
        purpose: scope.purpose,
        provider: scope.provider,
        model: scope.model ?? null,
        destinationHost: scope.host,
        requestDigest: scope.requestDigest,
        expiresAt: stored.expiresAt,
        metadata: scope.metadata ?? {},
      },
    });
  } catch (error) {
    await db.delete(settings).where(eq(settings.key, key));
    throw error;
  }
  return token;
}

/** Atomically consume the token before network I/O; a token can never authorize a retry. */
export async function consumeExternalConsent(
  token: string,
  expected: Omit<ExternalConsentScope, "metadata">,
): Promise<void> {
  if (typeof token !== "string" || token.length < 32 || token.length > 128) {
    throw new Error("موافقة اتصال خارجية مفقودة أو غير صالحة.");
  }
  const key = CONSENT_PREFIX + digestConsentContext(token);
  const [row] = await db.delete(settings).where(eq(settings.key, key)).returning({ value: settings.value });
  if (!row) throw new Error("الموافقة الخارجية غير موجودة أو استُخدمت سابقاً.");

  const stored = row.value as Partial<StoredConsent>;
  const valid =
    stored.expiresAt !== undefined &&
    Date.parse(stored.expiresAt) > Date.now() &&
    stored.purpose === expected.purpose &&
    stored.provider === expected.provider &&
    (stored.model ?? undefined) === expected.model &&
    stored.host === expected.host &&
    stored.requestDigest === expected.requestDigest;

  await logEventStrict(valid ? "EXTERNAL_CONSENT_CONSUMED" : "EXTERNAL_CONSENT_REJECTED", {
    actor: "egress_gateway",
    severity: valid ? "notice" : "warning",
    detail: {
      purpose: expected.purpose,
      provider: expected.provider,
      model: expected.model ?? null,
      destinationHost: expected.host,
      requestDigest: expected.requestDigest,
      valid,
    },
  });
  if (!valid) throw new Error("الموافقة لا تطابق الوجهة أو البيانات أو انتهت صلاحيتها.");
}
