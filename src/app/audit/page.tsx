import { requireOwnerPage } from "@/lib/auth-page";
import { recentEvents } from "@/lib/audit";

export const dynamic = "force-dynamic";

const SEVERITY: Record<string, string> = {
  info: "text-slate-300",
  notice: "text-cyan-300",
  warning: "text-amber-300",
  critical: "text-rose-300",
};

export default async function AuditPage() {
  await requireOwnerPage();
  const events = await recentEvents(300);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-black text-slate-50">سجل التدقيق</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          سجل إضافي (append-only) لكل قرار: إنشاء المهام، قرارات بوابة الأمان، الموافقات
          والرفض، تنفيذ الأدوات، تغييرات السياسة، وعمليات الذاكرة. لا يستطيع النموذج اللغوي
          تعديل هذا السجل.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <a
            href="/api/audit/export"
            className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
          >
            تصدير السجل (JSONL بسلسلة SHA-256)
          </a>
          <span className="text-[11px] text-slate-500">
            تحقّق دون اتصال:{" "}
            <code className="text-emerald-300" dir="ltr">
              node scripts/verify-audit-export.mjs export.jsonl
            </code>
          </span>
        </div>
      </header>

      <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03]">
        <table className="w-full text-right text-xs">
          <thead className="bg-white/[0.04] text-slate-400">
            <tr>
              <th className="px-4 py-3 font-medium">الوقت (UTC)</th>
              <th className="px-4 py-3 font-medium">الحدث</th>
              <th className="px-4 py-3 font-medium">المُصدِر</th>
              <th className="px-4 py-3 font-medium">التفاصيل</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => (
              <tr key={event.id} className="border-t border-white/5 align-top">
                <td className="whitespace-nowrap px-4 py-3 font-mono text-[10px] text-slate-500" dir="ltr">
                  {new Date(event.ts).toISOString().replace("T", " ").slice(0, 19)}
                </td>
                <td className={`px-4 py-3 font-mono text-[11px] ${SEVERITY[event.severity] ?? "text-slate-300"}`} dir="ltr">
                  {event.event}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-400">{event.actor}</td>
                <td className="px-4 py-3 font-mono text-[10px] leading-relaxed text-slate-500" dir="ltr">
                  {JSON.stringify(event.detail)}
                </td>
              </tr>
            ))}
            {events.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                  لا أحداث مسجلة بعد.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
