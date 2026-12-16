import AuthPanel from "@/components/AuthPanel";

export const dynamic = "force-dynamic";

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-md space-y-5 py-12">
      <header className="text-center">
        <p className="text-xs font-bold tracking-widest text-emerald-300">COMMANDER AI</p>
        <h1 className="mt-3 text-2xl font-black text-white">بوابة دخول المالك</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">الوصول إلى المهام والذاكرة والسياسة وسجل التدقيق محمي بحساب المالك.</p>
      </header>
      <AuthPanel />
    </main>
  );
}
