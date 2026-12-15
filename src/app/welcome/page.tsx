import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  Bot,
  Brain,
  FileArchive,
  FileSearch,
  FolderLock,
  ListChecks,
  MemoryStick,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Workflow,
} from "lucide-react";

export const dynamic = "force-static";

const FEATURES = [
  {
    Icon: Brain,
    title: "عقل عربي محلي",
    body: "مخطّط يفهم 10 نيات بالعربية ويعمل بلا إنترنت ولا مفاتيح. نموذج خارجي اختياري قابل للتبديل يخطّط فقط.",
  },
  {
    Icon: ShieldCheck,
    title: "بوابة أمان مستقلة",
    body: "كل خطوة تمرّ بسياسة المالك: سماح، موافقة صريحة، أو رفض. النموذج لا يمنح نفسه أي صلاحية.",
  },
  {
    Icon: Workflow,
    title: "محرك مهام دائم",
    body: "خطوة واحدة في كل مرة، إيقاف واستئناف، قفل لكل مهمة، واسترداد بعد انقطاع الخادم دون تكرار الإجراء الحساس.",
  },
  {
    Icon: ListChecks,
    title: "13 أداة عبر سجل موحّد",
    body: "ملفات، تحليل CSV/JSON، مقارنة حسب فئة، بحث داخل الملفات، بريد محلي، تقارير، ذاكرة، بحث ويب بإذن، وتدقيق المشروع.",
  },
  {
    Icon: MemoryStick,
    title: "ذاكرة تحت سيطرتك",
    body: "لا حفظ تلقائي: معلوماتك تُحفظ بقرارك، مع تثبيت ووسوم واسترجاع، ويمكن حذفها في أي لحظة.",
  },
  {
    Icon: ScrollText,
    title: "سجل تدقيق مقاوم للتلاعب",
    body: "كل قرار موثّق في PostgreSQL بقيود تمنع التعديل والحذف، مع تصدير بسلسلة SHA-256 وتحقق دون اتصال.",
  },
];

const GATES = [
  ["G1", "النواة والسياسة", true],
  ["G2", "العقل والتخطيط", true],
  ["G3", "خطط قابلة للفحص", true],
  ["G4", "أدوات بموافقات", true],
  ["G5", "استمرارية المهام", true],
  ["G6", "واجهة موثّقة", true],
  ["G7", "تطبيق Android", "partial"],
  ["G8", "جاهزية تجارية", false],
] as const;

