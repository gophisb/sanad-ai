import { db, taskLockPool } from "@/db";
import {
  auditEvents,
  documents,
  taskSteps,
  tasks,
  type DocumentRow,
  type TaskRow,
  type TaskStepRow,
} from "@/db/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { logEvent, logEventStrict } from "@/lib/audit";
import { issueExternalConsent } from "@/lib/external-consent";
import { installedSearchConsentInfo, searchRequestDigest } from "@/lib/tools/web";
import { createSearchApprovalScope, matchesSearchApprovalScope } from "@/lib/external-approval-scope";
import { createActionApprovalScope, createActionDigest, matchesActionApprovalScope } from "@/lib/action-approval-scope";
import { validateToolInput } from "@/lib/tool-input-contracts";
import { createExecutionIdentity } from "@/lib/execution-idempotency";
import { auditGuardActive } from "@/lib/dbguard";
import { evaluateGate } from "@/lib/gate";
import { planTask } from "@/lib/planner";
import { getPolicy } from "@/lib/policy";
import { assertTaskStateTransition, type TaskLifecycleState } from "@/lib/task-state-machine";
import { getTool } from "@/lib/tools";
import {
  asNumber,
  asRecord,
  asString,
  type StepSummary,
  type ToolContext,
  type ToolResult,
  type ToolVerification,
} from "@/lib/types";

export type ExternalApprovalDestination = { provider: string; label: string; host: string };
export type TaskDetail = {
  task: TaskRow;
  steps: (TaskStepRow & {
    approvalDestination?: ExternalApprovalDestination | null;
    approvalPreviewDigest?: string | null;
  })[];
  documents: DocumentRow[];
};

const TERMINAL = new Set(["done", "cancelled"]);
/** Namespace for PostgreSQL advisory locks owned by the task engine. */
const TASK_LOCK_NAMESPACE = 7_420_001;
const MAX_STEPS_PER_RUN = 64;
const NOT_AWAITING = "هذه الخطوة ليست بانتظار الموافقة";

export const INTERRUPTED_MESSAGE =
  "انقطع التنفيذ أثناء هذه الخطوة (توقف الخادم أو خطأ غير متوقع). لم يُعَد تنفيذها تلقائياً منعاً لتكرار إجراء حساس — راجعها ثم استخدم «إعادة المحاولة».";

export async function listTasks(limit = 40): Promise<TaskRow[]> {
  return db.select().from(tasks).orderBy(desc(tasks.id)).limit(limit);
}

export async function getTaskDetail(id: number): Promise<TaskDetail | null> {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  if (!task) return null;
  const steps = await db
    .select()
    .from(taskSteps)
    .where(eq(taskSteps.taskId, id))
    .orderBy(asc(taskSteps.idx), asc(taskSteps.id));
  const docs = await db
    .select()
    .from(documents)
    .where(eq(documents.taskId, id))
    .orderBy(desc(documents.id));
  const hasAwaitingApproval = steps.some((step) => step.status === "awaiting_approval");
  const searchDestination = steps.some((step) => step.tool === "web.search" && step.status === "awaiting_approval")
    ? installedSearchConsentInfo()
    : null;
  const approvalPolicy = hasAwaitingApproval ? await getPolicy() : null;
  return {
    task,
    steps: steps.map((step) => {
      const awaiting = step.status === "awaiting_approval";
      const validated = awaiting ? validateToolInput(step.tool, step.input ?? {}) : null;
      const destinationReady = step.tool !== "web.search" || searchDestination !== null;
      const approvalPreviewDigest = awaiting && approvalPolicy && validated?.ok && destinationReady
        ? createActionDigest({
            taskId: task.id,
            stepId: step.id,
            tool: step.tool,
            input: validated.input,
            policyVersion: approvalPolicy.version,
            ...(step.tool === "web.search" && searchDestination
              ? { externalDestination: { provider: searchDestination.name, host: searchDestination.host } }
              : {}),
          })
        : null;
      return {
        ...step,
        ...(awaiting ? { approvalPreviewDigest } : {}),
        ...(step.tool === "web.search" && awaiting
          ? {
              approvalDestination: searchDestination
                ? {
                    provider: searchDestination.name,
                    label: searchDestination.label,
                    host: searchDestination.host,
                  }
                : null,
            }
          : {}),
      };
    }),
    documents: docs,
  };
}

