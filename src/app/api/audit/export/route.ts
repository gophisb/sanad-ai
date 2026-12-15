import { asc } from "drizzle-orm";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import { logEvent } from "@/lib/audit";
import { buildChain, toJsonl } from "@/lib/audit-chain";
import { requireOwnerApi } from "@/lib/auth";

export const dynamic = "force-dynamic";

const MAX_ROWS = 100_000;

/** B2-6 — owner-only, tamper-evident export (verify offline with scripts/verify-audit-export.mjs). */
export async function GET(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;

  const rows = await db.select().from(auditEvents).orderBy(asc(auditEvents.id)).limit(MAX_ROWS);
  const { entries, head } = buildChain(
    rows.map((row) => ({
      id: row.id,
      ts: row.ts.toISOString(),
      actor: row.actor,
      event: row.event,
      severity: row.severity,
      detail: row.detail,
    })),
  );
  const generatedAt = new Date().toISOString();
  await logEvent("AUDIT_EXPORTED", {
    actor: "owner",
    severity: "notice",
    detail: { count: entries.length, head },
  });
  const stamp = generatedAt.slice(0, 16).replace(/[-:T]/g, "");
  return new Response(toJsonl(entries, head, generatedAt), {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "content-disposition": `attachment; filename="commander-audit-${stamp}.jsonl"`,
      "cache-control": "no-store",
    },
  });
}
