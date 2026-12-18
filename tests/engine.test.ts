import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { auditEvents, documents, memories, settings, taskSteps, tasks } from "@/db/schema";
import {
  applyTaskAction,
  createTask,
  decideApproval,
  getTaskDetail,
  runTask,
  type TaskDetail,
} from "@/lib/engine";
import { POLICY_KEY, getPolicy, updatePolicy } from "@/lib/policy";
import { createActionApprovalScope } from "@/lib/action-approval-scope";
import { getTool } from "@/lib/tools";

/*
 * Engine lifecycle tests (CB-1 / CB-2 / CB-4).
 * Written against the REQUIRED behaviour and executed first against the
 * pre-batch engine to prove which defects existed (red → green evidence).
 */

const MAIL = "اقرأ رسائل البريد ولخّصها في تقرير";
const SALES = "حلّل ملف المبيعات وأنشئ تقريراً";
const WEB = "ابحث في الإنترنت عن أحدث إصدارات Next.js";
const AUDIT = "أجرِ تدقيقاً هندسياً للمشروع";
const MAIL_WAITING = ["mail.read:awaiting_approval", "report.create:pending", "file.write:pending"];
const LOCAL_READ_OFF = {
  local_read: {
    enabled: false,
    approval_required: true,
    allowed_dirs: ["workspace", "docs"],
    max_bytes: 262_144,
  },
};

async function resetState(): Promise<void> {
  await db.delete(tasks);
  await db.delete(documents);
  await db.delete(memories);
  await db.delete(settings).where(eq(settings.key, POLICY_KEY));
}

function statuses(detail: TaskDetail | null | undefined): string[] {
  return (detail?.steps ?? []).map((step) => `${step.tool}:${step.status}`);
}

async function mustDetail(id: number): Promise<TaskDetail> {
  const detail = await getTaskDetail(id);
  if (!detail) throw new Error(`task ${id} not found`);
  return detail;
}

async function memoriesOf(taskId: number) {
  return db.select().from(memories).where(eq(memories.sourceTaskId, taskId));
}

async function approveStep(taskId: number, step: TaskDetail["steps"][number]) {
  if (!step.approvalPreviewDigest) throw new Error(`step ${step.id} has no current approval preview digest`);
  return decideApproval(taskId, step.id, "granted", undefined, undefined, step.approvalPreviewDigest);
}

beforeEach(resetState);

