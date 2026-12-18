import crypto from "node:crypto";
import type { ToolInput } from "@/lib/types";

export const ACTION_APPROVAL_TTL_MS = 15 * 60 * 1000;

export type ActionApprovalScope = {
  digest: string;
  actionDigest: string;
  policyVersion: number;
  approvedAt: string;
  expiresAt: string;
};

export type ApprovedAction = {
  taskId: number;
  stepId: number;
  tool: string;
  input: ToolInput;
  policyVersion: number;
  externalDestination?: { provider: string; host: string };
};

function canonicalJson(value: unknown): string | null {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? JSON.stringify(value) : null;
  }
  if (Array.isArray(value)) {
    const parts = value.map(canonicalJson);
    return parts.some((part) => part === null) ? null : `[${parts.join(",")}]`;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const encoded = canonicalJson(record[key]);
      if (encoded === null) return null;
      parts.push(`${JSON.stringify(key)}:${encoded}`);
    }
    return `{${parts.join(",")}}`;
  }
  return null;
}

export function createActionDigest(action: ApprovedAction): string | null {
  const canonical = canonicalJson({
    taskId: action.taskId,
    stepId: action.stepId,
    tool: action.tool,
    input: action.input,
    policyVersion: action.policyVersion,
    externalDestination: action.externalDestination ?? null,
  });
  if (canonical === null) return null;
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function digestFor(action: ApprovedAction, approvedAt: string, expiresAt: string): string | null {
  const canonical = canonicalJson({
    taskId: action.taskId,
    stepId: action.stepId,
    tool: action.tool,
    input: action.input,
    policyVersion: action.policyVersion,
    externalDestination: action.externalDestination ?? null,
    approvedAt,
    expiresAt,
  });
  if (canonical === null) return null;
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

/** Bind owner approval to the exact tool, input, task, step, policy version and expiry. */
export function createActionApprovalScope(
  action: ApprovedAction,
  approvedAt = new Date(),
): ActionApprovalScope | null {
  if (!Number.isSafeInteger(action.taskId) || action.taskId <= 0 ||
      !Number.isSafeInteger(action.stepId) || action.stepId <= 0 ||
      !Number.isSafeInteger(action.policyVersion) || action.policyVersion < 1 ||
      !action.tool.trim()) return null;

  const approvedAtIso = approvedAt.toISOString();
  const expiresAtIso = new Date(approvedAt.getTime() + ACTION_APPROVAL_TTL_MS).toISOString();
  const digest = digestFor(action, approvedAtIso, expiresAtIso);
  const actionDigest = createActionDigest(action);
  if (!digest || !actionDigest) return null;
  return {
    digest,
    actionDigest,
    policyVersion: action.policyVersion,
    approvedAt: approvedAtIso,
    expiresAt: expiresAtIso,
  };
}

export function matchesActionApprovalScope(
  scope: unknown,
  action: ApprovedAction,
  now = new Date(),
  expectedApprovedAt?: Date | null,
): boolean {
  if (typeof scope !== "object" || scope === null || Array.isArray(scope)) return false;
  const candidate = scope as Partial<ActionApprovalScope>;
  if (typeof candidate.digest !== "string" ||
      typeof candidate.actionDigest !== "string" ||
      !Number.isSafeInteger(candidate.policyVersion) ||
      typeof candidate.approvedAt !== "string" ||
      typeof candidate.expiresAt !== "string") return false;

  const approvedAt = new Date(candidate.approvedAt);
  const expiresAt = new Date(candidate.expiresAt);
  if (!Number.isFinite(approvedAt.getTime()) || !Number.isFinite(expiresAt.getTime())) return false;
  if (candidate.policyVersion !== action.policyVersion) return false;
  if (expectedApprovedAt !== undefined &&
      (!expectedApprovedAt || approvedAt.getTime() !== expectedApprovedAt.getTime())) return false;
  if (expiresAt.getTime() !== approvedAt.getTime() + ACTION_APPROVAL_TTL_MS) return false;
  if (now.getTime() >= expiresAt.getTime() || now.getTime() < approvedAt.getTime()) return false;

  const expected = digestFor(action, candidate.approvedAt, candidate.expiresAt);
  const expectedActionDigest = createActionDigest(action);
  return expected !== null &&
    expectedActionDigest !== null &&
    expected === candidate.digest &&
    expectedActionDigest === candidate.actionDigest;
}