async function setTaskStatus(
  taskId: number,
  status: TaskLifecycleState,
  extra: Partial<TaskRow> = {},
): Promise<void> {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ status: tasks.status })
      .from(tasks)
      .where(eq(tasks.id, taskId))
      .limit(1)
      .for("update");
    if (!current) return;

    assertTaskStateTransition(current.status, status);
    await tx
      .update(tasks)
      .set({ status, updatedAt: new Date(), ...extra })
      .where(eq(tasks.id, taskId));

    if (current.status !== status) {
      await tx.insert(auditEvents).values({
        actor: "task_state_machine",
        event: "TASK_STATE_TRANSITION",
        severity: "info",
        detail: { taskId, from: current.status, to: status },
      });
    }
  });
}

/** Create a durable task from a natural-language command. Planning never executes anything. */
export async function createTask(
  command: string,
  options: { useLlm?: boolean; externalConsentToken?: string } = {},
): Promise<TaskDetail> {
  const trimmed = command.trim();
  if (trimmed.length < 3) throw new Error("الطلب قصير جداً");

  const { plan, note } = await planTask(trimmed, options);

  const [task] = await db
    .insert(tasks)
    .values({
      command: trimmed,
      title: plan.title,
      intent: plan.intent,
      status: "pending",
      planner: plan.planner,
      plannerNote: note ?? plan.note ?? null,
      summary: plan.summary,
    })
    .returning();

  await db.insert(taskSteps).values(
    plan.steps.map((step, index) => {
      const spec = getTool(step.tool);
      return {
        taskId: task.id,
        idx: index,
        title: step.title,
        description: step.description,
        tool: step.tool,
        section: spec?.section ?? "none",
        risk: spec?.risk ?? step.risk ?? "safe",
        input: step.input ?? {},
        status: "pending",
        approvalStatus: "not_required",
      };
    }),
  );

  await logEvent("TASK_CREATED", {
    actor: "owner",
    detail: {
      taskId: task.id,
      intent: plan.intent,
      planner: plan.planner,
      steps: plan.steps.length,
      cloudModelRequested: Boolean(options.useLlm),
    },
  });

  return (await getTaskDetail(task.id)) as TaskDetail;
}

function previousSummaries(steps: TaskStepRow[]): StepSummary[] {
  return steps
    .filter((step) => step.status === "done" && step.result)
    .map((step) => {
      const result = asRecord(step.result);
      return {
        idx: step.idx,
        title: step.title,
        tool: step.tool,
        summary: asString(result.summary),
        data: asRecord(result.data),
      };
    });
}

/**
 * CB-2: one runner per task across all processes sharing the database.
 * A session-level advisory lock is held on a dedicated connection; if the
 * process dies, PostgreSQL releases the lock with the connection.
 */
async function acquireTaskLock(taskId: number): Promise<(() => Promise<void>) | null> {
  const client = await taskLockPool.connect();
  try {
    const result = await client.query<{ locked: boolean }>(
      "select pg_try_advisory_lock($1, $2) as locked",
      [TASK_LOCK_NAMESPACE, taskId],
    );
    if (!result.rows[0]?.locked) {
      client.release();
      return null;
    }
  } catch (error) {
    client.release();
    throw error;
  }
  return async () => {
    try {
      await client.query("select pg_advisory_unlock($1, $2)", [TASK_LOCK_NAMESPACE, taskId]);
      client.release();
    } catch {
      client.release(true);
    }
  };
}

/**
 * Advance a task. Steps run strictly in order, one at a time. Execution stops
 * at the first step that needs approval, is denied, fails, or was interrupted.
 */
export async function runTask(taskId: number): Promise<TaskDetail | null> {
  const release = await acquireTaskLock(taskId);
  if (!release) {
    await logEvent("TASK_RUN_SKIPPED_LOCKED", { detail: { taskId } });
    return getTaskDetail(taskId);
  }
  try {
    return await advanceLocked(taskId);
  } finally {
    await release();
  }
}

/** Settle the task status on a non-pending step without executing anything. */
async function settleOnStep(detail: TaskDetail, step: TaskStepRow): Promise<TaskDetail | null> {
  const taskId = detail.task.id;
  switch (step.status) {
    case "awaiting_approval":
      if (detail.task.status !== "awaiting_approval") await setTaskStatus(taskId, "awaiting_approval");
      break;
    case "running": {
      // We hold the task lock, so no other runner is active: this step was interrupted.
      const updated = await db
        .update(taskSteps)
        .set({ status: "failed", error: INTERRUPTED_MESSAGE, finishedAt: new Date() })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")))
        .returning({ id: taskSteps.id });
      if (updated.length > 0) {
        await logEvent("STEP_INTERRUPTED", {
          severity: "warning",
          detail: { taskId, stepId: step.id, tool: step.tool },
        });
      }
      await setTaskStatus(taskId, "failed");
      break;
    }
    case "failed":
      if (detail.task.status !== "failed") await setTaskStatus(taskId, "failed");
      break;
    case "blocked":
    case "rejected":
      if (detail.task.status !== "blocked") await setTaskStatus(taskId, "blocked");
      break;
    case "cancelled":
      await setTaskStatus(taskId, "cancelled", { finishedAt: detail.task.finishedAt ?? new Date() });
      break;
    default:
      await setTaskStatus(taskId, "failed");
      await logEvent("STEP_STATE_UNKNOWN", {
        severity: "warning",
        detail: { taskId, stepId: step.id, status: step.status },
      });
  }
  return getTaskDetail(taskId);
}

