import { Download, FileArchive, ShieldCheck } from "lucide-react";
import { requireOwnerPage } from "@/lib/auth-page";
import { formatBytes } from "@/lib/paths";
import { listReleases } from "@/lib/releases";

export const dynamic = "force-dynamic";

export default async function DownloadsPage() {
  await requireOwnerPage();
  const releases = listReleases();

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-black text-slate-50">التنزيلات</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          حزم الإصدار النهائية للمشروع: الكود الكامل جاهز لـ GitHub وTermux، وحزمة التوثيق للتسليم.
          التنزيل متاح للمالك الموثَّق فقط ويُسجَّل في سجل التدقيق.
        </p>
      </header>

      {releases.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">
          لا توجد حزم بعد. أنشئها بالأمر{" "}
          <code className="text-emerald-300" dir="ltr">python3 scripts/package_release.py</code>
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {releases.map((release) => (
            <li key={release.name} className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-emerald-500/15 text-emerald-300">
                  <FileArchive size={20} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="break-all font-mono text-xs text-slate-100" dir="ltr">
                    {release.name}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {formatBytes(release.bytes)} ·{" "}
                    {new Date(release.modifiedAt).toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" })}
                  </p>
                  {release.sha256 && (
                    <p className="mt-1 break-all font-mono text-[10px] text-slate-500" dir="ltr">
                      sha256 {release.sha256}
                    </p>
                  )}
                </div>
              </div>
              <a
                href={`/api/downloads/${encodeURIComponent(release.name)}`}
                className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                <Download size={15} />
                تنزيل
              </a>
            </li>
          ))}
        </ul>
      )}

      <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-slate-100">
          <ShieldCheck size={16} className="text-emerald-300" /> التحقق والتثبيت
        </h2>
        <pre className="mt-3 overflow-x-auto rounded-2xl bg-black/40 p-4 text-[11px] leading-relaxed text-slate-300" dir="ltr">{`sha256sum -c SHA256SUMS.txt          # integrity check
unzip commander-ai-v*-source.zip && cd commander-ai
cp .env.example .env                 # set DATABASE_URL
npm ci && npx drizzle-kit push
npx vitest run                       # optional: run the test suite
npm run build && npm start           # http://localhost:3000`}</pre>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          على Android: اتبع <code className="text-emerald-300">docs/INSTALL.md</code> (Termux + proot-distro
          Ubuntu، لأن Next.js لا ينشر مترجماً أصلياً لـ Android).
        </p>
      </section>
    </div>
  );
}