describe("engine — gate decisions inside the task lifecycle", () => {
  it("records accepted task-state transitions in the durable audit stream", async () => {
    const { task } = await createTask(MAIL);
    const waiting = await runTask(task.id);
    expect(waiting?.task.status).toBe("awaiting_approval");

    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.event, "TASK_STATE_TRANSITION"));
    const transition = events.find((event) => (event.detail as Record<string, unknown>).taskId === task.id);
    expect(transition?.detail).toMatchObject({
      taskId: task.id,
      from: "pending",
      to: "awaiting_approval",
    });
    expect(transition?.actor).toBe("task_state_machine");
  });

  it("persistent memory save waits for owner approval", async () => {
    const { task } = await createTask("احفظ معلومة: اختبار المسار المحمي");
    const waiting = await runTask(task.id);
    expect(waiting?.task.status).toBe("awaiting_approval");
    expect(statuses(waiting)).toEqual(["memory.save:awaiting_approval"]);
    expect(await memoriesOf(task.id)).toHaveLength(0);

    const approved = await approveStep(task.id, waiting!.steps[0]);
    expect(approved.task?.task.status).toBe("done");
    expect(statuses(approved.task)).toEqual(["memory.save:done"]);
    expect(await memoriesOf(task.id)).toHaveLength(1);

    const verificationEvents = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.event, "TOOL_VERIFICATION_COMPLETED"));
    const verified = verificationEvents.find(
      (event) => (event.detail as Record<string, unknown>).taskId === task.id,
    );
    expect(verified?.detail).toMatchObject({
      taskId: task.id,
      tool: "memory.save",
      ok: true,
    });
  });

  it("read-back verifies report and file persistence before task completion", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    const afterRead = await approveStep(task.id, first!.steps[0]);
    expect(afterRead.task?.steps[1].status).toBe("done");
    expect(afterRead.task?.steps[2].status).toBe("awaiting_approval");
    const reportStep = afterRead.task!.steps[1];
    const writeStep = afterRead.task!.steps[2];
    const reportData = reportStep.result?.data as Record<string, unknown> | undefined;
    expect(reportStep.input?.content).toBe(reportData?.markdown);
    expect(writeStep.input?.content).toBe(reportData?.markdown);
    expect(typeof writeStep.input?.content).toBe("string");

    const final = await approveStep(task.id, afterRead.task!.steps[2]);
    expect(final.task?.task.status).toBe("done");

    const events = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.event, "TOOL_VERIFICATION_COMPLETED"));
    const evidence = events
      .filter((event) => (event.detail as Record<string, unknown>).taskId === task.id)
      .map((event) => event.detail as Record<string, unknown>);
    expect(evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tool: "report.create", ok: true }),
        expect.objectContaining({ tool: "file.write", ok: true }),
      ]),
    );
  });

  it("require_approval: execution stops at the sensitive step", async () => {
    const { task } = await createTask(MAIL);
    const detail = await runTask(task.id);
    expect(detail?.task.status).toBe("awaiting_approval");
    expect(statuses(detail)).toEqual(MAIL_WAITING);
  });

  it("deny (policy): disabled internet blocks web.search", async () => {
    const { task } = await createTask(WEB);
    const detail = await runTask(task.id);
    expect(detail?.task.status).toBe("blocked");
    expect(detail?.steps[0]).toMatchObject({ tool: "web.search", status: "blocked" });
  });

  it("deny (owner): a rejected step blocks the task and nothing after it runs", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    const denied = await decideApproval(task.id, first!.steps[0].id, "denied");
    expect(denied.ok).toBe(true);
    expect(denied.task?.task.status).toBe("blocked");
    expect(statuses(denied.task)).toEqual([
      "mail.read:rejected",
      "report.create:pending",
      "file.write:pending",
    ]);
  });
});

describe("engine — side-effect idempotency and recovery", () => {
  it("reconciles a report inserted before an interrupted completion instead of inserting twice", async () => {
    const { task } = await createTask(MAIL);
    const waiting = await runTask(task.id);
    const report = getTool("report.create");
    if (!report) throw new Error("report.create is not registered");
    const originalRun = report.run;
    let interrupt = true;
    const spy = vi.spyOn(report, "run").mockImplementation(async (input, ctx) => {
      const result = await originalRun(input, ctx);
      if (interrupt) {
        interrupt = false;
        throw new Error("simulated interruption after durable insert");
      }
      return result;
    });

    let failed: Awaited<ReturnType<typeof approveStep>>;
    try {
      failed = await approveStep(task.id, waiting!.steps[0]);
    } finally {
      spy.mockRestore();
    }
    expect(failed.task?.steps[1].status).toBe("failed");
    expect(await db.select().from(documents).where(eq(documents.taskId, task.id))).toHaveLength(1);

    const retried = await applyTaskAction(task.id, "retry");
    expect(retried.task?.steps[1].status).toBe("done");
    expect(await db.select().from(documents).where(eq(documents.taskId, task.id))).toHaveLength(1);
  });

  it("reconciles a memory save after the record exists but the step result was lost", async () => {
    const { task } = await createTask("احفظ معلومة: أثر تنفيذ تجريبي");
    const waiting = await runTask(task.id);
    const memory = getTool("memory.save");
    if (!memory) throw new Error("memory.save is not registered");
    const originalRun = memory.run;
    let interrupt = true;
    const spy = vi.spyOn(memory, "run").mockImplementation(async (input, ctx) => {
      const result = await originalRun(input, ctx);
      if (interrupt) {
        interrupt = false;
        throw new Error("simulated interruption after memory insert");
      }
      return result;
    });

    let failed: Awaited<ReturnType<typeof approveStep>>;
    try {
      failed = await approveStep(task.id, waiting!.steps[0]);
    } finally {
      spy.mockRestore();
    }
    expect(failed.task?.steps[0].status).toBe("failed");
    expect(await memoriesOf(task.id)).toHaveLength(1);

    const retry = await applyTaskAction(task.id, "retry");
    expect(retry.task?.steps[0].status).toBe("awaiting_approval");
    const recovered = await approveStep(task.id, retry.task!.steps[0]);
    expect(recovered.task?.task.status).toBe("done");
    expect(recovered.task?.steps[0].status).toBe("done");
    expect(await memoriesOf(task.id)).toHaveLength(1);
  });

  it("reconciles a file write after the file changed but before step completion was recorded", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    const afterRead = await approveStep(task.id, first!.steps[0]);
    const writeStep = afterRead.task!.steps[2];
    const file = getTool("file.write");
    if (!file) throw new Error("file.write is not registered");
    const originalRun = file.run;
    let interrupt = true;
    const spy = vi.spyOn(file, "run").mockImplementation(async (input, ctx) => {
      const result = await originalRun(input, ctx);
      if (interrupt) {
        interrupt = false;
        throw new Error("simulated interruption after filesystem write");
      }
      return result;
    });

    let failed: Awaited<ReturnType<typeof approveStep>>;
    try {
      failed = await approveStep(task.id, writeStep);
    } finally {
      spy.mockRestore();
    }
    expect(failed.task?.steps[2].status).toBe("failed");

    const retry = await applyTaskAction(task.id, "retry");
    expect(retry.task?.steps[2].status).toBe("awaiting_approval");
    const recovered = await approveStep(task.id, retry.task!.steps[2]);
    expect(recovered.task?.task.status).toBe("done");
    expect(recovered.task?.steps[2].status).toBe("done");
  });
});

