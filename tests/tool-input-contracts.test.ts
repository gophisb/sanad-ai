import { describe, expect, it } from "vitest";
import { TOOL_INPUT_CONTRACTS, validateToolInput } from "@/lib/tool-input-contracts";
import { TOOLS } from "@/lib/tools";
import { validatePlan } from "@/lib/llm";

describe("executable tool input contracts", () => {
  it("defines a contract for every registered tool and no orphan contracts", () => {
    expect(Object.keys(TOOLS).sort()).toEqual(Object.keys(TOOL_INPUT_CONTRACTS).sort());
  });

  it("accepts valid inputs and rejects unknown keys", () => {
    expect(validateToolInput("file.write", {
      path: "workspace/outputs/a.md",
      content: "hello",
    }).ok).toBe(true);
    expect(validateToolInput("file.write", {
      path: "workspace/outputs/a.md",
      content: "hello",
      unrestricted: true,
    }).ok).toBe(false);
  });

  it("rejects missing required fields, wrong types, and out-of-range numbers", () => {
    expect(validateToolInput("file.read", {}).ok).toBe(false);
    expect(validateToolInput("web.search", { query: "test", limit: "5" }).ok).toBe(false);
    expect(validateToolInput("web.search", { query: "test", limit: 11 }).ok).toBe(false);
    expect(validateToolInput("memory.save", { content: "x", tags: ["ok", 3] }).ok).toBe(false);
  });

  it("allows only known memory kinds", () => {
    expect(validateToolInput("memory.save", { content: "fact", kind: "preference" }).ok).toBe(true);
    expect(validateToolInput("memory.save", { content: "fact", kind: "root" }).ok).toBe(false);
  });

  it("rejects invalid model plans instead of silently dropping bad steps", () => {
    expect(validatePlan({
      steps: [{ tool: "file.read", input: { path: "workspace/a.txt", extra: true } }],
    }, "test", "fallback")).toBeNull();
    expect(validatePlan({
      steps: [{ tool: "not.registered", input: {} }],
    }, "test", "fallback")).toBeNull();
    expect(validatePlan({
      steps: [{ tool: "file.read", input: { path: "workspace/a.txt" } }],
    }, "test", "fallback")?.steps).toHaveLength(1);
  });
  it("requires an explicit retry-safety policy for every registered tool", () => {
    for (const tool of Object.values(TOOLS)) {
      expect(["safe_retry", "reconcile_first", "manual_only"]).toContain(tool.retrySafety);
      if (tool.retrySafety === "reconcile_first") {
        expect(typeof tool.reconcile).toBe("function");
      }
    }
    expect(TOOLS["file.write"]?.retrySafety).toBe("reconcile_first");
    expect(TOOLS["memory.save"]?.retrySafety).toBe("reconcile_first");
    expect(TOOLS["report.create"]?.retrySafety).toBe("reconcile_first");
  });

});
