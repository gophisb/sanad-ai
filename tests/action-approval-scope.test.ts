import { describe, expect, it } from "vitest";
import {
  ACTION_APPROVAL_TTL_MS,
  createActionApprovalScope,
  matchesActionApprovalScope,
} from "@/lib/action-approval-scope";

const action = {
  taskId: 12,
  stepId: 34,
  tool: "file.write",
  input: { path: "workspace/outputs/report.md", content: "approved" },
  policyVersion: 7,
};
const approvedAt = new Date("2026-12-18T12:00:00.000Z");

describe("action approval scope", () => {
  it("binds an approval to the exact action and policy version", () => {
    const scope = createActionApprovalScope(action, approvedAt);
    expect(scope).not.toBeNull();
    expect(scope?.expiresAt).toBe(new Date(approvedAt.getTime() + ACTION_APPROVAL_TTL_MS).toISOString());
    expect(matchesActionApprovalScope(scope, action, approvedAt)).toBe(true);
  });

  it.each([
    ["tool", { ...action, tool: "file.read" }],
    ["task", { ...action, taskId: 13 }],
    ["step", { ...action, stepId: 35 }],
    ["input", { ...action, input: { ...action.input, content: "changed" } }],
    ["policy version", { ...action, policyVersion: 8 }],
  ])("rejects a changed %s", (_label, changed) => {
    const scope = createActionApprovalScope(action, approvedAt);
    expect(matchesActionApprovalScope(scope, changed, approvedAt)).toBe(false);
  });

  it("rejects missing, malformed, and expired snapshots", () => {
    const scope = createActionApprovalScope(action, approvedAt);
    expect(matchesActionApprovalScope(null, action, approvedAt)).toBe(false);
    expect(matchesActionApprovalScope({}, action, approvedAt)).toBe(false);
    expect(matchesActionApprovalScope(scope, action, new Date(approvedAt.getTime() + ACTION_APPROVAL_TTL_MS))).toBe(false);
  });

  it("is independent of object key insertion order", () => {
    const scope = createActionApprovalScope(action, approvedAt);
    const reordered = {
      ...action,
      input: { content: "approved", path: "workspace/outputs/report.md" },
    };
    expect(matchesActionApprovalScope(scope, reordered, approvedAt)).toBe(true);
  });

  it("rejects a changed persisted approval timestamp", () => {
    const scope = createActionApprovalScope(action, approvedAt);
    expect(matchesActionApprovalScope(
      scope,
      action,
      approvedAt,
      new Date(approvedAt.getTime() + 1),
    )).toBe(false);
    expect(matchesActionApprovalScope(scope, action, approvedAt, null)).toBe(false);
  });

  it("binds the external provider and host shown in the approval preview", () => {
    const externalAction = {
      ...action,
      tool: "web.search",
      input: { query: "test", limit: 5 },
      externalDestination: { provider: "search-provider", host: "search.example" },
    };
    const scope = createActionApprovalScope(externalAction, approvedAt);
    expect(matchesActionApprovalScope(scope, externalAction, approvedAt)).toBe(true);
    expect(matchesActionApprovalScope(scope, {
      ...externalAction,
      externalDestination: { provider: "search-provider", host: "changed.example" },
    }, approvedAt)).toBe(false);
  });
});