describe("engine — strict step ordering (R-13)", () => {
  it("'run' while awaiting approval never skips ahead", async () => {
    const { task } = await createTask(MAIL);
    await runTask(task.id);
    await applyTaskAction(task.id, "run");
    expect(statuses(await mustDetail(task.id))).toEqual(MAIL_WAITING);
  });

  it("'run' on a policy-blocked task never executes later steps", async () => {
    const { task } = await createTask(WEB);
    await runTask(task.id);
    await applyTaskAction(task.id, "run");
    expect(statuses(await mustDetail(task.id))).toEqual([
      "web.search:blocked",
      "report.create:pending",
      "file.write:pending",
    ]);
  });

  it("'run' after an owner rejection never executes later steps", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    await decideApproval(task.id, first!.steps[0].id, "denied");
    await applyTaskAction(task.id, "run");
    expect(statuses(await mustDetail(task.id))).toEqual([
      "mail.read:rejected",
      "report.create:pending",
      "file.write:pending",
    ]);
  });
});

describe("engine — approvals", () => {
  it("an approval is re-checked against the current policy before execution", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    await db
      .update(taskSteps)
      .set({ status: "pending", approvalStatus: "granted" })
      .where(eq(taskSteps.id, first!.steps[0].id));
    await updatePolicy(LOCAL_READ_OFF);
    const detail = await runTask(task.id);
    expect(detail?.steps[0].status).toBe("blocked");
    expect(detail?.task.status).toBe("blocked");
  });

  it("an approval is single-use: a retried step asks again", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    await approveStep(task.id, first!.steps[0]);
    const middle = await mustDetail(task.id);
    const writeStep = middle.steps[2];
    expect(writeStep.status).toBe("awaiting_approval");

    const displayedDigest = writeStep.approvalPreviewDigest;
    await db
      .update(taskSteps)
      .set({ input: { path: "../../escape.md" } })
      .where(eq(taskSteps.id, writeStep.id));
    const staleApproval = await decideApproval(
      task.id, writeStep.id, "granted", undefined, undefined, displayedDigest ?? undefined,
    );
    expect(staleApproval.ok).toBe(false);
    expect((await mustDetail(task.id)).steps[2].status).toBe("awaiting_approval");

    const refreshed = await mustDetail(task.id);
    const granted = await approveStep(task.id, refreshed.steps[2]);
    expect(granted.task?.steps[2].status).toBe("failed");

    const retried = await applyTaskAction(task.id, "retry");
    expect(retried.task?.steps[2].status).toBe("awaiting_approval");
    expect(retried.task?.steps[2].approvalStatus).toBe("pending");
  });

  it("concurrent approvals of the same step are applied once", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    const stepId = first!.steps[0].id;
    const digest = first!.steps[0].approvalPreviewDigest;
    const results = await Promise.all([
      decideApproval(task.id, stepId, "granted", undefined, undefined, digest ?? undefined),
      decideApproval(task.id, stepId, "granted", undefined, undefined, digest ?? undefined),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const grants = await db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.event, "APPROVAL_GRANTED"),
          sql`(${auditEvents.detail} ->> 'stepId')::int = ${stepId}`,
        ),
      );
    expect(grants).toHaveLength(1);
  });

  it("stores an action digest, policy version, and expiry with the owner's approval", async () => {
    const { task } = await createTask("احفظ معلومة: موافقة مرتبطة بالفعل");
    const waiting = await runTask(task.id);
    const stepId = waiting!.steps[0].id;
    const approved = await approveStep(task.id, waiting!.steps[0]);
    expect(approved.ok).toBe(true);

    const [grant] = await db.select().from(auditEvents).where(
      and(
        eq(auditEvents.event, "APPROVAL_GRANTED"),
        sql`(${auditEvents.detail} ->> 'stepId')::int = ${stepId}`,
      ),
    );
    const detail = grant.detail as Record<string, unknown>;
    const scope = detail.actionApproval as Record<string, unknown>;
    expect(scope).toMatchObject({
      policyVersion: (await getPolicy()).version,
    });
    expect(typeof scope.digest).toBe("string");
    expect(scope.actionDigest).toBe(waiting!.steps[0].approvalPreviewDigest);
    expect(typeof scope.approvedAt).toBe("string");
    expect(typeof scope.expiresAt).toBe("string");
    expect(scope).not.toHaveProperty("input");
  });

  it("rejects execution when an approved action input changes before execution", async () => {
    const { task } = await createTask("احفظ معلومة: يجب ربط الموافقة بالمدخلات");
    const waiting = await runTask(task.id);
    const step = waiting!.steps[0];
    const policy = await getPolicy();
    const approvedAt = new Date();
    const actionApproval = createActionApprovalScope({
      taskId: task.id,
      stepId: step.id,
      tool: step.tool,
      input: step.input ?? {},
      policyVersion: policy.version,
    }, approvedAt);
    expect(actionApproval).not.toBeNull();

    await db.transaction(async (tx) => {
      await tx.update(taskSteps).set({
        status: "pending",
        approvalStatus: "granted",
        approvedAt,
      }).where(eq(taskSteps.id, step.id));
      await tx.insert(auditEvents).values({
        actor: "owner",
        event: "APPROVAL_GRANTED",
        severity: "notice",
        detail: { taskId: task.id, stepId: step.id, tool: step.tool, actionApproval },
      });
    });
    await db.update(taskSteps).set({
      input: { ...(step.input ?? {}), content: "محتوى مختلف بعد الموافقة" },
    }).where(eq(taskSteps.id, step.id));

    const result = await runTask(task.id);
    expect(result?.steps[0].status).toBe("failed");
    expect(result?.task.status).toBe("failed");
    expect(await memoriesOf(task.id)).toHaveLength(0);
    const mismatch = await db.select().from(auditEvents).where(eq(auditEvents.event, "ACTION_APPROVAL_SCOPE_MISMATCH"));
    expect(mismatch.some((event) => (event.detail as Record<string, unknown>).stepId === step.id)).toBe(true);
  });
});

