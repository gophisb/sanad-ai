import fs from "node:fs";
import { normalizeArabic } from "@/lib/arabic";
import { formatBytes, resolveScopedPath } from "@/lib/paths";
import { parseCsv, parseJsonTable, parseNumber } from "@/lib/tools/data";
import { asString, type ToolSpec } from "@/lib/types";

/** Arabic category words → typical column names. */
const GROUP_SYNONYMS: Record<string, string[]> = {
  منطقه: ["region", "area", "zone", "city"],
  مناطق: ["region", "area", "zone", "city"],
  مدينه: ["city", "region"],
  مدن: ["city", "region"],
  منتج: ["product", "item", "sku"],
  منتجات: ["product", "item", "sku"],
  حاله: ["status", "state"],
  حالات: ["status", "state"],
  فريق: ["team", "department"],
  فرق: ["team", "department"],
  قسم: ["department", "team"],
  دور: ["role", "title"],
  وظيفه: ["role", "title"],
  عميل: ["customer", "client"],
};

const METRIC_SYNONYMS: Record<string, string[]> = {
  مبيعات: ["revenue", "sales", "amount", "total"],
  ايرادات: ["revenue", "amount", "total"],
  ايراد: ["revenue", "amount", "total"],
  دخل: ["revenue", "income", "amount"],
  كميه: ["quantity", "qty", "count"],
  كميات: ["quantity", "qty", "count"],
  سعر: ["unit_price", "price"],
  اسعار: ["unit_price", "price"],
};

function stripArticle(word: string): string {
  const normalized = normalizeArabic(word);
  return normalized.length > 4 && normalized.startsWith("ال") ? normalized.slice(2) : normalized;
}

function resolveColumn(hint: string, columns: string[], synonyms: Record<string, string[]>): string | null {
  const key = stripArticle(hint);
  if (key.length === 0) return null;
  const exact = columns.find(
    (column) => normalizeArabic(column) === key || column.toLowerCase() === hint.trim().toLowerCase(),
  );
  if (exact) return exact;
  const candidates = synonyms[key] ?? [];
  return columns.find((column) => candidates.includes(column.toLowerCase())) ?? null;
}

const fmt = (value: number) =>
  Number.isInteger(value) ? value.toLocaleString("en-US") : value.toFixed(2);

