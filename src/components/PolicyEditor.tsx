"use client";

import { useState } from "react";
import type { SecurityPolicy } from "@/lib/types";

type SectionKey =
  | "local_read"
  | "file_write"
  | "project_inspect"
  | "data_analysis"
  | "report_write"
  | "memory_write"
  | "memory_read"
  | "internet"
  | "command_exec"
  | "cloud_model";

type DirKey = "local_read" | "file_write" | "project_inspect";

const SECTIONS: { key: SectionKey; label: string; hint: string; dirsLabel?: string }[] = [
  {
    key: "local_read",
    label: "القراءة المحلية",
    hint: "كل وصول لمحتوى الملفات (قراءة، تحليل، بريد محلي، تدقيق). تعطيله يوقف جميع أدوات القراءة.",
    dirsLabel: "المجلدات المسموحة للقراءة (نسبية إلى جذر المشروع)",
  },
  {
    key: "file_write",
    label: "كتابة الملفات",
    hint: "كتابة ملفات جديدة داخل مجلدات الإخراج فقط",
    dirsLabel: "المجلدات المسموحة للكتابة",
  },
  {
    key: "project_inspect",
    label: "فحص بنية المشروع",
    hint: "بيانات وصفية فقط (عدد الملفات والأسطر) لأداة التدقيق الهندسي — لا يعرض أي محتوى",
    dirsLabel: "المجلدات المسموحة للفحص الوصفي",
  },
  { key: "data_analysis", label: "تحليل البيانات", hint: "تحليل CSV/JSON — يتطلب أيضاً تصريح القراءة المحلية" },
  { key: "report_write", label: "إنشاء التقارير", hint: "بناء تقارير Markdown وحفظها في قاعدة البيانات" },
  { key: "memory_write", label: "الكتابة في الذاكرة", hint: "حفظ المعلومات؛ موافقة المالك مطلوبة دائماً ولا يمكن تعطيلها" },
  { key: "memory_read", label: "استرجاع الذاكرة", hint: "قراءة الذاكرة لها صلاحية مستقلة عن الكتابة؛ يمكن إيقافها أو فرض موافقة المالك" },
  { key: "internet", label: "الإنترنت", hint: "أي اتصال خارجي — معطّل افتراضياً" },
  { key: "command_exec", label: "تنفيذ أوامر النظام", hint: "غير مُنفَّذ في هذه النسخة؛ يبقى معطّلاً" },
  { key: "cloud_model", label: "النموذج اللغوي الخارجي", hint: "يتطلب تفعيل الإنترنت أيضاً، وموافقة مستقلة لكل مهمة مع عرض وجهة الإرسال." },
];

const DIR_KEYS: DirKey[] = ["local_read", "file_write", "project_inspect"];

type Flags = { enabled: boolean; approval_required: boolean };
type Draft = Record<SectionKey, Flags>;

function toDraft(policy: SecurityPolicy): Draft {
  const draft = {} as Draft;
  for (const section of SECTIONS) {
    const value = policy[section.key] as Flags | undefined;
    draft[section.key] = {
      enabled: Boolean(value?.enabled),
      approval_required: Boolean(value?.approval_required),
    };
  }
  return draft;
}

function toDirs(policy: SecurityPolicy): Record<DirKey, string> {
  return {
    local_read: policy.local_read.allowed_dirs.join(", "),
    file_write: policy.file_write.allowed_dirs.join(", "),
    project_inspect: policy.project_inspect.allowed_dirs.join(", "),
  };
}