describe("engine — concurrency (CB-2)", () => {
  it("parallel approval attempts execute a memory write exactly once", async () => {
    const { task } = await createTask("احفظ معلومة: اختبار التزامن");
    const waiting = await runTask(task.id);
    const stepId = waiting!.steps[0].id;
    const digest = waiting!.steps[0].approvalPreviewDigest;
    const approvals = await Promise.all([
      decideApproval(task.id, stepId, "granted", undefined, undefined, digest ?? undefined),
      decideApproval(task.id, stepId, "granted", undefined, undefined, digest ?? undefined),
    ]);
    expect(approvals.filter((result) => result.ok)).toHaveLength(1);
    expect(await memoriesOf(task.id)).toHaveLength(1);
    const detail = await mustDetail(task.id);
    expect(detail.task.status).toBe("done");
    expect(detail.steps[0].attempts).toBe(1);
  });
});

describe("engine — durability & recovery (G5)", () => {
  it("an interrupted step is never silently re-executed", async () => {
    const { task } = await createTask("احفظ معلومة: خطوة منقطعة");
    await runTask(task.id);
    await db.update(taskSteps).set({
      status: "running",
      approvalStatus: "granted",
      approvedAt: new Date(),
      attempts: 1,
    }).where(eq(taskSteps.taskId, task.id));
    await db.update(tasks).set({ status: "running" }).where(eq(tasks.id, task.id));

    const detail = await runTask(task.id);
    expect(detail?.steps[0].status).toBe("failed");
    expect(detail?.task.status).toBe("failed");
    expect(await memoriesOf(task.id)).toHaveLength(0);

    const retried = await applyTaskAction(task.id, "retry");
    expect(retried.task?.task.status).toBe("awaiting_approval");
    expect(await memoriesOf(task.id)).toHaveLength(0);
    const reapproved = await approveStep(task.id, retried.task!.steps[0]);
    expect(reapproved.task?.task.status).toBe("done");
    expect(await memoriesOf(task.id)).toHaveLength(1);
  });

  it("re-running a waiting task is idempotent and resumes from the same step", async () => {
    const { task } = await createTask(MAIL);
    await runTask(task.id);
    const again = await runTask(task.id);
    expect(statuses(again)).toEqual(MAIL_WAITING);

    const granted = await approveStep(task.id, again!.steps[0]);
    expect(statuses(granted.task)).toEqual([
      "mail.read:done",
      "report.create:done",
      "file.write:awaiting_approval",
    ]);
    const third = await runTask(task.id);
    expect(third?.steps.map((step) => step.attempts)).toEqual([1, 1, 0]);
    const docs = await db.select().from(documents).where(eq(documents.taskId, task.id));
    expect(docs).toHaveLength(1);
  });

  it("pause holds execution even after an approval; resume continues", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    await applyTaskAction(task.id, "pause");
    const granted = await approveStep(task.id, first!.steps[0]);
    expect(granted.ok).toBe(true);

    const held = await mustDetail(task.id);
    expect(held.task.status).toBe("paused");
    expect(held.steps[0].status).toBe("pending");

    const resumed = await applyTaskAction(task.id, "resume");
    expect(statuses(resumed.task)).toEqual([
      "mail.read:done",
      "report.create:done",
      "file.write:awaiting_approval",
    ]);
  });

  it("cancel preserves the history of completed steps", async () => {
    const { task } = await createTask(MAIL);
    const first = await runTask(task.id);
    await approveStep(task.id, first!.steps[0]);
    const cancelled = await applyTaskAction(task.id, "cancel");
    expect(cancelled.task?.task.status).toBe("cancelled");
    expect(statuses(cancelled.task)).toEqual([
      "mail.read:done",
      "report.create:done",
      "file.write:cancelled",
    ]);
  });
});

describe("engine — policy consistency (R-04)", () => {
  it("data analysis requires the local-read approval", async () => {
    const { task } = await createTask(SALES);
    const detail = await runTask(task.id);
    expect(statuses(detail)).toEqual([
      "workspace.list:done",
      "data.analyze:awaiting_approval",
      "report.create:pending",
      "file.write:pending",
    ]);
  });

  it("disabling local_read blocks every file access path", async () => {
    await updatePolicy(LOCAL_READ_OFF);
    for (const command of [SALES, MAIL, AUDIT]) {
      const { task } = await createTask(command);
      const detail = await runTask(task.id);
      expect(detail?.task.status, command).toBe("blocked");
      expect(detail?.steps.some((step) => step.status === "done"), command).toBe(false);
    }
  });
});
