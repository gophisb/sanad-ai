import { db } from "@/db";
import { settings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { logEvent, logEventStrict } from "@/lib/audit";
import {
  asRecord,
  asStringArray,
  type PolicySection,
  type SecurityPolicy,
} from "@/lib/types";

export const POLICY_KEY = "security_policy";

/** Default policy: local-first, deny by default for anything sensitive. */
export function defaultPolicy(): SecurityPolicy {
  return {
    version: 1,
    owner_authority: "exclusive",
    local_read: {
      enabled: true,
      approval_required: true,
      allowed_dirs: ["workspace", "docs"],
      max_bytes: 262_144,
    },
    file_write: {
      enabled: true,
      approval_required: true,
      allowed_dirs: ["workspace/outputs"],
      max_bytes: 524_288,
    },
    project_inspect: {
      enabled: true,
      approval_required: true,
      allowed_dirs: ["src", "docs", "workspace", "public"],
    },
    data_analysis: { enabled: true, approval_required: false },
    report_write: { enabled: true, approval_required: false },
    memory_write: { enabled: true, approval_required: true },
    memory_read: { enabled: true, approval_required: true },
    internet: { enabled: false, approval_required: true },
    command_exec: { enabled: false, approval_required: true },
    background_exec: { enabled: false },
    audit_log: { enabled: true },
    cloud_model: { enabled: false, approval_required: true, provider: "auto" },
    fail_safe: true,
    updated_at: new Date().toISOString(),
    updated_by: "owner:initial",
  };
}

const bool = (value: unknown, fallback: boolean) =>
  typeof value === "boolean" ? value : fallback;

function bytes(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.max(1024, Math.floor(n)), 10_485_760);
}

function section(raw: unknown, base: PolicySection): PolicySection {
  const input = asRecord(raw);
  return {
    enabled: bool(input.enabled, base.enabled),
    approval_required: bool(input.approval_required, base.approval_required),
  };
}

/** Only project-relative directories are accepted as scopes. */
export function sanitizeDirs(dirs: string[], fallback: string[]): string[] {
  const cleaned = dirs
    .map((dir) => dir.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "").trim())
    .filter(
      (dir) =>
        dir.length > 0 &&
        !dir.startsWith("/") &&
        !/^[a-zA-Z]:/.test(dir) &&
        !dir.split("/").includes("..") &&
        !dir.includes("\0"),
    );
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : fallback;
}

/** Normalise any stored/patched value into a complete, valid policy. */
export function coercePolicy(raw: unknown): SecurityPolicy {
  const base = defaultPolicy();
  const input = asRecord(raw);
  const read = asRecord(input.local_read);
  const write = asRecord(input.file_write);
  const inspect = asRecord(input.project_inspect);
  const cloud = asRecord(input.cloud_model);

  return {
    version: typeof input.version === "number" ? input.version : base.version,
    owner_authority: "exclusive",
    local_read: {
      ...section(read, base.local_read),
      allowed_dirs: sanitizeDirs(asStringArray(read.allowed_dirs), base.local_read.allowed_dirs),
      max_bytes: bytes(read.max_bytes, base.local_read.max_bytes),
    },
    file_write: {
      ...section(write, base.file_write),
      allowed_dirs: sanitizeDirs(asStringArray(write.allowed_dirs), base.file_write.allowed_dirs),
      max_bytes: bytes(write.max_bytes, base.file_write.max_bytes),
    },
    project_inspect: {
      ...section(inspect, base.project_inspect),
      allowed_dirs: sanitizeDirs(
        asStringArray(inspect.allowed_dirs),
        base.project_inspect.allowed_dirs,
      ),
    },
    data_analysis: section(input.data_analysis, base.data_analysis),
    report_write: section(input.report_write, base.report_write),
    memory_write: { ...section(input.memory_write, base.memory_write), approval_required: true },
    memory_read: section(input.memory_read, base.memory_read),
    internet: section(input.internet, base.internet),
    command_exec: section(input.command_exec, base.command_exec),
    background_exec: {
      enabled: bool(asRecord(input.background_exec).enabled, base.background_exec.enabled),
    },
    audit_log: { enabled: bool(asRecord(input.audit_log).enabled, base.audit_log.enabled) },
    cloud_model: {
      ...section(cloud, base.cloud_model),
      provider: typeof cloud.provider === "string" ? cloud.provider : "auto",
    },
    fail_safe: bool(input.fail_safe, base.fail_safe),
    updated_at: typeof input.updated_at === "string" ? input.updated_at : base.updated_at,
    updated_by: typeof input.updated_by === "string" ? input.updated_by : base.updated_by,
  };
}

export async function getPolicy(): Promise<SecurityPolicy> {
  const rows = await db.select().from(settings).where(eq(settings.key, POLICY_KEY)).limit(1);
  if (rows.length === 0) {
    const policy = defaultPolicy();
    await db.insert(settings).values({ key: POLICY_KEY, value: policy }).onConflictDoNothing();
    return policy;
  }
  return coercePolicy(rows[0].value);
}

const TRACKED_KEYS: (keyof SecurityPolicy)[] = [
  "local_read",
  "file_write",
  "project_inspect",
  "data_analysis",
  "report_write",
  "memory_write",
  "memory_read",
  "internet",
  "command_exec",
  "background_exec",
  "audit_log",
  "cloud_model",
  "fail_safe",
];

/**
 * Owner-only policy update. The planner/model can never call this path: it is
 * reachable only from the authenticated owner console and is fully audited.
 */
export async function updatePolicy(patch: unknown): Promise<SecurityPolicy> {
  const current = await getPolicy();
  const incoming = asRecord(patch);
  const merged = coercePolicy({ ...current, ...incoming });
  merged.version = current.version + 1;
  merged.updated_at = new Date().toISOString();
  merged.updated_by = "owner";

  const changed = TRACKED_KEYS.filter(
    (key) => JSON.stringify(current[key]) !== JSON.stringify(merged[key]),
  ).map(String);

  await logEventStrict("POLICY_UPDATE_REQUESTED", {
    actor: "owner",
    severity: "notice",
    detail: { version: merged.version, changed },
  });

  await db
    .insert(settings)
    .values({ key: POLICY_KEY, value: merged, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: merged, updatedAt: new Date() },
    });

  await logEvent("POLICY_UPDATED", {
    actor: "owner",
    severity: "notice",
    detail: { version: merged.version, changed },
  });
  return merged;
}
