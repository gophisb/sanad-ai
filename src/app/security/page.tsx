import { requireOwnerPage } from "@/lib/auth-page";
import PolicyEditor from "@/components/PolicyEditor";
import { sectionLabel } from "@/lib/gate";
import { providerInfo } from "@/lib/llm";
import { getPolicy } from "@/lib/policy";
import { toolCatalog } from "@/lib/tools";
import { installedSearchProvider } from "@/lib/tools/web";

export const dynamic = "force-dynamic";

const RISK_LABELS: Record<string, string> = {
  safe: "غير حساس",
  sensitive: "حساس",
  external: "خارجي",
};

const RISK_STYLES: Record<string, string> = {
  safe: "text-emerald-300 border-emerald-400/30 bg-emerald-500/10",
  sensitive: "text-amber-300 border-amber-400/30 bg-amber-500/10",
  external: "text-rose-300 border-rose-400/30 bg-rose-500/10",
};

export default async function SecurityPage() {
  await requireOwnerPage();
  const policy = await getPolicy();
  const info = providerInfo(policy.cloud_model.provider);
  const tools = toolCatalog();
  const search = installedSearchProvider();

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-xl font-black text-slate-50">السياسة والأدوات</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          بوابة الأمان مستقلة تماماً عن المخطِّط والنموذج اللغوي: الخطة تقترح، والبوابة تقرر،
          والمالك وحده يعدّل السياسة. كل أداة تُنفَّذ عبر نفس البوابة ونفس سجل التدقيق.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <PolicyEditor
          initial={policy}
          provider={{ label: info.label, model: info.model, configured: info.configured }}
        />

        <div className="space-y-5">
          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
            <h2 className="text-sm font-bold text-slate-100">سلسلة التنفيذ</h2>
            <ol className="mt-3 space-y-2 text-[11px] leading-relaxed text-slate-300">
              {[
                "المالك يكتب الطلب بالعربية",
                "المخطِّط (محلي أو نموذج خارجي) ينتج خطة JSON",
                "محرك المهام ينفّذ خطوة واحدة في كل مرة",
                "بوابة الأمان تقيّم كل خطوة مقابل السياسة",
                "موافقة صريحة من المالك عند الحاجة",
                "الأداة تتحقق من النطاق مرة أخرى قبل التنفيذ",
                "التحقق من النتيجة وتسجيلها في سجل التدقيق",
              ].map((line, index) => (
                <li key={line} className="flex gap-2 rounded-xl bg-black/30 px-3 py-2">
                  <span className="font-mono text-emerald-300">{index + 1}</span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
            <h2 className="text-sm font-bold text-slate-100">المزوّدات</h2>
            <ul className="mt-3 space-y-2 text-[11px] text-slate-300">
              <li className="rounded-xl bg-black/30 px-3 py-2">
                النموذج اللغوي:{" "}
                <span className={info.configured ? "text-emerald-300" : "text-slate-500"}>
                  {info.configured ? `${info.label} · ${info.model}` : "غير مهيأ (المخطِّط المحلي يعمل)"}
                </span>
              </li>
              <li className="rounded-xl bg-black/30 px-3 py-2">
                بحث الإنترنت:{" "}
                <span className={search ? "text-emerald-300" : "text-slate-500"}>
                  {search ?? "غير مهيأ (أضف TAVILY_API_KEY أو BRAVE_SEARCH_API_KEY أو SERPER_API_KEY)"}
                </span>
              </li>
              <li className="rounded-xl bg-black/30 px-3 py-2">
                تنفيذ أوامر النظام: <span className="text-slate-500">غير مُنفَّذ في هذه النسخة</span>
              </li>
            </ul>
          </section>
        </div>
      </div>

      <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="text-sm font-bold text-slate-100">سجل الأدوات ({tools.length})</h2>
        <p className="mt-1 text-[11px] text-slate-400">
          كل أداة عقد واضح: مدخلات محددة، قسم سياسة، مستوى خطورة، وتحقق داخلي من النطاق. إضافة
          أداة جديدة لا تتطلب تعديل النواة — فقط تسجيلها في السجل.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="text-slate-400">
              <tr>
                <th className="px-3 py-2 font-medium">الأداة</th>
                <th className="px-3 py-2 font-medium">الوصف</th>
                <th className="px-3 py-2 font-medium">المدخلات</th>
                <th className="px-3 py-2 font-medium">قسم السياسة</th>
                <th className="px-3 py-2 font-medium">الخطورة</th>
              </tr>
            </thead>
            <tbody>
              {tools.map((tool) => (
                <tr key={tool.name} className="border-t border-white/5 align-top">
                  <td className="whitespace-nowrap px-3 py-3">
                    <code className="rounded-md bg-white/5 px-2 py-0.5 text-[11px] text-emerald-200">
                      {tool.name}
                    </code>
                    <p className="mt-1 text-[11px] text-slate-400">{tool.title}</p>
                  </td>
                  <td className="max-w-xs px-3 py-3 leading-relaxed text-slate-400">
                    {tool.description}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-[10px] text-slate-500" dir="ltr">
                    {tool.inputs.join(", ") || "—"}
                  </td>
                  <td className="px-3 py-3 text-slate-300">
                    {[tool.section, ...tool.alsoRequires]
                      .filter((name) => name !== "none")
                      .map(sectionLabel)
                      .join(" + ") || sectionLabel("none")}
                    {tool.requiresEnabled.length > 0 && (
                      <span className="mt-1 block text-[10px] text-slate-500">
                        يتطلب تفعيل: {tool.requiresEnabled.map(sectionLabel).join("، ")}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] ${RISK_STYLES[tool.risk] ?? ""}`}
                    >
                      {RISK_LABELS[tool.risk] ?? tool.risk}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
