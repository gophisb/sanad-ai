"use client";

import { useEffect, useState } from "react";

type AuthStatus = { authenticated: boolean; setupRequired: boolean };

export default function AuthPanel() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/auth", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("تعذر قراءة حالة المصادقة.");
        setStatus(await response.json() as AuthStatus);
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : "تعذر الاتصال بالخادم.");
      });
  }, []);

  async function submit(action: "setup" | "login" | "logout") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, passphrase, confirmPassphrase, setupToken }),
      });
      const data = await response.json();
      if (!response.ok) {
        const diagnostic = typeof data.code === "string" ? ` [${data.code}]` : "";
        throw new Error((data.error ?? "تعذر إكمال العملية.") + diagnostic);
      }
      if (action === "logout") {
        window.location.assign("/login");
        return;
      }
      window.location.assign("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "حدث خطأ غير متوقع.");
    } finally {
      setBusy(false);
    }
  }

  if (!status) return <section className="space-y-3 rounded-3xl border border-white/10 bg-white/[0.03] p-6">{error ? <p role="alert" className="text-sm text-rose-300">{error}</p> : <p className="text-sm text-slate-400">جارٍ التحقق من حالة الحماية…</p>}</section>;

  if (status.authenticated) {
    return (
      <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-6">
        <p className="text-sm text-emerald-300">أنت مسجل الدخول بصفة المالك.</p>
        <button onClick={() => void submit("logout")} disabled={busy} className="rounded-xl bg-rose-500 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
          {busy ? "جارٍ الخروج…" : "تسجيل الخروج من جميع الجلسات"}
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-3xl border border-white/10 bg-white/[0.03] p-6">
      <div>
        <label className="mb-2 block text-xs text-slate-300">عبارة مرور المالك (10 أحرف على الأقل)</label>
        <input type="password" autoComplete={status.setupRequired ? "new-password" : "current-password"} value={passphrase} onChange={(e) => setPassphrase(e.target.value)} maxLength={256} className="w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-emerald-400" />
      </div>
      {status.setupRequired && <>
        <div>
          <label className="mb-2 block text-xs text-slate-300">تأكيد عبارة المرور</label>
          <input type="password" autoComplete="new-password" value={confirmPassphrase} onChange={(e) => setConfirmPassphrase(e.target.value)} maxLength={256} className="w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-emerald-400" />
        </div>
        <div>
          <label className="mb-2 block text-xs text-slate-300">رمز الإعداد الأولي (إلزامي)</label>
          <input type="password" autoComplete="off" value={setupToken} onChange={(e) => setSetupToken(e.target.value)} maxLength={256} className="w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-sm text-white outline-none focus:border-emerald-400" />
        </div>
      </>}
      {error && <p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">{error}</p>}
      <button onClick={() => void submit(status.setupRequired ? "setup" : "login")} disabled={busy || !passphrase || (status.setupRequired && !setupToken)} className="w-full rounded-xl bg-emerald-400 px-5 py-3 text-sm font-black text-slate-950 disabled:opacity-50">
        {busy ? "جارٍ التحقق…" : status.setupRequired ? "إنشاء حساب المالك وتأمين التطبيق" : "تسجيل الدخول"}
      </button>
      <p className="text-[11px] leading-relaxed text-slate-500">لا تُرسل عبارة المرور إلى أي مزوّد ذكاء اصطناعي. تُخزَّن بصيغة مشتقة آمنة باستخدام scrypt، وتُحفظ جلسة الدخول في ملف ارتباط HttpOnly.</p>
    </section>
  );
}
