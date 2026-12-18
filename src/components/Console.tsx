"use client";

import { useCallback, useState } from "react";
import TaskPanel from "@/components/TaskPanel";
import SanadPhoneLayer from "@/components/SanadPhoneLayer";
import VoiceInputButton from "@/components/VoiceInputButton";
import type { SecurityPolicy } from "@/lib/types";
import type { AuditJson, TaskDetailJson } from "@/lib/view";

type Props = {
  provider: {
    name?: string;
    label: string;
    model: string;
    configured: boolean;
    destinationHost?: string | null;
    destinationPath?: string | null;
    requestMethod?: string;
    authHeaderName?: string | null;
  };
  policy: SecurityPolicy;
  initialTask: TaskDetailJson | null;
  initialEvents: AuditJson[];
  examples: string[];
};

const SEVERITY_STYLES: Record<string, string> = {
  info: "text-slate-400",
  notice: "text-cyan-300",
  warning: "text-amber-300",
  critical: "text-rose-300",
};

export default function Console({
  provider,
  policy,
  initialTask,
  initialEvents,
  examples,
}: Props) {
  const [command, setCommand] = useState("");
  const [useLlm, setUseLlm] = useState(false);
  const [pendingExternalApproval, setPendingExternalApproval] = useState(false);
  const [pendingExternalCommand, setPendingExternalCommand] = useState<string | null>(null);
  const [task, setTask] = useState<TaskDetailJson | null>(initialTask);
  const [events, setEvents] = useState<AuditJson[]>(initialEvents);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshEvents = useCallback(async () => {
    try {
      const response = await fetch("/api/audit?limit=12", { cache: "no-store" });
      const data = (await response.json()) as { ok: boolean; events?: AuditJson[] };
      if (data.ok && data.events) setEvents(data.events);
    } catch {
      /* the audit feed is informational; ignore refresh errors */
    }
  }, []);

  async function submit(confirmedExternal = false) {
    if (command.trim().length < 3) {
      setError("اكتب طلباً واضحاً أولاً.");
      return;
    }
    if (useLlm && !confirmedExternal) {
      setPendingExternalCommand(command.trim());
      setPendingExternalApproval(true);
      return;
    }
    if (useLlm && confirmedExternal && pendingExternalCommand !== command.trim()) {
      setPendingExternalApproval(false);
      setPendingExternalCommand(null);
      setError("تغيّر نص الطلب بعد عرض الموافقة. راجع تفاصيل الإرسال من جديد.");
      return;
    }
    const approveCloudModelForThisTask = useLlm && confirmedExternal;
    setPendingExternalApproval(false);
    setPendingExternalCommand(null);
    setUseLlm(false); // consent is one-shot; never carry it into the next task
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/command", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ command, useLlm: approveCloudModelForThisTask, approvedProvider: provider.name, approvedModel: provider.model, approvedHost: provider.destinationHost, approvedPath: provider.destinationPath, approvedMethod: provider.requestMethod ?? "POST", approvedAuthHeaderName: provider.authHeaderName }),
      });
      const data = (await response.json()) as {
        ok: boolean;
        error?: string;
        task?: TaskDetailJson;
      };
      if (!data.ok || !data.task) {
        setError(data.error ?? "تعذّر إنشاء المهمة");
      } else {
        setTask(data.task);
        setCommand("");
      }
      await refreshEvents();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "خطأ في الاتصال");
    } finally {
      setBusy(false);
    }
  }

  async function handleTaskChange(next: TaskDetailJson) {
    setTask(next);
    await refreshEvents();
  }

  const badges = [
    { label: "الإنترنت", enabled: policy.internet.enabled },
    { label: "النموذج الخارجي", enabled: policy.cloud_model.enabled },
    { label: "قراءة الملفات", enabled: policy.local_read.enabled },
    { label: "كتابة الملفات", enabled: policy.file_write.enabled },
    { label: "سجل التدقيق", enabled: policy.audit_log.enabled },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="space-y-5">
        <section className="rounded-3xl border border-white/10 bg-gradient-to-bl from-emerald-500/10 via-white/[0.03] to-cyan-500/10 p-5 shadow-2xl shadow-black/30">
          <h1 className="text-xl font-black text-slate-50">مركز القيادة</h1>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            اكتب طلبك بالعربية. سيحوّله المخطِّط إلى خطوات قابلة للفحص، ثم ينفّذها محرك المهام
            خطوةً بخطوة عبر بوابة أمان مستقلة تطلب موافقتك قبل أي إجراء حساس.
          </p>

          <label htmlFor="command" className="mt-4 block text-[11px] font-semibold text-slate-400">
            الطلب
          </label>
          <textarea
            id="command"
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            rows={3}
            placeholder="مثال: حلّل ملف المبيعات وأنشئ تقريراً"
            className="mt-1.5 w-full resize-y rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none"
          />
          <VoiceInputButton onTranscript={setCommand} disabled={busy} />

          <div className="mt-3 flex flex-wrap gap-2">
            {examples.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setCommand(example)}
                className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-200"
              >
                {example}
              </button>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-300">
              <input
                type="checkbox"
                checked={useLlm}
                onChange={(event) => { setUseLlm(event.target.checked); setPendingExternalApproval(false); setPendingExternalCommand(null); }}
                disabled={!provider.configured || !policy.internet.enabled || !policy.cloud_model.enabled}
                className="mt-0.5 h-4 w-4 accent-emerald-500"
              />
              <span>
                استخدم النموذج اللغوي الخارجي للتخطيط
                <span className="block text-slate-500">
                  {!provider.configured
                    ? "لا يوجد مزوّد مهيأ — المخطِّط المحلي يعمل بالكامل دون إنترنت."
                    : !policy.internet.enabled
                      ? "الاتصال الخارجي محظور: فعّل الإنترنت أولاً من السياسة الأمنية."
                      : !policy.cloud_model.enabled
                        ? "النموذج الخارجي معطّل في السياسة الأمنية."
                        : `الوجهة: ${provider.destinationHost ?? "غير معروفة"} · المزوّد: ${provider.label} (${provider.model}). سيُرسل نص الطلب وتعليمات التخطيط وكتالوج الأدوات وأسماء ملفات مساحة العمل، دون محتويات الملفات. بعد المتابعة ستراجع تفاصيل الإرسال وتؤكد موافقتك في خطوة منفصلة.`}
                </span>
              </span>
            </label>
            <button
              type="button"
              onClick={() => submit()}
              disabled={busy}
              className="rounded-xl bg-gradient-to-l from-emerald-400 to-cyan-400 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60"
            >
              {busy ? "جارٍ التخطيط والتنفيذ…" : useLlm ? "مراجعة الاتصال الخارجي" : "أرسل الطلب"}
            </button>
          </div>

          {pendingExternalApproval && (
            <div className="mt-4 rounded-2xl border border-amber-300/30 bg-amber-400/5 p-4">
              <h3 className="text-sm font-bold text-amber-100">تأكيد اتصال خارجي لمرة واحدة</h3>
              <p className="mt-2 rounded-lg bg-black/30 p-2 text-xs text-slate-200">{pendingExternalCommand}</p>
              <dl className="mt-2 space-y-1 text-xs text-slate-200">
                <div><dt className="inline text-slate-400">المزوّد: </dt><dd className="inline">{provider.label}</dd></div>
                <div><dt className="inline text-slate-400">النموذج: </dt><dd className="inline">{provider.model}</dd></div>
                <div><dt className="inline text-slate-400">المضيف: </dt><dd className="inline" dir="ltr">{provider.destinationHost ?? "غير معروفة"}</dd></div>
                <div><dt className="inline text-slate-400">نقطة النهاية: </dt><dd className="inline" dir="ltr">{provider.requestMethod ?? "POST"} {provider.destinationPath ?? "غير معروفة"}</dd></div>
                <div><dt className="inline text-slate-400">المصادقة: </dt><dd className="inline">سيُرسل مفتاح API في ترويسة <span dir="ltr">{provider.authHeaderName ?? "غير معروفة"}</span>؛ لن تُعرض قيمة المفتاح أو تُدرج في سجل التدقيق.</dd></div>
                <div><dt className="inline text-slate-400">البيانات: </dt><dd className="inline">نص طلبك، تعليمات التخطيط، كتالوج الأدوات، وأسماء ملفات مساحة العمل. لا تُرسل محتويات الملفات.</dd></div>
              </dl>
              <p className="mt-2 text-[11px] text-amber-100/80">ستُستخدم الموافقة لهذه المهمة والوجهة المحددتين فقط، وستنتهي صلاحيتها سريعاً ولا يمكن إعادة استخدامها.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => submit(true)} disabled={busy} className="rounded-xl bg-amber-300 px-4 py-2 text-xs font-bold text-slate-950 disabled:opacity-60">أوافق على الإرسال لهذه المهمة</button>
                <button type="button" onClick={() => { setPendingExternalApproval(false); setPendingExternalCommand(null); }} disabled={busy} className="rounded-xl border border-white/15 px-4 py-2 text-xs text-slate-200">إلغاء</button>
              </div>
            </div>
          )}

          {error && (
            <p className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          )}
        </section>

        {task ? (
          <TaskPanel task={task} onChange={handleTaskChange} />
        ) : (
          <section className="rounded-3xl border border-dashed border-white/10 bg-white/[0.02] p-8 text-center">
            <p className="text-sm text-slate-400">
              لا توجد مهمة بعد. أرسل أول طلب لإنشاء خطة قابلة للفحص.
            </p>
            <p className="mt-2 text-[11px] text-slate-500">
              كل خطوة تُنفَّذ منفردة، ويمكن إيقاف المهمة واستئنافها في أي وقت.
            </p>
          </section>
        )}

        <SanadPhoneLayer />
      </div>

      <aside className="space-y-5">
        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
          <h2 className="text-sm font-bold text-slate-100">حالة النظام</h2>
          <div className="mt-3 space-y-2 text-[11px]">
            <div className="flex items-center justify-between rounded-xl bg-black/30 px-3 py-2">
              <span className="text-slate-400">مزوّد النموذج</span>
              <span className={provider.configured ? "text-emerald-300" : "text-slate-300"}>
                {provider.configured ? `${provider.label} · ${provider.model}` : "محلي فقط"}
              </span>
            </div>
            {badges.map((badge) => (
              <div
                key={badge.label}
                className="flex items-center justify-between rounded-xl bg-black/30 px-3 py-2"
              >
                <span className="text-slate-400">{badge.label}</span>
                <span className={badge.enabled ? "text-emerald-300" : "text-slate-500"}>
                  {badge.enabled ? "مفعّل" : "معطّل"}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between rounded-xl bg-black/30 px-3 py-2">
              <span className="text-slate-400">الموافقة على القراءة المحلية</span>
              <span
                className={
                  policy.local_read.approval_required ? "text-amber-300" : "text-slate-500"
                }
              >
                {policy.local_read.approval_required ? "مطلوبة" : "غير مطلوبة"}
              </span>
            </div>
          </div>
          <a
            href="/security"
            className="mt-3 block rounded-xl border border-white/10 px-3 py-2 text-center text-[11px] text-slate-300 transition hover:border-emerald-400/40 hover:text-emerald-200"
          >
            إدارة السياسة والأدوات
          </a>
        </section>

        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-100">آخر أحداث التدقيق</h2>
            <button
              type="button"
              onClick={refreshEvents}
              className="text-[11px] text-slate-400 transition hover:text-emerald-200"
            >
              تحديث
            </button>
          </div>
          <ul className="mt-3 space-y-2 text-[11px]">
            {events.length === 0 && <li className="text-slate-500">لا أحداث مسجلة بعد.</li>}
            {events.map((event) => (
              <li key={event.id} className="rounded-xl bg-black/30 px-3 py-2">
                <p
                  className={`font-mono text-[10px] ${SEVERITY_STYLES[event.severity] ?? "text-slate-400"}`}
                  dir="ltr"
                >
                  {event.event}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  {new Date(event.ts).toLocaleString("ar", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}{" "}
                  · {event.actor}
                </p>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
