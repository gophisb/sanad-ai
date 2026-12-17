import { describe, expect, it } from "vitest";
import {
  allowedTaskTransitions,
  assertTaskStateTransition,
  canTransitionTaskState,
  isTaskLifecycleState,
  TASK_STATES,
} from "@/lib/task-state-machine";

describe("SANAD task lifecycle state machine", () => {
  it("defines only the supported persisted task states", () => {
    expect(TASK_STATES).toEqual([
      "pending",
      "running",
      "awaiting_approval",
      "paused",
      "done",
      "failed",
      "blocked",
      "cancelled",
    ]);
    expect(isTaskLifecycleState("running")).toBe(true);
    expect(isTaskLifecycleState("executing")).toBe(false);
  });

  it("allows the ordinary owner-governed task lifecycle", () => {
    expect(canTransitionTaskState("pending", "running")).toBe(true);
    expect(canTransitionTaskState("running", "awaiting_approval")).toBe(true);
    expect(canTransitionTaskState("awaiting_approval", "running")).toBe(true);
    expect(canTransitionTaskState("running", "done")).toBe(true);
    expect(canTransitionTaskState("failed", "running")).toBe(true);
    expect(canTransitionTaskState("blocked", "running")).toBe(true);
    expect(canTransitionTaskState("paused", "running")).toBe(true);
  });

  it("prevents reopening terminal states and bypassing pause/approval", () => {
    expect(canTransitionTaskState("done", "running")).toBe(false);
    expect(canTransitionTaskState("cancelled", "running")).toBe(false);
    expect(canTransitionTaskState("paused", "done")).toBe(false);
    expect(canTransitionTaskState("awaiting_approval", "done")).toBe(false);
    expect(allowedTaskTransitions("done")).toEqual([]);
    expect(allowedTaskTransitions("cancelled")).toEqual([]);
  });

  it("is idempotent for same-state updates", () => {
    expect(canTransitionTaskState("running", "running")).toBe(true);
    expect(() => assertTaskStateTransition("running", "running")).not.toThrow();
  });

  it("fails closed on unknown or illegal transitions", () => {
    expect(() => assertTaskStateTransition("running", "done")).not.toThrow();
    expect(() => assertTaskStateTransition("done", "pending")).toThrow(
      "Illegal task lifecycle transition: done -> pending",
    );
    expect(() => assertTaskStateTransition("legacy_unknown", "running")).toThrow(
      "Unknown task lifecycle state: legacy_unknown -> running",
    );
  });
});
