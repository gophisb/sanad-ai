import { describe, expect, it } from "vitest";
import { createExecutionIdentity } from "@/lib/execution-idempotency";

describe("task-step execution identity", () => {
  it("keeps one stable key across retries", () => {
    const first = createExecutionIdentity(12, 34, "file.write", { path: "workspace/a.md", content: "x" });
    const retry = createExecutionIdentity(12, 34, "file.write", { path: "workspace/a.md", content: "x" });
    expect(first).not.toBeNull();
    expect(retry?.key).toBe(first?.key);
    expect(retry?.fingerprint).toBe(first?.fingerprint);
  });

  it("canonicalizes object key order but detects changed action input", () => {
    const first = createExecutionIdentity(12, 34, "memory.save", { content: "fact", kind: "fact" });
    const reordered = createExecutionIdentity(12, 34, "memory.save", { kind: "fact", content: "fact" });
    const changed = createExecutionIdentity(12, 34, "memory.save", { kind: "fact", content: "other" });
    expect(reordered?.fingerprint).toBe(first?.fingerprint);
    expect(changed?.key).toBe(first?.key);
    expect(changed?.fingerprint).not.toBe(first?.fingerprint);
  });

  it("rejects invalid identities and non-JSON values", () => {
    expect(createExecutionIdentity(0, 1, "file.write", {})).toBeNull();
    expect(createExecutionIdentity(1, 1, "file.write", { value: undefined })).toBeNull();
  });
});