/** data.compare — group-by aggregation over a CSV/JSON file inside the read scope. */
export const dataCompare: ToolSpec = {
  name: "data.compare",
  title: "مقارنة البيانات حسب فئة",
  description:
    "يجمع ملف CSV/JSON حسب حقل فئوي (المنطقة، المنتج، الحالة، الفريق…) ويقارن العدد والمجموع والمتوسط والنسبة لكل فئة.",
  risk: "sensitive",
  section: "data_analysis",
  alsoRequires: ["local_read"],
  inputs: ["path", "groupBy", "metric"],
  retrySafety: "safe_retry",
  async run(input, ctx) {
    if (!ctx.policy.data_analysis.enabled || !ctx.policy.local_read.enabled) {
      return {
        ok: false,
        summary: "تحليل البيانات أو القراءة المحلية معطّلة في السياسة.",
        error: "data_analysis/local_read disabled",
      };
    }
    const rel = asString(input.path);
    const scoped = resolveScopedPath(rel, ctx.policy.local_read.allowed_dirs);
    if (!scoped.ok) return { ok: false, summary: `تم رفض قراءة \`${rel}\`.`, error: scoped.reason };

    let text = "";
    try {
      if (fs.statSync(scoped.abs).size > ctx.policy.local_read.max_bytes) {
        return {
          ok: false,
          summary: `الملف \`${scoped.rel}\` يتجاوز حد القراءة المسموح.`,
          error: "file exceeds local_read.max_bytes",
        };
      }
      text = fs.readFileSync(scoped.abs, "utf8");
    } catch (error) {
      return {
        ok: false,
        summary: `تعذّر فتح \`${scoped.rel}\`.`,
        error: error instanceof Error ? error.message : "read failed",
      };
    }

    let table: { columns: string[]; rows: Record<string, string>[] };
    try {
      table = scoped.rel.toLowerCase().endsWith(".json") ? parseJsonTable(text) : parseCsv(text);
    } catch (error) {
      return {
        ok: false,
        summary: "تعذّر تحليل بنية الملف.",
        error: error instanceof Error ? error.message : "parse failed",
      };
    }
    if (table.rows.length === 0) {
      return { ok: false, summary: "الملف لا يحتوي على صفوف.", error: "empty dataset" };
    }

    const valuesOf = (column: string) =>
      table.rows.map((row) => (row[column] ?? "").trim()).filter((value) => value.length > 0);
    const numeric = table.columns.filter((column) => {
      const values = valuesOf(column);
      const parsed = values.filter((value) => parseNumber(value) !== null);
      return values.length > 0 && parsed.length >= Math.ceil(values.length * 0.7);
    });
    const categorical = table.columns
      .filter((column) => !numeric.includes(column))
      .map((column) => ({ column, distinct: new Set(valuesOf(column)).size }))
      .filter((entry) => entry.distinct >= 2 && entry.distinct <= 20)
      .sort((a, b) => a.distinct - b.distinct);

    const groupBy =
      resolveColumn(asString(input.groupBy), table.columns, GROUP_SYNONYMS) ??
      (categorical.find((entry) => entry.distinct >= 3) ?? categorical[0])?.column ??
      null;
    if (!groupBy) {
      return { ok: false, summary: "لا يوجد حقل فئوي مناسب للمقارنة في هذا الملف.", error: "no categorical column" };
    }

    const totals = new Map(
      numeric.map((column) => [
        column,
        table.rows.reduce((sum, row) => sum + (parseNumber(row[column] ?? "") ?? 0), 0),
      ]),
    );
    const metric =
      resolveColumn(asString(input.metric), numeric, METRIC_SYNONYMS) ??
      [...numeric].sort((a, b) => (totals.get(b) ?? 0) - (totals.get(a) ?? 0))[0] ??
      null;

    const buckets = new Map<string, { count: number; sum: number }>();
    for (const row of table.rows) {
      const key = (row[groupBy] ?? "").trim() || "(فارغ)";
      const bucket = buckets.get(key) ?? { count: 0, sum: 0 };
      bucket.count += 1;
      if (metric) bucket.sum += parseNumber(row[metric] ?? "") ?? 0;
      buckets.set(key, bucket);
    }
    const grand = [...buckets.values()].reduce((sum, b) => sum + (metric ? b.sum : b.count), 0);
    const groups = [...buckets.entries()]
      .map(([name, bucket]) => {
        const value = metric ? bucket.sum : bucket.count;
        return {
          name,
          count: bucket.count,
          value,
          avg: metric ? bucket.sum / bucket.count : 1,
          share: grand > 0 ? (value / grand) * 100 : 0,
        };
      })
      .sort((a, b) => b.value - a.value);

    const top = groups[0];
    const bottom = groups[groups.length - 1];
    const highlights = [`الأعلى: «${top.name}» بنسبة ${top.share.toFixed(1)}%.`];
    if (groups.length > 1) {
      highlights.push(`الأدنى: «${bottom.name}» بنسبة ${bottom.share.toFixed(1)}%.`);
      if (bottom.value > 0) {
        highlights.push(`الفارق بين الأعلى والأدنى: ${(top.value / bottom.value).toFixed(2)}×.`);
      }
    }

    const markdown = [
      `**مقارنة \`${scoped.rel}\` حسب \`${groupBy}\`${metric ? ` على \`${metric}\`` : " (بعدد الصفوف)"}** — ${table.rows.length} صف · ${formatBytes(text.length)}`,
      "",
      `| ${groupBy} | العدد | ${metric ? "المجموع" : "الصفوف"} | ${metric ? "المتوسط" : "—"} | النسبة |`,
      "| --- | --- | --- | --- | --- |",
      ...groups.map(
        (group) =>
          `| ${group.name} | ${group.count} | ${fmt(group.value)} | ${metric ? fmt(group.avg) : "—"} | ${group.share.toFixed(1)}% |`,
      ),
      "",
      "**ملاحظات:**",
      "",
      ...highlights.map((line) => `- ${line}`),
    ].join("\n");

    return {
      ok: true,
      summary: `قورنت ${groups.length} فئات في \`${groupBy}\`${metric ? ` على \`${metric}\`` : ""}؛ الأعلى «${top.name}» (${top.share.toFixed(1)}%).`,
      data: { path: scoped.rel, groupBy, metric, groups, highlights, markdown },
    };
  },
};