export default function LandingPage() {
  return (
    <div className="space-y-16 pb-10">
      {/* ---------------- HERO ---------------- */}
      <section className="grid items-center gap-10 pt-6 lg:grid-cols-[1.05fr_0.95fr] lg:pt-10">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-4 py-1.5 text-[11px] font-semibold text-emerald-200">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            الإصدار 1.2.0 · يعمل محلياً · 127 اختباراً آلياً
          </span>

          <h1 className="mt-5 text-4xl font-black leading-[1.15] text-slate-50 sm:text-5xl">
            COMMANDER{" "}
            <span className="bg-gradient-to-l from-emerald-300 via-teal-300 to-cyan-300 bg-clip-text text-transparent">
              AI
            </span>
            <span className="mt-3 block text-2xl font-bold leading-snug text-slate-200 sm:text-3xl">
              وكيل ذكاء اصطناعي متعدد المهام…
              <span className="block text-emerald-300">ينفّذ بإذنك، ويحفظ كل شيء في السجل.</span>
            </span>
          </h1>

          <p className="mt-5 max-w-xl text-sm leading-[2] text-slate-400">
            منصة عربية (RTL) تحوّل طلبك إلى خطة واضحة، تنفّذها خطوة بخطوة عبر بوابة أمان مستقلة،
            تطلب موافقتك قبل أي إجراء حساس، وتنتج تقارير وذاكرة وسجل تدقيق — جاهزة للتثبيت على هاتفك
            وللرفع إلى GitHub والبيع مستقبلاً.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="group inline-flex items-center gap-2 rounded-2xl bg-gradient-to-l from-emerald-400 to-cyan-400 px-7 py-3.5 text-sm font-black text-slate-950 shadow-xl shadow-emerald-500/25 transition hover:brightness-110"
            >
              <Bot size={19} />
              تشغيل الوكيل الآن
              <ArrowLeft size={17} className="transition-transform group-hover:-translate-x-1" />
            </Link>
            <Link
              href="/get.html"
              className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/[0.04] px-6 py-3.5 text-sm font-bold text-slate-100 transition hover:border-emerald-400/50 hover:text-emerald-200"
            >
              <FileArchive size={18} />
              تنزيل ملفات المشروع zip
            </Link>
            <Link
              href="/docs"
              className="inline-flex items-center gap-2 rounded-2xl px-4 py-3.5 text-sm font-semibold text-slate-400 transition hover:text-emerald-200"
            >
              التوثيق الكامل
            </Link>
          </div>

          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <FolderLock size={14} className="text-emerald-400/80" /> بلا مفاتيح في الحزمة
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Smartphone size={14} className="text-emerald-400/80" /> PWA + دليل Termux
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} className="text-emerald-400/80" /> مصادقة مالك + CSRF
            </span>
          </div>
        </div>

        {/* ---------------- PRODUCT MOCK ---------------- */}
        <div className="relative">
          <div className="absolute -inset-6 rounded-[40px] bg-gradient-to-br from-emerald-500/20 via-transparent to-cyan-500/20 blur-2xl" />
          <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-slate-950/80 shadow-2xl shadow-black/50 backdrop-blur">
            {/* window bar */}
            <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.04] px-4 py-3" dir="ltr">
              <span className="h-3 w-3 rounded-full bg-rose-400/80" />
              <span className="h-3 w-3 rounded-full bg-amber-400/80" />
              <span className="h-3 w-3 rounded-full bg-emerald-400/80" />
              <span className="ml-3 flex-1 truncate rounded-lg bg-black/40 px-3 py-1 text-center font-mono text-[10px] text-slate-500">
                commander-ai — مركز القيادة
              </span>
            </div>

            <div className="space-y-3 p-4">
              {/* user command */}
              <div className="flex justify-start">
                <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-emerald-500/15 px-4 py-2.5 text-xs leading-relaxed text-emerald-50 ring-1 ring-emerald-400/20">
                  حلّل ملف المبيعات حسب المنطقة وأنشئ تقريراً
                </div>
              </div>

              {/* plan steps */}
              <div className="space-y-2 rounded-2xl border border-white/10 bg-black/30 p-3">
                {[
                  { Icon: ListChecks, text: "جرد مساحة العمل وتحديد sales.csv", state: "done" },
                  { Icon: BarChart3, text: "data.compare — تجميع 32 صفاً حسب region", state: "done" },
                  { Icon: FileSearch, text: "استخراج الفروق والنِّسب (الرياض الأعلى 38%)", state: "done" },
                  { Icon: ScrollText, text: "report.create — تقرير Markdown منظّم", state: "done" },
                ].map((step) => (
                  <div key={step.text} className="flex items-center gap-2.5 text-[11px] text-slate-300">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-emerald-500/15 text-emerald-300">
                      <step.Icon size={13} />
                    </span>
                    <span className="flex-1 leading-relaxed">{step.text}</span>
                    <span className="text-emerald-400">✓</span>
                  </div>
                ))}

                {/* approval gate */}
                <div className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2">
                  <span className="flex items-center gap-1.5 text-[10px] font-semibold text-amber-200">
                    <ShieldCheck size={14} />
                    حفظ التقرير كملف — بانتظار موافقتك
                  </span>
                  <span className="flex gap-1.5">
                    <span className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-bold text-slate-950">
                      أوافق
                    </span>
                    <span className="rounded-lg border border-rose-400/40 px-2.5 py-1 text-[10px] font-bold text-rose-200">
                      أرفض
                    </span>
                  </span>
                </div>
              </div>

              {/* result */}
              <div className="rounded-2xl border border-emerald-400/20 bg-emerald-500/[0.07] p-3 text-[11px] leading-relaxed text-emerald-100/90">
                تم إنشاء التقرير وحفظه في{" "}
                <code className="text-emerald-300" dir="ltr">
                  workspace/outputs/
                </code>{" "}
                وسُجّل القرار في سجل التدقيق.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- FEATURES ---------------- */}
      <section>
        <div className="mb-7 text-center">
          <h2 className="text-2xl font-black text-slate-50">منصة، وليست سكربتاً</h2>
          <p className="mx-auto mt-2 max-w-2xl text-xs leading-[2] text-slate-400">
            نواة واحدة قابلة للتوسعة: تُضاف المهارات عبر سجل الأدوات وعقود موحّدة دون العبث بقلب النظام
            أو ببوابة الأمان.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <article
              key={feature.title}
              className="group rounded-3xl border border-white/10 bg-white/[0.03] p-5 transition hover:-translate-y-0.5 hover:border-emerald-400/30 hover:bg-white/[0.05]"
            >
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500/20 to-cyan-500/10 text-emerald-300 ring-1 ring-emerald-400/20">
                <feature.Icon size={21} strokeWidth={1.8} />
              </span>
              <h3 className="mt-4 text-sm font-bold text-slate-100">{feature.title}</h3>
              <p className="mt-1.5 text-[11.5px] leading-[1.9] text-slate-400">{feature.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ---------------- GATES + CTA ---------------- */}
      <section className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-6">
          <h2 className="text-sm font-bold text-slate-100">بوابات القبول</h2>
          <p className="mt-1 text-[11px] text-slate-500">لا يُعلَن نجاح مرحلة بلا دليل واختبار.</p>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {GATES.map(([code, label, state]) => (
              <div
                key={code}
                className={`rounded-2xl border px-3 py-3 text-center ${
                  state === true
                    ? "border-emerald-400/25 bg-emerald-500/[0.08]"
                    : state === "partial"
                      ? "border-amber-400/25 bg-amber-500/[0.07]"
                      : "border-white/10 bg-black/20"
                }`}
              >
                <p
                  className={`font-mono text-sm font-black ${
                    state === true ? "text-emerald-300" : state === "partial" ? "text-amber-300" : "text-slate-500"
                  }`}
                  dir="ltr"
                >
                  {code}
                </p>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-400">{label}</p>
                <p className="mt-1 text-[10px] font-bold">
                  {state === true ? "✓ مكتملة" : state === "partial" ? "◐ جزئية" : "○ قادمة"}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 overflow-hidden rounded-3xl border border-emerald-400/20 bg-gradient-to-bl from-emerald-500/15 via-slate-950/40 to-cyan-500/10 p-6">
          <div>
            <h2 className="text-lg font-black text-slate-50">جاهز للتثبيت على هاتفك ورفعه إلى GitHub</h2>
            <p className="mt-2 text-[11.5px] leading-[2] text-slate-300">
              حزمة المصدر الكاملة مع الاختبارات والوثائق وسكربتات النشر، ودليل Termux + proot Ubuntu
              لأن Next.js لا ينشر مترجماً أصلياً لـ Android. ويمكن تثبيت الواجهة كتطبيق PWA من متصفح الهاتف.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
            >
              <Bot size={16} /> ابدأ الآن
            </Link>
            <Link
              href="/get.html"
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-5 py-2.5 text-xs font-bold text-slate-100 transition hover:border-emerald-400/50"
            >
              <FileArchive size={16} /> ملفات zip
            </Link>
            <Link
              href="/docs/HANDOVER_DIRECTIVE.md"
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-400 transition hover:text-emerald-200"
            >
              وثيقة التسليم للوكيل التالي
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