async function advanceLocked(taskId: number): Promise<TaskDetail | null> {
  for (let iteration = 0; iteration < MAX_STEPS_PER_RUN; iteration += 1) {
    const detail = await getTaskDetail(taskId);
    if (!detail) return null;
    const { task } = detail;
    if (TERMINAL.has(task.status) || task.status === "paused") return detail;

    const step = detail.steps.find((item) => item.status !== "done");
    if (!step) {
      await setTaskStatus(taskId, "done", { finishedAt: new Date() });
      await logEvent("TASK_COMPLETED", { detail: { taskId, steps: detail.steps.length } });
      return getTaskDetail(taskId);
    }
    if (step.status !== "pending") return settleOnStep(detail, step);

    const spec = getTool(step.tool);
    if (spec?.requiresVerification && !spec.verify) {
      await logEventStrict("TOOL_VERIFICATION_UNAVAILABLE", {
        actor: "security_gate",
        severity: "critical",
        detail: { taskId, stepId: step.id, tool: spec.name },
      });
      await db
        .update(taskSteps)
        .set({ status: "failed", error: "لا يوجد مدقق مستقل للأثر المطلوب.", finishedAt: new Date() })
        .where(eq(taskSteps.id, step.id));
      await setTaskStatus(taskId, "failed");
      return getTaskDetail(taskId);
    }
    if (!spec) {
      await db
        .update(taskSteps)
        .set({ status: "failed", error: `أداة غير معروفة: ${step.tool}`, finishedAt: new Date() })
        .where(eq(taskSteps.id, step.id));
      await setTaskStatus(taskId, "failed");
      await logEvent("TOOL_UNKNOWN", {
        severity: "warning",
        detail: { taskId, stepId: step.id, tool: step.tool },
      });
      return getTaskDetail(taskId);
    }

    // Resolve current policy and validate the persisted input before preparation.
    const policy = await getPolicy();
    const validatedInput = validateToolInput(step.tool, step.input ?? {});
    if (!validatedInput.ok) {
      const reason = `مدخلات الأداة غير صالحة: ${validatedInput.error}`;
      await db.update(taskSteps)
        .set({ status: "failed", error: reason, finishedAt: new Date() })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")));
      await setTaskStatus(taskId, "failed");
      await logEvent("TOOL_INPUT_REJECTED", {
        actor: "security_gate",
        severity: "critical",
        detail: { taskId, stepId: step.id, tool: step.tool, reason: validatedInput.error },
      });
      return getTaskDetail(taskId);
    }

    let input = validatedInput.input;
    if (spec.prepareInput) {
      const prepared = spec.prepareInput(input, {
        taskId,
        taskTitle: task.title,
        command: task.command,
        taskCreatedAt: task.createdAt,
        previous: previousSummaries(detail.steps),
        policy,
      });
      if (!prepared.ok) {
        await db.update(taskSteps)
          .set({ status: "failed", error: prepared.error, finishedAt: new Date() })
          .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")));
        await setTaskStatus(taskId, "failed");
        await logEvent("TOOL_INPUT_PREPARATION_FAILED", {
          actor: "security_gate",
          severity: "critical",
          detail: { taskId, stepId: step.id, tool: spec.name, error: prepared.error },
        });
        return getTaskDetail(taskId);
      }
      const preparedValidation = validateToolInput(step.tool, prepared.input);
      if (!preparedValidation.ok) {
        const reason = `العقد المُجهّز للأداة غير صالح: ${preparedValidation.error}`;
        await db.update(taskSteps)
          .set({ status: "failed", error: reason, finishedAt: new Date() })
          .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")));
        await setTaskStatus(taskId, "failed");
        await logEvent("TOOL_PREPARED_INPUT_REJECTED", {
          actor: "security_gate",
          severity: "critical",
          detail: { taskId, stepId: step.id, tool: spec.name, reason: preparedValidation.error },
        });
        return getTaskDetail(taskId);
      }
      input = preparedValidation.input;
      if (JSON.stringify(input) !== JSON.stringify(step.input ?? {})) {
        const persisted = await db.update(taskSteps)
          .set({ input })
          .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")))
          .returning({ id: taskSteps.id });
        if (persisted.length === 0) return getTaskDetail(taskId);
      }
    }

    // The gate is ALWAYS evaluated against the current policy — even for approved steps.
    const gate = evaluateGate(spec, input, policy);
    const approved = step.approvalStatus === "granted";

    if (gate.decision === "deny") {
      await db
        .update(taskSteps)
        .set({
          status: "blocked",
          gateRule: gate.rule,
          gateReason: gate.reason,
          error: gate.reason,
          finishedAt: new Date(),
        })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")));
      await setTaskStatus(taskId, "blocked");
      await logEvent("POLICY_DENIED", {
        actor: "security_gate",
        severity: "warning",
        detail: { taskId, stepId: step.id, tool: spec.name, rule: gate.rule, approvedBeforehand: approved },
      });
      return getTaskDetail(taskId);
    }

    if (gate.decision === "require_approval" && !approved) {
      await db
        .update(taskSteps)
        .set({
          status: "awaiting_approval",
          approvalStatus: "pending",
          gateRule: gate.rule,
          gateReason: gate.reason,
        })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")));
      await setTaskStatus(taskId, "awaiting_approval");
      await logEvent("STEP_AWAITING_APPROVAL", {
        actor: "security_gate",
        severity: "notice",
        detail: { taskId, stepId: step.id, tool: spec.name, rule: gate.rule, input },
      });
      return getTaskDetail(taskId);
    }

    const gateRule = gate.decision === "require_approval" ? `${gate.rule}+owner_approved` : gate.rule;
    const gateReason =
      gate.decision === "require_approval" ? `${gate.reason} · وافق المالك صراحة` : gate.reason;

    // Atomic claim: only one runner can move a step from pending to running.
    const claimed = await db
      .update(taskSteps)
      .set({
        status: "running",
        gateRule,
        gateReason,
        attempts: sql`${taskSteps.attempts} + 1`,
        startedAt: new Date(),
        finishedAt: null,
        error: null,
      })
      .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "pending")))
      .returning({ id: taskSteps.id });
    if (claimed.length === 0) return getTaskDetail(taskId);
    if (task.status !== "running") await setTaskStatus(taskId, "running");

    // Re-read the claimed row and policy immediately before execution. The data
    // approved by the owner must still be the exact data passed to the tool.
    const [executionStep] = await db.select().from(taskSteps)
      .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")))
      .limit(1);
    const executionPolicy = await getPolicy();
    if (!executionStep) {
      await setTaskStatus(taskId, "failed");
      return getTaskDetail(taskId);
    }
    const executionValidation = validateToolInput(spec.name, executionStep.input ?? {});
    if (!executionValidation.ok) {
      const reason = `مدخلات الأداة تغيرت أو أصبحت غير صالحة قبل التنفيذ: ${executionValidation.error}`;
      await db.update(taskSteps)
        .set({ status: "failed", error: reason, finishedAt: new Date() })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")));
      await setTaskStatus(taskId, "failed");
      await logEvent("TOOL_INPUT_REJECTED_BEFORE_EXECUTION", {
        actor: "security_gate",
        severity: "critical",
        detail: { taskId, stepId: step.id, tool: spec.name, reason: executionValidation.error },
      });
      return getTaskDetail(taskId);
    }
    const executionInput = executionValidation.input;
    const executionGate = evaluateGate(spec, executionInput, executionPolicy);
    if (executionGate.decision === "deny") {
      await db.update(taskSteps)
        .set({ status: "blocked", error: executionGate.reason, gateRule: executionGate.rule, finishedAt: new Date() })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")));
      await setTaskStatus(taskId, "blocked");
      await logEvent("POLICY_DENIED_BEFORE_EXECUTION", {
        actor: "security_gate",
        severity: "critical",
        detail: { taskId, stepId: step.id, tool: spec.name, rule: executionGate.rule },
      });
      return getTaskDetail(taskId);
    }

    let approvalDetail: Record<string, unknown> = {};
    const executionDestination = spec.name === "web.search" ? installedSearchConsentInfo() : null;
    const approvalRequiredNow = executionGate.decision === "require_approval";
    if (approvalRequiredNow && executionStep.approvalStatus !== "granted") {
      await db.update(taskSteps)
        .set({ status: "awaiting_approval", approvalStatus: "pending", error: null })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")));
      await setTaskStatus(taskId, "awaiting_approval");
      return getTaskDetail(taskId);
    }
    if (executionStep.approvalStatus === "granted" || approvalRequiredNow) {
      const approvalEvents = await db
        .select({ detail: auditEvents.detail })
        .from(auditEvents)
        .where(and(
          eq(auditEvents.event, "APPROVAL_GRANTED"),
          sql`(${auditEvents.detail} ->> 'taskId')::int = ${taskId}`,
          sql`(${auditEvents.detail} ->> 'stepId')::int = ${step.id}`,
        ))
        .orderBy(desc(auditEvents.id))
        .limit(1);
      approvalDetail = asRecord(approvalEvents[0]?.detail);
      const approvedAction = approvalDetail.actionApproval;
      const actionMatches = matchesActionApprovalScope(
        approvedAction,
        {
          taskId,
          stepId: step.id,
          tool: spec.name,
          input: executionInput,
          policyVersion: executionPolicy.version,
          ...(executionDestination
            ? { externalDestination: { provider: executionDestination.name, host: executionDestination.host } }
            : {}),
        },
        new Date(),
        executionStep.approvedAt,
      );
      if (!actionMatches) {
        const reason = "تغيّر الفعل أو مدخلاته أو السياسة منذ موافقة المالك، أو انتهت صلاحية الموافقة؛ يلزم اعتماد جديد.";
        await db.update(taskSteps)
          .set({ status: "failed", approvalStatus: "pending", approvedAt: null, error: reason, finishedAt: new Date() })
          .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")));
        await setTaskStatus(taskId, "failed");
        await logEvent("ACTION_APPROVAL_SCOPE_MISMATCH", {
          actor: "security_gate",
          severity: "critical",
          detail: { taskId, stepId: step.id, tool: spec.name, policyVersion: executionPolicy.version },
        });
        return getTaskDetail(taskId);
      }
    }

    let externalConsentToken: string | undefined;
    if (spec.name === "web.search") {
      if (executionStep.approvalStatus !== "granted" || !executionStep.approvedAt) {
        throw new Error("لا توجد موافقة مالك موثقة لهذه العملية الخارجية.");
      }
      const approvedExternal = asRecord(approvalDetail.externalApproval);
      const destination = executionDestination;
      const requestDigest = searchRequestDigest(
        asString(executionInput.query).trim(),
        Math.min(Math.max(asNumber(executionInput.limit, 5), 1), 10),
      );
      if (!destination || !requestDigest || !matchesSearchApprovalScope(
        approvedExternal,
        { provider: destination.name, host: destination.host },
        requestDigest,
        executionStep.approvedAt,
      )) {
        const reason = "تغيّرت وجهة البحث أو بياناته منذ الموافقة؛ يلزم طلب موافقة جديدة.";
        await db.update(taskSteps)
          .set({ status: "failed", error: reason, finishedAt: new Date() })
          .where(eq(taskSteps.id, step.id));
        await setTaskStatus(taskId, "failed");
        await logEvent("EXTERNAL_APPROVAL_SCOPE_MISMATCH", {
          actor: "security_gate",
          severity: "critical",
          detail: { taskId, stepId: step.id, tool: step.tool },
        });
        return getTaskDetail(taskId);
      }
      externalConsentToken = await issueExternalConsent({
        purpose: "web_search",
        provider: destination.name,
        host: destination.host,
        requestDigest,
        metadata: { taskId, stepId: step.id, approvedAt: executionStep.approvedAt.toISOString() },
      });
    }

    const identity = createExecutionIdentity(taskId, step.id, spec.name, executionInput);
    if (!identity) {
      const reason = "تعذّر إنشاء هوية تنفيذ ثابتة وآمنة لهذه الخطوة.";
      await db.update(taskSteps)
        .set({ status: "failed", error: reason, finishedAt: new Date() })
        .where(and(eq(taskSteps.id, step.id), eq(taskSteps.status, "running")));
      await setTaskStatus(taskId, "failed");
      await logEventStrict("EXECUTION_IDENTITY_REJECTED", {
        actor: "security_gate",
        severity: "critical",
        detail: { taskId, stepId: step.id, tool: spec.name },
      });
      return getTaskDetail(taskId);
    }

    const ctx: ToolContext = {
      taskId,
      taskTitle: task.title,
      command: task.command,
      taskCreatedAt: task.createdAt,
      previous: previousSummaries(detail.steps),
      policy: executionPolicy,
      executionKey: identity.key,
      executionFingerprint: identity.fingerprint,
      executionAttempt: executionStep.attempts,
      externalConsentToken,
    };

    // Record intent durably before invoking or reconciling any side effect.
    await logEventStrict("TOOL_EXECUTION_STARTED", {
      actor: "owner",
      severity: "notice",
      detail: {
        taskId,
        stepId: step.id,
        tool: spec.name,
        gateRule,
        risk: spec.risk,
        executionKey: identity.key,
        attempt: executionStep.attempts,
      },
    });

    const startedAt = Date.now();
    let result: ToolResult;
    try {
      if (executionStep.attempts > 1 && spec.retrySafety === "reconcile_first") {
        if (!spec.reconcile) {
          throw new Error("reconcile_first tool has no recovery implementation");
        }
        await logEventStrict("TOOL_RECOVERY_CHECK_STARTED", {
          actor: "recovery_engine",
          severity: "notice",
          detail: { taskId, stepId: step.id, tool: spec.name, executionKey: identity.key },
        });
        const recovered = await spec.reconcile(executionInput, ctx);
        await logEventStrict("TOOL_RECOVERY_CHECK_COMPLETED", {
          actor: "recovery_engine",
          severity: recovered?.ok === false ? "warning" : "info",
          detail: {
            taskId,
            stepId: step.id,
            tool: spec.name,
            executionKey: identity.key,
            recovered: recovered !== null,
            safeToContinue: recovered === null || recovered.ok,
          },
        });
        result = recovered ?? await spec.run(executionInput, ctx);
      } else if (executionStep.attempts > 1 && spec.retrySafety !== "safe_retry") {
        throw new Error(
          spec.retrySafety === "manual_only"
            ? "هذا الإجراء يتطلب تدخلاً ومراجعة يدوية قبل أي إعادة."
            : "لا توجد سياسة استعادة صريحة لهذه الأداة؛ أُوقفت الإعادة تلقائياً.",
        );
      } else {
        result = await spec.run(executionInput, ctx);
      }
    } catch (error) {
      result = {
        ok: false,
        summary: "حدث خطأ غير متوقع أثناء التنفيذ أو استعادة أثر سابق.",
        error: error instanceof Error ? error.message : "unexpected error",
      };
    }
    const durationMs = Date.now() - startedAt;

    if (result.ok && spec.requiresVerification) {
      let verification: ToolVerification;
      try {
        if (!spec.verify) throw new Error("post-action verifier is not registered");
        await logEventStrict("TOOL_VERIFICATION_STARTED", {
          actor: "verification_engine",
          severity: "notice",
          detail: { taskId, stepId: step.id, tool: spec.name },
        });
        verification = await spec.verify(executionInput, ctx, result);
        await logEventStrict("TOOL_VERIFICATION_COMPLETED", {
          actor: "verification_engine",
          severity: verification.ok ? "info" : "warning",
          detail: {
            taskId,
            stepId: step.id,
            tool: spec.name,
            ok: verification.ok,
            summary: verification.summary.slice(0, 180),
            evidence: verification.evidence ?? {},
          },
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message.slice(0, 180) : "verification failed";
        await logEvent("TOOL_VERIFICATION_FAILED", {
          actor: "verification_engine",
          severity: "critical",
          detail: { taskId, stepId: step.id, tool: spec.name, error: reason },
        });
        verification = { ok: false, summary: reason };
      }

      if (!verification.ok) {
        result = {
          ok: false,
          summary: "اكتمل التنفيذ الأولي، لكن فشل التحقق من الأثر المحفوظ؛ لم تُسجّل الخطوة ناجحة.",
          error: verification.summary,
        };
      }
    }

    if (!result.ok) {
      await db
        .update(taskSteps)
        .set({
          status: "failed",
          error: result.error ?? "فشل التنفيذ",
          result: { summary: result.summary },
          finishedAt: new Date(),
        })
        .where(eq(taskSteps.id, step.id));
      await setTaskStatus(taskId, "failed");
      await logEvent("TOOL_FAILED", {
        severity: "warning",
        detail: {
          taskId,
          stepId: step.id,
          tool: spec.name,
          error: (result.error ?? "").slice(0, 200),
          durationMs,
        },
      });
      return getTaskDetail(taskId);
    }

    await db
      .update(taskSteps)
      .set({
        status: "done",
        result: { summary: result.summary, data: result.data ?? {} },
        finishedAt: new Date(),
      })
      .where(eq(taskSteps.id, step.id));
    await logEvent("TOOL_EXECUTED", {
      detail: {
        taskId,
        stepId: step.id,
        tool: spec.name,
        durationMs,
        summary: result.summary.slice(0, 200),
      },
    });
  }
  return getTaskDetail(taskId);
}

