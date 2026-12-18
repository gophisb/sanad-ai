"use client";

import { useState } from "react";
import type { MemoryJson } from "@/lib/view";

const KIND_LABELS: Record<string, string> = {
  fact: "حقيقة",
  preference: "تفضيل",
  project: "مشروع",
  note: "ملاحظة",
  decision: "قرار",
  procedure: "إجراء",
  episode: "حدث",
};

export default function MemoryManager({ initial }: { initial: MemoryJson[] }) {
  const [items, setItems] = useState<MemoryJson[]>(initial);
  const [content, setContent] = useState("");
  const [kind, setKind] = useState("fact");
  const [tags, setTags] = useState("");
  const [rationale, setRationale] = useState("");
  const [projectKey, setProjectKey] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [supersedingId, setSupersedingId] = useState<number | null>(null);
  const [replacementContent, setReplacementContent] = useState("");
  const [replacementRationale, setReplacementRationale] = useState("");
  const [replacementTags, setReplacementTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/memory", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as {
        ok: boolean;
        error?: string;
        memories?: MemoryJson[];
      };
      if (!data.ok) setError(data.error ?? "فشل الإجراء");
      if (data.memories) setItems(data.memories);
      return data.ok;
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "خطأ في الاتصال");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function beginSupersede(item: MemoryJson) {
    setSupersedingId(item.id);
    setReplacementContent(item.redacted ? "" : item.content);
    setReplacementRationale(item.rationale ?? "");
    setReplacementTags(item.tags.join(", "));
  }

  async function supersede(id: number) {
    const ok = await send({
      action: "supersede",
      id,
      content: replacementContent,
      rationale: replacementRationale,
      tags: replacementTags,
    });
    if (ok) {
      setSupersedingId(null);
      setReplacementContent("");
      setReplacementRationale("");
      setReplacementTags("");
    }
  }

  async function save() {
    const ok = await send({ action: "save", content, kind, tags, rationale, projectKey, validFrom, validUntil });
    if (ok) {
      setContent("");
      setTags("");
      setRationale("");
      setProjectKey("");
      setValidFrom("");
      setValidUntil("");
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-sm font-bold text-slate-100">العناصر المحفوظة</h2>
        {items.length === 0 ? (
          <p className="mt-4 text-xs text-slate-400">
            الذاكرة فارغة. أضف معلومة من النموذج المجاور، أو اطلب من الوكيل «احفظ معلومة: …».
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {items.map((item) => (
              <li key={item.id} className="rounded-2xl border border-white/10 bg-black/30 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-emerald-300">
                      #{item.id} · {KIND_LABELS[item.kind] ?? item.kind}
                      {item.sourceTaskId ? ` · من مهمة #${item.sourceTaskId}` : ""}
                      {item.sourceType ? ` · المصدر: ${item.sourceType === "owner_explicit" ? "المالك مباشرة" : item.sourceType === "owner_command" ? "أمر المالك" : item.sourceType === "legacy" ? "سجل قديم غير متحقق" : item.sourceType}` : ""}
                      {typeof item.confidence === "number" ? ` · الثقة ${item.confidence}%` : ""}
                      {item.verificationStatus === "owner_confirmed" ? " · مؤكدة من المالك" : item.verificationStatus === "unverified" ? " · غير متحقق منها" : ""}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-200">{item.content}</p>
                    {item.redacted && <p className="mt-1 text-[11px] text-amber-300">حُجب المحتوى لأسباب أمنية. يمكنك حذف هذا السجل من هنا.</p>}
                    {item.projectKey && <p className="mt-1 text-[11px] text-cyan-300">المشروع: {item.projectKey}</p>}
                    {item.rationale && <p className="mt-1 text-[11px] text-slate-400">السياق/السبب: {item.rationale}</p>}
                    {item.validUntil && <p className="mt-1 text-[11px] text-amber-300">تنتهي صلاحيتها: {new Date(item.validUntil).toLocaleDateString("ar")}</p>}
                    {item.supersededBy && <p className="mt-1 text-[11px] text-amber-300">استُبدلت بالعنصر #{item.supersededBy} — محفوظة كسجل تاريخي.</p>}
                    {item.tags.length > 0 && (
                      <p className="mt-1 text-[11px] text-slate-500">
                        وسوم: {item.tags.join("، ")}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => send({ action: "pin", id: item.id, pinned: !item.pinned })}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] transition disabled:opacity-50 ${
                        item.pinned
                          ? "border-amber-400/40 bg-amber-500/10 text-amber-200"
                          : "border-white/10 text-slate-400 hover:text-amber-200"
                      }`}
                    >
                      {item.pinned ? "مثبّت" : "تثبيت"}
                    </button>
                    {!item.supersededBy && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => beginSupersede(item)}
                        className="rounded-lg border border-cyan-400/30 px-2.5 py-1 text-[11px] text-cyan-200 transition hover:bg-cyan-500/10 disabled:opacity-50"
                      >
                        تصحيح/استبدال
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => send({ action: "delete", id: item.id })}
                      className="rounded-lg border border-rose-400/30 px-2.5 py-1 text-[11px] text-rose-200 transition hover:bg-rose-500/10 disabled:opacity-50"
                    >
                      حذف
                    </button>
                  </div>
                </div>
                {supersedingId === item.id && (
                  <div className="mt-3 rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-3">
                    <p className="text-xs font-bold text-cyan-200">استبدال تاريخي — لن نمحو العنصر القديم</p>
                    <textarea
                      value={replacementContent}
                      onChange={(event) => setReplacementContent(event.target.value)}
                      rows={3}
                      placeholder="اكتب المعلومة المصححة كاملة"
                      className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600"
                    />
                    <textarea
                      value={replacementRationale}
                      onChange={(event) => setReplacementRationale(event.target.value)}
                      rows={2}
                      placeholder="سبب التصحيح أو مصدره (اختياري)"
                      className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600"
                    />
                    <input
                      value={replacementTags}
                      onChange={(event) => setReplacementTags(event.target.value)}
                      placeholder="وسوم (اختياري)"
                      className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600"
                    />
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={busy || replacementContent.trim().length < 3} onClick={() => supersede(item.id)} className="rounded-lg bg-cyan-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 disabled:opacity-50">اعتماد التصحيح</button>
                      <button type="button" disabled={busy} onClick={() => setSupersedingId(null)} className="rounded-lg border border-white/10 px-3 py-1.5 text-[11px] text-slate-300">إلغاء</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-sm font-bold text-slate-100">إضافة عنصر</h2>
        <textarea
          value={content}
          onChange={(event) => setContent(event.target.value)}
          rows={4}
          placeholder="مثال: أفضّل التقارير المختصرة بالعربية"
          className="mt-3 w-full resize-y rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none"
        />
        <div className="mt-3 grid grid-cols-2 gap-2">
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 focus:border-emerald-400/50 focus:outline-none"
          >
            {Object.entries(KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <input
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="وسوم مفصولة بفاصلة"
            className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none"
          />
        </div>
        <textarea
          value={rationale}
          onChange={(event) => setRationale(event.target.value)}
          rows={2}
          placeholder="لماذا نحفظها؟ ما سبب القرار أو سياقه؟ (اختياري)"
          className="mt-3 w-full resize-y rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none"
        />
        <input
          value={projectKey}
          onChange={(event) => setProjectKey(event.target.value)}
          placeholder="معرّف المشروع: sanad-ai مثلاً (اختياري)"
          className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-emerald-400/50 focus:outline-none"
          dir="auto"
        />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="text-[11px] text-slate-500">
            صالحة من
            <input type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-2 py-2 text-xs text-slate-200" />
          </label>
          <label className="text-[11px] text-slate-500">
            صالحة حتى (اختياري)
            <input type="date" value={validUntil} onChange={(event) => setValidUntil(event.target.value)} className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-2 py-2 text-xs text-slate-200" />
          </label>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={busy || content.trim().length < 3}
          className="mt-3 w-full rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
        >
          {busy ? "جارٍ الحفظ…" : "احفظ في الذاكرة"}
        </button>
        {error && <p className="mt-3 text-[11px] text-rose-300">{error}</p>}
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          لا تُحفظ أي بيانات حساسة تلقائياً. الحفظ هنا قرار مالك صريح، ويُسجَّل في سجل التدقيق.
        </p>
      </section>
    </div>
  );
}
