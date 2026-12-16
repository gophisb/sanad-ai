import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import { desc } from "drizzle-orm";

export type AuditSeverity = "info" | "notice" | "warning" | "critical";

/**
 * Append an audit event. Audit failures must never break the request flow,
 * so errors are swallowed after being reported to the server console.
 */
export async function logEvent(
  event: string,
  options: { actor?: string; severity?: AuditSeverity; detail?: Record<string, unknown> } = {},
): Promise<void> {
  try {
    await db.insert(auditEvents).values({
      event,
      actor: options.actor ?? "system",
      severity: options.severity ?? "info",
      detail: options.detail ?? {},
    });
  } catch (error) {
    console.error("[audit] failed to append event", event, error);
  }
}

export async function recentEvents(limit = 60) {
  return db.select().from(auditEvents).orderBy(desc(auditEvents.id)).limit(limit);
}


/**
 * Strict audit append for operations that must not proceed without a durable
 * intent record. Unlike logEvent, this deliberately propagates database errors.
 */
export async function logEventStrict(
  event: string,
  options: { actor?: string; severity?: AuditSeverity; detail?: Record<string, unknown> } = {},
): Promise<void> {
  await db.insert(auditEvents).values({
    event,
    actor: options.actor ?? "system",
    severity: options.severity ?? "info",
    detail: options.detail ?? {},
  });
}
