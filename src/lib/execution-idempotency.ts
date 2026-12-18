import crypto from "node:crypto";
import type { ToolInput } from "@/lib/types";

export type ExecutionIdentity = {
  key: string;
  fingerprint: string;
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
    const parts = Object.keys(record).sort().map((key) => {
      const encoded = canonicalJson(record[key]);
      return encoded === null ? null : `${JSON.stringify(key)}:${encoded}`;
    });
    return parts.some((part) => part === null) ? null : `{${parts.join(",")}}`;
  }
  return null;
}

/**
 * Stable identity for one persisted task step. The key intentionally survives
 * retries; the fingerprint prevents a changed action from reusing its result.
 */
export function createExecutionIdentity(
  taskId: number,
  stepId: number,
  tool: string,
  input: ToolInput,
): ExecutionIdentity | null {
  if (!Number.isSafeInteger(taskId) || taskId <= 0 ||
      !Number.isSafeInteger(stepId) || stepId <= 0 || !tool.trim()) return null;
  const canonical = canonicalJson({ tool, input });
  if (canonical === null) return null;
  return {
    key: `sanad:v1:${taskId}:${stepId}`,
    fingerprint: crypto.createHash("sha256").update(canonical, "utf8").digest("hex"),
  };
}