/** Owner decision on a pending approval. The transition is atomic (applied once). */
export async function decideApproval(
  taskId: number,
  stepId: number,
  decision: "granted" | "denied",
  note?: string,
  expectedExternal?: { provider: string; host: string },
  expectedActionDigest?: string,
): Promise<{ ok: boolean; error?: string; task?: TaskDetail | null }> {
  const detail = await getTaskDetail(taskId);
  if (!detail) return { ok: false, error: "المهمة غير موجودة" };
  const step = detail.steps.find((item) => item.id === stepId);
  if (!step) return { ok: false, error: "الخطوة غير موجودة" };
  if (step.status !== "awaiting_approval") return { ok: false, error: NOT_AWAITING };
  const cleanNote = note ? note.slice(0, 500) : null;
  const approvalTimestamp = new Date();
  await logEventStrict("APPROVAL_DECISION_REQUESTED", {
    actor: "owner",
    severity: "notice",
    detail: { taskId, stepId, tool: step.tool, decision, note: cleanNote },
  });
  const awaiting = and(
    eq(taskSteps.id, stepId),
    eq(taskSteps.taskId, taskId),
    eq(taskSteps.status, "awaiting_approval"),
  );

  if (decision === "denied") {
    const updated = await db
      .update(taskSteps)
      .set({
        approvalStatus: "denied",
        status: "rejected",
        approvalNote: cleanNote,
        error: "رفض المالك التنفيذ",
        finishedAt: new Date(),
      })
      .where(awaiting)
      .returning({ id: taskSteps.id });
    if (updated.length === 0) return { ok: false, error: NOT_AWAITING };
    await setTaskStatus(taskId, "blocked");
    await logEvent("APPROVAL_DENIED", {
      actor: "owner",
      severity: "notice",
      detail: { taskId, stepId, tool: step.tool, note: cleanNote },
    });
    return { ok: true, task: await getTaskDetail(taskId) };
  }

  if (!(await auditGuardActive())) {
    throw new Error("Append-only audit guard is not active; sensitive operation blocked");
  }
  const currentPolicy = await getPolicy();
  const grantResult = await db.transaction(async (tx) => {
    const [lockedStep] = await tx
      .select()
      .from(taskSteps)
      .where(awaiting)
      .limit(1)
      .for("update");
    if (!lockedStep) return { ok: false as const, error: NOT_AWAITING };

    const validated = validateToolInput(lockedStep.tool, lockedStep.input ?? {});
    if (!validated.ok) {
      return { ok: false as const, error: `لا يمكن اعتماد مدخلات غير صالحة: ${validated.error}` };
    }

    const destination = lockedStep.tool === "web.search" ? installedSearchConsentInfo() : null;
    if (lockedStep.tool === "web.search" &&
        (!destination ||
          expectedExternal?.provider !== destination.name ||
          expectedExternal?.host !== destination.host)) {
      return { ok: false as const, error: "تغيّرت وجهة البحث؛ حدّث المهمة وراجع المزوّد والمضيف قبل الموافقة." };
    }
    const externalDestination = destination
      ? { provider: destination.name, host: destination.host }
      : undefined;

    const actionApproval = createActionApprovalScope({
      taskId,
      stepId,
      tool: lockedStep.tool,
      input: validated.input,
      policyVersion: currentPolicy.version,
      ...(externalDestination ? { externalDestination } : {}),
    }, approvalTimestamp);
    if (!actionApproval) {
      return { ok: false as const, error: "تعذّر إنشاء بصمة موافقة آمنة لهذا الفعل." };
    }
    if (!expectedActionDigest || expectedActionDigest !== actionApproval.actionDigest) {
      return { ok: false as const, error: "تغيّرت تفاصيل الفعل أو وجهته منذ عرضها؛ حدّث المهمة وراجع التفاصيل الجديدة قبل الموافقة." };
    }

    let externalApproval: { provider: string; host: string; requestDigest: string; approvedAt: string } | undefined;
    if (lockedStep.tool === "web.search") {
      const input = validated.input;
      const requestDigest = searchRequestDigest(
        asString(input.query).trim(),
        Math.min(Math.max(asNumber(input.limit, 5), 1), 10),
      );
      if (!destination || !requestDigest) {
        return { ok: false as const, error: "تعذّر التحقق من وجهة البحث أو بيانات الطلب." };
      }
      externalApproval = createSearchApprovalScope(
        { provider: destination.name, host: destination.host },
        requestDigest,
        approvalTimestamp,
      ) ?? undefined;
      if (!externalApproval) {
        return { ok: false as const, error: "تعذّر إنشاء نطاق موافقة البحث." };
      }
    }

    const updated = await tx
      .update(taskSteps)
      .set({
        approvalStatus: "granted",
        status: "pending",
        approvalNote: cleanNote,
        approvedAt: approvalTimestamp,
        error: null,
      })
      .where(awaiting)
      .returning({ id: taskSteps.id });
    if (updated.length === 0) return { ok: false as const, error: NOT_AWAITING };

    await tx.insert(auditEvents).values({
      actor: "owner",
      event: "APPROVAL_GRANTED",
      severity: "notice",
      detail: {
        taskId,
        stepId,
        tool: lockedStep.tool,
        note: cleanNote,
        actionApproval,
        ...(externalApproval ? { externalApproval } : {}),
      },
    });
    return { ok: true as const };
  });
  if (!grantResult.ok) return { ok: false, error: grantResult.error };

  const fresh = await getTaskDetail(taskId);
  if (!fresh || fresh.task.status === "paused" || TERMINAL.has(fresh.task.status)) {
    return { ok: true, task: fresh };
  }
  await setTaskStatus(taskId, "running");
  return { ok: true, task: await runTask(taskId) };
}

