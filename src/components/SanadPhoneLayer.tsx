"use client";

import { useMemo, useState } from "react";

type Contact = {
  id: string;
  name: string;
  nickname: string;
  number: string;
  label: string;
};

const INITIAL_CONTACTS: Contact[] = [
  { id: "ahmad", name: "أحمد بن علي", nickname: "أحمد", number: "+212600000001", label: "جوال" },
  { id: "mother", name: "والدتي", nickname: "أمي", number: "+212600000002", label: "جوال" },
  { id: "manager", name: "مدير المشروع", nickname: "المدير", number: "+212600000003", label: "عمل" },
];

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[إأآا]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ـ/g, "")
    .trim();
}

export default function SanadPhoneLayer() {
  const [query, setQuery] = useState("أحمد");
  const [pending, setPending] = useState<{ contact: Contact; action: "call" | "message" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const matches = useMemo(() => {
    const normalized = normalize(query);
    if (!normalized) return INITIAL_CONTACTS;
    return INITIAL_CONTACTS.filter((contact) =>
      normalize(`${contact.name} ${contact.nickname}`).includes(normalized),
    );
  }, [query]);

  function approveAction() {
    if (!pending) return;
    const { contact, action } = pending;
    setPending(null);
    setNotice(
      action === "call"
        ? `تم اعتماد فتح شاشة الاتصال لـ ${contact.name}. سيبقى الضغط النهائي داخل تطبيق الهاتف.`
        : `تم اعتماد فتح تطبيق الرسائل لـ ${contact.name}. لن تُرسل رسالة تلقائياً.`,
    );

    if (typeof window !== "undefined") {
      window.location.href = action === "call" ? `tel:${contact.number}` : `sms:${contact.number}`;
    }
  }

  return (
    <section className="rounded-3xl border border-emerald-400/20 bg-white/[0.04] p-5 shadow-2xl shadow-black/20" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="rounded-full bg-emerald-400/15 px-3 py-1 text-[11px] font-bold text-emerald-200">
            طبقة الهاتف v1 · قراءة محلية + بوابة موافقة
          </span>
          <h2 className="mt-3 text-lg font-black text-slate-50">ابحث عن جهة اتصال وافتح الإجراء بأمان</h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
            هذه أول طبقة هاتف قابلة للدمج. تعرض الأسماء المتشابهة وتطلب موافقة واضحة، ثم تفتح شاشة الاتصال أو الرسائل في الهاتف. لا تنفذ اتصالاً أو إرسالاً صامتاً.
          </p>
        </div>
        <span className="rounded-xl border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-[11px] font-semibold text-amber-200">
          لا توجد صلاحيات Android صامتة
        </span>
      </div>

      <div className="mt-5 grid gap-4 md:grid-cols-[1fr_1.2fr]">
        <div>
          <label htmlFor="sanad-phone-search" className="text-[11px] font-semibold text-slate-400">الاسم أو اللقب</label>
          <input
            id="sanad-phone-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="مثال: أحمد، أمي، المدير"
            className="mt-1.5 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-emerald-400/60"
          />
          <p className="mt-2 text-[11px] text-slate-500">نسخة تجريبية محلية. مصدر جهات الاتصال الحقيقي سيُربط لاحقاً عبر Android/Termux بإذن مستقل.</p>
        </div>

        <div className="space-y-2">
          {matches.length === 0 && <p className="rounded-xl bg-black/20 p-3 text-xs text-slate-400">لم يُعثر على جهة اتصال مطابقة.</p>}
          {matches.map((contact) => (
            <div key={contact.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-3">
              <div>
                <p className="text-sm font-bold text-slate-100">{contact.name}</p>
                <p className="mt-1 text-[11px] text-slate-400">لقب: {contact.nickname} · {contact.label} · <span dir="ltr">{contact.number}</span></p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPending({ contact, action: "call" })} className="rounded-lg bg-emerald-400 px-3 py-2 text-[11px] font-bold text-slate-950 hover:bg-emerald-300">اتصال</button>
                <button type="button" onClick={() => setPending({ contact, action: "message" })} className="rounded-lg border border-white/15 px-3 py-2 text-[11px] font-semibold text-slate-200 hover:border-emerald-300/50">رسالة</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {pending && (
        <div className="mt-4 rounded-2xl border-2 border-amber-300/40 bg-amber-300/10 p-4">
          <p className="text-sm font-bold text-amber-100">تأكيد صريح قبل فتح الإجراء</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-50/80">
            {pending.action === "call" ? "فتح شاشة الاتصال" : "فتح تطبيق الرسائل"} مع {pending.contact.name} على الرقم <span dir="ltr" className="font-mono">{pending.contact.number}</span>؟
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={approveAction} className="rounded-lg bg-amber-300 px-3 py-2 text-[11px] font-bold text-slate-950">نعم، افتح الآن</button>
            <button type="button" onClick={() => setPending(null)} className="rounded-lg border border-white/15 px-3 py-2 text-[11px] text-slate-200">إلغاء</button>
          </div>
        </div>
      )}

      {notice && <p className="mt-4 rounded-xl border border-emerald-300/20 bg-emerald-400/10 p-3 text-xs font-semibold text-emerald-100">{notice}</p>}
    </section>
  );
}
