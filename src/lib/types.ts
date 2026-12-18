/** Shared contracts between the planner, the security gate, the tools and the UI. */

export type RiskLevel = "safe" | "sensitive" | "external";

export type PolicySectionName =
  | "none"
  | "local_read"
  | "file_write"
  | "project_inspect"
  | "data_analysis"
  | "report_write"
  | "memory_write"
  | "memory_read"
  | "internet"
  | "command_exec";

export type PolicySection = {
  enabled: boolean;
  approval_required: boolean;
};

export type ScopedPolicySection = PolicySection & { allowed_dirs: string[] };

export type SecurityPolicy = {
  version: number;
  owner_authority: "exclusive";
  local_read: ScopedPolicySection & { max_bytes: number };
  file_write: ScopedPolicySection & { max_bytes: number };
  project_inspect: ScopedPolicySection;
  data_analysis: PolicySection;
  report_write: PolicySection;
  memory_write: PolicySection;
  memory_read: PolicySection;
  internet: PolicySection;
  command_exec: PolicySection;
  background_exec: { enabled: boolean };
  audit_log: { enabled: boolean };
  cloud_model: PolicySection & { provider: string };
  fail_safe: boolean;
  updated_at: string;
  updated_by: string;
};

export type ToolInput = Record<string, unknown>;

export type StepSummary = {
  idx: number;
  title: string;
  tool: string;
  summary: string;
  data?: Record<string, unknown> | null;
};

export type ToolContext = {
  taskId: number;
  taskTitle: string;
  command: string;
  /** Stable task creation time, used when preparing deterministic documents. */
  taskCreatedAt?: Date;
  previous: StepSummary[];
  policy: SecurityPolicy;
  /** Stable identity for this task step; unchanged across retries. */
  executionKey: string;
  /** Hash of the exact normalized tool input for this step. */
  executionFingerprint: string;
  /** Number of times this step has been claimed, including the current attempt. */
  executionAttempt: number;
  externalConsentToken?: string;
};

export type ToolResult = {
  ok: boolean;
  summary: string;
  data?: Record<string, unknown>;
  error?: string;
};

export type ToolVerification = {
  ok: boolean;
  summary: string;
  evidence?: Record<string, unknown>;
};

export type ToolPreparationContext = Omit<ToolContext, "executionKey" | "executionFingerprint" | "executionAttempt" | "externalConsentToken">;

export type ToolInputPreparation =
  | { ok: true; input: ToolInput }
  | { ok: false; error: string };

export type ToolSpec = {
  name: string;
  title: string;
  description: string;
  risk: RiskLevel;
  /** Primary policy section: must be enabled, and its approval rule applies. */
  section: PolicySectionName;
  /** Extra sections with the same full semantics (enabled + approval rule). */
  alsoRequires?: PolicySectionName[];
  /** Sections that only need to be enabled (their approval rule does not apply). */
  requiresEnabled?: PolicySectionName[];
  inputs: string[];
  /** Set for durable side effects that must be read back before success is recorded. */
  requiresVerification?: boolean;
  /** Retry policy for actions that may produce durable side effects. */
  retrySafety?: "safe_retry" | "reconcile_first" | "manual_only";
  /** Recover a previously completed effect; null means no matching effect is observable. */
  reconcile?: (input: ToolInput, ctx: ToolContext) => Promise<ToolResult | null>;
  /** Materialize all context-derived action data before approval and persist it as input. */
  prepareInput?: (input: ToolInput, ctx: ToolPreparationContext) => ToolInputPreparation;
  verify?: (input: ToolInput, ctx: ToolContext, result: ToolResult) => Promise<ToolVerification>;
  run: (input: ToolInput, ctx: ToolContext) => Promise<ToolResult>;
};

export type PlannedStep = {
  title: string;
  description: string;
  tool: string;
  input: ToolInput;
  risk?: RiskLevel;
};

export type Plan = {
  title: string;
  intent: string;
  summary: string;
  steps: PlannedStep[];
  planner: string;
  note?: string;
};

/* ---------- small runtime guards used by tools and the plan validator ---------- */

export function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
