"use client";

import { useState } from "react";
import MarkdownView from "@/components/MarkdownView";
import {
  STATUS_LABELS,
  STEP_STATUS_LABELS,
  type StepJson,
  type TaskDetailJson,
} from "@/lib/view";

const STATUS_STYLES: Record<string, string> = {
  pending: "bg-slate-500/15 text-slate-300 border-slate-400/30",
  running: "bg-cyan-500/15 text-cyan-200 border-cyan-400/40",
  awaiting_approval: "bg-amber-500/15 text-amber-200 border-amber-400/40",
  paused: "bg-indigo-500/15 text-indigo-200 border-indigo-400/40",
  done: "bg-emerald-500/15 text-emerald-200 border-emerald-400/40",
  failed: "bg-rose-500/15 text-rose-200 border-rose-400/40",
  blocked: "bg-rose-500/15 text-rose-200 border-rose-400/40",
  cancelled: "bg-slate-600/20 text-slate-400 border-slate-500/30",
  rejected: "bg-rose-500/15 text-rose-200 border-rose-400/40",
};

const RISK_LABELS: Record<string, string> = {
  safe: "غير حساس",
  sensitive: "حساس",
  external: "خارجي",
};

function Pill({ status }: { status: string }) {
  return (
    <span
      className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${STATUS_STYLES[status] ?? STATUS_STYLES.pending}`}
    >
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

function StepCard({
  step,
  busy,
  onApprove,
}: {
  step: StepJson;
  busy: string | null;
  onApprove: (stepId: number, decision: "granted" | "denied", actionDigest?: string | null) => void;
}) {
  const markdown = typeof step.result?.data?.markdown === "string" ? step.result.data.markdown : "";
  return (
    <li className="relative rounded-2xl border border-white/10 bg-slate-950/50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/5 text-xs font-bold text-slate-300">
            {step.idx + 1}
          </span>
          <div>
            <h4 className="text-sm font-semibold text-slate-100">{step.title}</h4>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{step.description}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <code className="rounded-md bg-white/5 px-2 py-0.5 text-emerald-200">{step.tool}</code>
              <span className="rounded-md bg-white/5 px-2 py-0.5">
                {RISK_LABELS[step.risk] ?? step.risk}
              </span>
              {step.attempts > 0 && (
                <span className="rounded-md bg-white/5 px-2 py-0.5">محاولات: {step.attempts}</span>
              )}
              {step.approvalStatus === "granted" && (
                <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
                  موافقة المالك ✓
                </span>
              )}
              {step.approvalStatus === "denied" && (
                <span className="rounded-md bg-rose-500/10 px-2 py-0.5 text-rose-200">
                  رفض المالك ✕
                </span>
              )}
            </div>
          </div>
        </div>
        <Pill status={step.status} />
      </div>

      {step.gateReason && step.status !== "done" && (
        <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] leading-relaxed text-slate-400">
          <span className="font-semibold text-slate-300">بوابة الأمان:</span> {step.gateReason}
          {step.gateRule ? ` · rule: ${step.gateRule}` : ""}
        </p>
      )}

      {step.status === "awaiting_approval" && step.tool !== "web.search" && (
        <details open className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/5 px-3 py-3">
          <summary className="cursor-pointer text-[11px] font-semibold text-amber-100">
            راجع الفعل الفعلي ومدخلاته قبل الموافقة
          </summary>
          <pre
            dir="auto"
            className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/30 px-3 py-2 text-[11px] leading-relaxed text-slate-100"
          >
            {JSON.stringify(step.input ?? {}, null, 2)}
          </pre>
          <p className="mt-2 text-[10px] text-amber-100/75">
            لن ينفّذ سند الفعل إذا تغيرت هذه المدخلات أو تغير إصدار السياسة أو انتهت صلاحية الموافقة.
          </p>
        </details>
      )}

      {step.status === "awaiting_approval" && step.tool === "web.search" && (
        <div className="mt-3 rounded-xl border border-amber-300/25 bg-amber-400/5 px-3 py-3">
          <p className="text-[11px] font-semibold text-amber-100">تفاصيل البحث قبل موافقتك</p>
          <div className="mt-2 rounded-lg bg-black/30 px-3 py-2 text-[11px] text-slate-200">
            <p>المزوّد: <span className="font-semibold text-amber-100">{step.approvalDestination?.label ?? "غير مهيأ"}</span></p>
            <p className="mt-1 break-all">المضيف: <code dir="ltr">{step.approvalDestination?.host ?? "غير متاح"}</code></p>
          </div>
          <p className="mt-2 text-[11px] text-slate-400">عبارة البحث التي سيرسلها سند إلى المزوّد أعلاه:</p>
          <p
            dir="auto"
            className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-black/30 px-3 py-2 text-xs leading-relaxed text-slate-100"
          >
            {typeof step.input?.query === "string" && step.input.query.trim().length > 0
              ? step.input.query.trim()
              : "لم تُحدَّد عبارة بحث صالحة."}
          </p>
          <p className="mt-2 text-[11px] text-slate-400">
            الحد الأقصى للنتائج: {typeof step.input?.limit === "number"
              ? Math.min(Math.max(step.input.limit, 1), 10)
              : 5}
          </p>
          <p className="mt-2 text-[10px] text-amber-100/75">
            لا توافق قبل التأكد من أن عبارة البحث والوجهة مناسبتان لما تريد إرساله.
          </p>
        </div>
      )}

      {step.status === "awaiting_approval" && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy !== null || !step.approvalPreviewDigest}
            onClick={() => onApprove(step.id, "granted", step.approvalPreviewDigest ?? null)}
            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy === `approve-${step.id}` ? "جارٍ التنفيذ…" : "أوافق على التنفيذ"}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => onApprove(step.id, "denied")}
            className="rounded-xl border border-rose-400/40 px-4 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/10 disabled:opacity-50"
          >
            أرفض
          </button>
        </div>
      )}

      {step.error && step.status !== "awaiting_approval" && (
        <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
          {step.error}
        </p>
      )}

      {step.result?.summary && (
        <p className="mt-3 text-xs leading-relaxed text-emerald-100/90">{step.result.summary}</p>
      )}

      {markdown.length > 0 && (
        <details className="mt-3 rounded-xl border border-white/10 bg-black/30 p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-300">
            عرض التفاصيل
          </summary>
          <MarkdownView content={markdown} className="mt-3 text-xs" />
        </details>
      )}
    </li>
  );
}

export default function TaskPanel({
  task,
  onChange,
}: {
  task: TaskDetailJson;
  onChange: (next: TaskDetailJson) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function post(body: Record<string, unknown>, label: string) {
    setBusy(label);
    setError(null);
    try {
      const response = await fetch(`/api/tasks/${task.task.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as {
        ok: boolean;
        error?: string;
        task?: TaskDetailJson | null;
      };
      if (data.task) onChange(data.task);
      if (!data.ok) setError(data.error ?? "فشل الإجراء");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "خطأ في الاتصال بالخادم");
    } finally {
      setBusy(null);
    }
  }

  const status = task.task.status;
  const pendingApproval = task.steps.find((step) => step.status === "awaiting_approval");

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 shadow-2xl shadow-black/30">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] text-slate-400">
            مهمة #{task.task.id} · نية: {task.task.intent} · المخطِّط: {task.task.planner}
          </p>
          <h3 className="mt-1 text-lg font-bold text-slate-50">{task.task.title}</h3>
        </div>
        <Pill status={status} />
      </div>

      <blockquote className="mt-3 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs leading-relaxed text-slate-300">
        <span className="text-slate-500">طلب المالك: </span>
        {task.task.command}
      </blockquote>

      {task.task.plannerNote && (
        <p className="mt-2 text-[11px] leading-relaxed text-cyan-200/80">{task.task.plannerNote}</p>
      )}

      <ol className="mt-4 space-y-3">
        {task.steps.map((step) => (
          <StepCard
            key={step.id}
            step={step}
            busy={busy}
            onApprove={(stepId, decision, actionDigest) =>
              post({
                action: "approve",
                stepId,
                decision,
                ...(decision === "granted" ? { expectedActionDigest: actionDigest ?? "" } : {}),
                ...(step.tool === "web.search" ? { expectedExternal: { provider: step.approvalDestination?.provider, host: step.approvalDestination?.host } } : {}),
              }, `approve-${stepId}`)
            }
          />
        ))}
      </ol>

      {error && (
        <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {status === "paused" && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => post({ action: "resume" }, "resume")}
            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            استئناف
          </button>
        )}
        {(status === "pending" || status === "running") && !pendingApproval && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => post({ action: "run" }, "run")}
            className="rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            متابعة التنفيذ
          </button>
        )}
        {["pending", "running", "awaiting_approval"].includes(status) && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => post({ action: "pause" }, "pause")}
            className="rounded-xl border border-indigo-400/40 px-4 py-2 text-xs font-bold text-indigo-200 hover:bg-indigo-500/10 disabled:opacity-50"
          >
            إيقاف مؤقت
          </button>
        )}
        {["failed", "blocked"].includes(status) && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => post({ action: "retry" }, "retry")}
            className="rounded-xl border border-amber-400/40 px-4 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
          >
            إعادة المحاولة
          </button>
        )}
        {!["done", "cancelled"].includes(status) && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => post({ action: "cancel" }, "cancel")}
            className="rounded-xl border border-slate-500/40 px-4 py-2 text-xs font-bold text-slate-300 hover:bg-white/5 disabled:opacity-50"
          >
            إلغاء المهمة
          </button>
        )}
        {busy && <span className="text-[11px] text-slate-400">جارٍ التنفيذ…</span>}
      </div>

      {task.documents.length > 0 && (
        <div className="mt-5 space-y-2">
          <h4 className="text-sm font-semibold text-emerald-200">التقارير المُنتجة</h4>
          {task.documents.map((doc) => (
            <details key={doc.id} className="rounded-2xl border border-emerald-400/20 bg-emerald-500/5 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-emerald-100">
                {doc.title}
              </summary>
              <MarkdownView content={doc.content} className="mt-3" />
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