export type TaskAction = "run" | "pause" | "resume" | "cancel" | "retry";

export async function applyTaskAction(
  taskId: number,
  action: TaskAction,
): Promise<{ ok: boolean; error?: string; task?: TaskDetail | null }> {
  const detail = await getTaskDetail(taskId);
  if (!detail) return { ok: false, error: "المهمة غير موجودة" };
  const status = detail.task.status;

  if (action === "pause") {
    if (!["pending", "running", "awaiting_approval"].includes(status)) {
      return { ok: false, error: "لا يمكن الإيقاف المؤقت في هذه الحالة" };
    }
    await logEventStrict("TASK_PAUSE_REQUESTED", { actor: "owner", severity: "notice", detail: { taskId } });
    await setTaskStatus(taskId, "paused");
    await logEvent("TASK_PAUSED", { actor: "owner", severity: "notice", detail: { taskId } });
    return { ok: true, task: await getTaskDetail(taskId) };
  }

  if (action === "resume") {
    if (status !== "paused") return { ok: false, error: "المهمة ليست متوقفة مؤقتاً" };
    await logEventStrict("TASK_RESUME_REQUESTED", { actor: "owner", severity: "notice", detail: { taskId } });
    await setTaskStatus(taskId, "running");
    await logEvent("TASK_RESUMED", { actor: "owner", severity: "notice", detail: { taskId } });
    return { ok: true, task: await runTask(taskId) };
  }

  if (action === "cancel") {
    if (TERMINAL.has(status)) return { ok: false, error: "المهمة منتهية بالفعل" };
    // Completed history is preserved: only steps that never ran are cancelled.
    await logEventStrict("TASK_CANCEL_REQUESTED", { actor: "owner", severity: "notice", detail: { taskId } });
    await db
      .update(taskSteps)
      .set({ status: "cancelled", finishedAt: new Date() })
      .where(
        and(
          eq(taskSteps.taskId, taskId),
          inArray(taskSteps.status, ["pending", "awaiting_approval"]),
        ),
      );
    await setTaskStatus(taskId, "cancelled", { finishedAt: new Date() });
    await logEvent("TASK_CANCELLED", { actor: "owner", severity: "notice", detail: { taskId } });
    return { ok: true, task: await getTaskDetail(taskId) };
  }

  if (action === "retry") {
    if (TERMINAL.has(status)) return { ok: false, error: "لا يمكن إعادة محاولة مهمة منتهية" };
    const retryable = detail.steps.filter((step) =>
      ["failed", "blocked", "rejected"].includes(step.status),
    );
    if (retryable.length === 0) {
      return { ok: false, error: "لا توجد خطوات قابلة لإعادة المحاولة" };
    }
    // Approvals are single-use: a retried step goes back through the gate.
    await logEventStrict("TASK_RETRY_REQUESTED", { actor: "owner", severity: "notice", detail: { taskId, steps: retryable.map((step) => step.id) } });
    await db
      .update(taskSteps)
      .set({
        status: "pending",
        approvalStatus: "not_required",
        approvalNote: null,
        approvedAt: null,
        error: null,
        gateRule: null,
        gateReason: null,
        result: null,
        startedAt: null,
        finishedAt: null,
      })
      .where(inArray(taskSteps.id, retryable.map((step) => step.id)));
    await setTaskStatus(taskId, "running");
    await logEvent("TASK_RETRY", {
      actor: "owner",
      severity: "notice",
      detail: { taskId, steps: retryable.map((step) => step.id) },
    });
    return { ok: true, task: await runTask(taskId) };
  }

  // action === "run"
  if (TERMINAL.has(status)) return { ok: true, task: detail };
  if (status === "paused") return { ok: false, error: "المهمة متوقفة مؤقتاً؛ استخدم «استئناف»" };
  if (detail.steps.some((step) => ["failed", "blocked", "rejected"].includes(step.status))) {
    return {
      ok: false,
      error: "المهمة متوقفة عند خطوة فاشلة أو محجوبة أو مرفوضة؛ استخدم «إعادة المحاولة» بعد المراجعة",
      task: detail,
    };
  }
  return { ok: true, task: await runTask(taskId) };
}