function splitDirs(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function PolicyEditor({
  initial,
  provider,
}: {
  initial: SecurityPolicy;
  provider: { label: string; model: string; configured: boolean };
}) {
  const [policy, setPolicy] = useState<SecurityPolicy>(initial);
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [dirs, setDirs] = useState<Record<DirKey, string>>(() => toDirs(initial));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function toggle(key: SectionKey, field: keyof Flags) {
    setDraft((current) => ({ ...current, [key]: { ...current[key], [field]: !current[key][field] } }));
  }

  function reset(from: SecurityPolicy) {
    setDraft(toDraft(from));
    setDirs(toDirs(from));
  }

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    const payload: Record<string, unknown> = {
      fail_safe: policy.fail_safe,
      local_read: { ...draft.local_read, allowed_dirs: splitDirs(dirs.local_read), max_bytes: policy.local_read.max_bytes },
      file_write: { ...draft.file_write, allowed_dirs: splitDirs(dirs.file_write), max_bytes: policy.file_write.max_bytes },
      project_inspect: { ...draft.project_inspect, allowed_dirs: splitDirs(dirs.project_inspect) },
      data_analysis: draft.data_analysis,
      report_write: draft.report_write,
      memory_write: { ...draft.memory_write, approval_required: true },
      memory_read: draft.memory_read,
      internet: draft.internet,
      command_exec: draft.command_exec,
      cloud_model: { ...draft.cloud_model, provider: policy.cloud_model.provider },
    };
    try {
      const response = await fetch("/api/policy", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json()) as { ok: boolean; error?: string; policy?: SecurityPolicy };
      if (!data.ok || !data.policy) {
        setError(data.error ?? "تعذّر حفظ السياسة");
      } else {
        setPolicy(data.policy);
        reset(data.policy);
        setMessage(`تم حفظ السياسة (الإصدار ${data.policy.version}) وتسجيل التغيير في سجل التدقيق.`);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "خطأ في الاتصال");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-100">السياسة الأمنية</h2>
          <p className="mt-1 text-[11px] text-slate-400">
            الإصدار {policy.version} · آخر تحديث بواسطة {policy.updated_by} · سلطة المالك: حصرية
          </p>
        </div>
        <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-200">
          القرار بيد المالك فقط — النموذج لا يستطيع تغيير السياسة
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {SECTIONS.map((section) => {
          const value = draft[section.key];
          const dirKey = DIR_KEYS.find((key) => key === section.key);
          return (
            <div key={section.key} className="rounded-2xl border border-white/10 bg-black/30 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-100">{section.label}</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{section.hint}</p>
                </div>
                <div className="flex flex-wrap gap-4 text-[11px]">
                  <label className="flex items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={value.enabled}
                      onChange={() => toggle(section.key, "enabled")}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    مفعّل
                  </label>
                  <label className="flex items-center gap-2 text-slate-300">
                    <input
                      type="checkbox"
                      checked={section.key === "memory_write" ? true : value.approval_required}
                      disabled={section.key === "memory_write"}
                      onChange={() => toggle(section.key, "approval_required")}
                      className="h-4 w-4 accent-amber-500"
                    />
                    يتطلب موافقة
                  </label>
                </div>
              </div>

              {dirKey && (
                <div className="mt-3">
                  <label className="block text-[11px] text-slate-500">{section.dirsLabel}</label>
                  <input
                    value={dirs[dirKey]}
                    onChange={(event) => setDirs({ ...dirs, [dirKey]: event.target.value })}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 font-mono text-[11px] text-slate-200 focus:border-emerald-400/50 focus:outline-none"
                    dir="ltr"
                  />
                </div>
              )}

              {section.key === "cloud_model" && (
                <div className="mt-3">
                  <label className="block text-[11px] text-slate-500">مزوّد النموذج المفضّل</label>
                  <select
                    value={policy.cloud_model.provider}
                    onChange={(event) =>
                      setPolicy({ ...policy, cloud_model: { ...policy.cloud_model, provider: event.target.value } })
                    }
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-200 focus:border-emerald-400/50 focus:outline-none"
                  >
                    {["auto", "openai", "openrouter", "groq", "anthropic", "gemini"].map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 text-[11px] text-slate-500">
                    الحالة:{" "}
                    {provider.configured
                      ? `${provider.label} · ${provider.model}`
                      : "لا يوجد مفتاح مزوّد في متغيرات البيئة"}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {busy ? "جارٍ الحفظ…" : "احفظ السياسة"}
        </button>
        <button
          type="button"
          onClick={() => {
            reset(policy);
            setMessage(null);
            setError(null);
          }}
          className="rounded-xl border border-white/10 px-4 py-2 text-xs text-slate-300 transition hover:bg-white/5"
        >
          تراجع عن التعديلات
        </button>
        {message && <span className="text-[11px] text-emerald-300">{message}</span>}
        {error && <span className="text-[11px] text-rose-300">{error}</span>}
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        البوابة تطبّق «الأشد يغلب»: الأداة التي تحتاج أكثر من قسم تُرفض إذا كان أي قسم معطّلاً، وتطلب
        موافقة إذا كان أي قسم يتطلبها. الموافقة صالحة لتنفيذ واحد فقط، وتُراجَع مقابل السياسة الحالية
        قبل التنفيذ.
      </p>
    </section>
  );
}
