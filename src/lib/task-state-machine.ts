/**
 * SANAD task lifecycle state machine.
 *
 * This is a lifecycle invariant only: it does not grant permissions, approve
 * tools, or replace evaluateGate(). The database-backed task engine remains
 * the sole execution authority.
 */

export const TASK_STATES = [
  "pending",
  "running",
  "awaiting_approval",
  "paused",
  "done",
  "failed",
  "blocked",
  "cancelled",
] as const;

export type TaskLifecycleState = (typeof TASK_STATES)[number];

const ALLOWED_TRANSITIONS: Record<TaskLifecycleState, readonly TaskLifecycleState[]> = {
  pending: ["running", "awaiting_approval", "blocked", "failed", "paused", "cancelled", "done"],
  running: ["awaiting_approval", "paused", "done", "failed", "blocked", "cancelled"],
  awaiting_approval: ["running", "paused", "failed", "blocked", "cancelled"],
  paused: ["running", "cancelled"],
  done: [],
  failed: ["running", "cancelled"],
  blocked: ["running", "cancelled"],
  cancelled: [],
};

export function isTaskLifecycleState(value: string): value is TaskLifecycleState {
  return (TASK_STATES as readonly string[]).includes(value);
}

/** Same-state writes are idempotent; terminal states cannot be reopened. */
export function canTransitionTaskState(
  from: TaskLifecycleState,
  to: TaskLifecycleState,
): boolean {
  return from === to || ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTaskStateTransition(from: string, to: string): asserts to is TaskLifecycleState {
  if (!isTaskLifecycleState(from) || !isTaskLifecycleState(to)) {
    throw new Error(`Unknown task lifecycle state: ${from} -> ${to}`);
  }
  if (!canTransitionTaskState(from, to)) {
    throw new Error(`Illegal task lifecycle transition: ${from} -> ${to}`);
  }
}

export function allowedTaskTransitions(from: TaskLifecycleState): readonly TaskLifecycleState[] {
  return ALLOWED_TRANSITIONS[from];
}
