import { requireOwnerPage } from "@/lib/auth-page";
import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import MarkdownView from "@/components/MarkdownView";
import { PROJECT_ROOT } from "@/lib/paths";

export const dynamic = "force-dynamic";

const DOCS = [
  { file: "COMMANDER_MASTER_ARCHITECTURE.md", label: "المعمارية الرئيسية" },
  { file: "INSTALL.md", label: "التثبيت والتشغيل (Linux / Termux)" },
  { file: "SKILLS_GUIDE.md", label: "دليل إضافة المهارات والأدوات" },
  { file: "BATCH2_EXECUTION_REPORT.md", label: "تقرير تنفيذ الدفعة الثانية" },
  { file: "BATCH1_EXECUTION_REPORT.md", label: "تقرير تنفيذ الدفعة الأولى" },
  { file: "GATE0_AUDIT_REPORT.md", label: "تقرير التدقيق GATE 0" },
  { file: "HANDOVER_DIRECTIVE.md", label: "وثيقة التسليم للوكيل التالي" },
  { file: "PROJECT_STATE.md", label: "حالة المشروع" },
  { file: "SECURITY_MODEL.md", label: "نموذج الأمان" },
  { file: "ROADMAP.md", label: "خارطة الطريق والبوابات" },
  { file: "GITHUB_PUBLISH.md", label: "النشر على GitHub" },
  { file: "DECISIONS.md", label: "سجل القرارات الهندسية" },
];

function readDoc(file: string): string | null {
  try {
    return fs.readFileSync(path.join(PROJECT_ROOT, "docs", file), "utf8");
  } catch {
    return null;
  }
}

export default async function DocsPage({
  searchParams,
}: {
  searchParams: Promise<{ doc?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const requested = params.doc;
  const active = DOCS.find((doc) => doc.file === requested) ?? DOCS[0];
  const content = readDoc(active.file);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-black text-slate-50">توثيق المشروع</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          هذه الوثائق موجودة أيضاً كملفات Markdown داخل مجلد <code className="text-emerald-300">docs/</code>{" "}
          في المستودع، جاهزة للرفع إلى GitHub مع بقية الكود.
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <nav className="space-y-1.5 rounded-3xl border border-white/10 bg-white/[0.03] p-3">
          {DOCS.map((doc) => (
            <Link
              key={doc.file}
              href={`/docs?doc=${encodeURIComponent(doc.file)}`}
              className={`block rounded-xl px-3 py-2 text-[11px] transition ${
                doc.file === active.file
                  ? "bg-emerald-500/15 text-emerald-200"
                  : "text-slate-300 hover:bg-white/5"
              }`}
            >
              {doc.label}
              <span className="mt-0.5 block font-mono text-[10px] text-slate-500" dir="ltr">
                docs/{doc.file}
              </span>
            </Link>
          ))}
        </nav>

        <article className="min-h-[300px] rounded-3xl border border-white/10 bg-white/[0.03] p-5">
          {content ? (
            <MarkdownView content={content} />
          ) : (
            <p className="text-xs text-slate-400">
              الوثيقة <code>{active.file}</code> غير متوفرة في هذا التشغيل.
            </p>
          )}
        </article>
      </div>
    </div>
  );
}
