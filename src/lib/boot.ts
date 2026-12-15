import fs from "node:fs";
import path from "node:path";
import { logEvent } from "@/lib/audit";
import { auditGuardActive, ensureAuditGuard } from "@/lib/dbguard";
import { verifyProjectRoot } from "@/lib/paths";

/** Runs once per server start (src/instrumentation.ts). Results are audited. */
export async function runBootChecks(): Promise<void> {
  const root = verifyProjectRoot();
  if (root.ok) {
    try {
      fs.mkdirSync(path.join(root.root, "workspace", "outputs"), { recursive: true });
    } catch {
      /* reported through the audit event below if the root is unusable */
    }
  }
  await logEvent(root.ok ? "BOOT_ROOT_VERIFIED" : "BOOT_ROOT_PROBLEM", {
    severity: root.ok ? "info" : "critical",
    detail: { root: root.root, source: root.source, problems: root.problems },
  });

  // With the least-privilege role (B2-1) installation is expected to fail;
  // what matters is that the guard installed by the owner role is active.
  const guard = await ensureAuditGuard();
  const active = await auditGuardActive();
  await logEvent(active ? "AUDIT_GUARD_ACTIVE" : "AUDIT_GUARD_FAILED", {
    severity: active ? "info" : "critical",
    detail: guard.ok
      ? { installedNow: true }
      : {
          installedNow: false,
          note: active
            ? "least-privilege role: existing guard verified"
            : (guard.error ?? "").slice(0, 200),
        },
  });
}
