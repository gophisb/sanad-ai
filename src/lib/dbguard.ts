/**
 * Database-level guards (CB-6).
 *
 * The audit trail must be append-only at the database level, not only in
 * application code. These triggers reject UPDATE, DELETE and TRUNCATE on
 * `audit_events`. A PostgreSQL superuser can still disable triggers; full
 * tamper-resistance needs a dedicated low-privilege role (documented risk).
 */
export const AUDIT_GUARD_SQL = `
CREATE OR REPLACE FUNCTION commander_audit_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only (COMMANDER AI audit guard)';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER audit_events_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION commander_audit_immutable();

CREATE OR REPLACE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION commander_audit_immutable();
`;

export type GuardResult = { ok: boolean; error?: string };

/** Install (idempotently) the audit guard triggers on the configured database. */
export async function ensureAuditGuard(): Promise<GuardResult> {
  try {
    const { pool } = await import("@/db");
    await pool.query(AUDIT_GUARD_SQL);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unknown error" };
  }
}

/** True when both guard triggers exist on audit_events. */
export async function auditGuardActive(): Promise<boolean> {
  try {
    const { pool } = await import("@/db");
    const result = await pool.query<{ count: string }>(
      `select count(*)::text as count from pg_trigger
       where tgrelid = 'audit_events'::regclass
         and tgenabled = 'O'
         and tgname in ('audit_events_no_update_delete', 'audit_events_no_truncate')`,
    );
    return Number(result.rows[0]?.count ?? 0) === 2;
  } catch {
    return false;
  }
}
