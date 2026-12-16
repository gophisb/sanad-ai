import fs from "node:fs";
import { resolveScopedPath, formatBytes } from "@/lib/paths";
import { normalizeArabic, searchTokens } from "@/lib/arabic";
import { asNumber, asString, type ToolSpec } from "@/lib/types";

type Row = Record<string, string>;
type ColumnStat = {
  name: string;
  type: "number" | "date" | "text";
  filled: number;
  missing: number;
  distinct: number;
  sum?: number;
  avg?: number;
  min?: number;
  max?: number;
  top?: { value: string; count: number }[];
};

export function parseCsv(text: string): { columns: string[]; rows: Row[] } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { columns: [], rows: [] };
  const first = lines[0];
  const delimiter = [",", ";", "\t", "|"]
    .map((candidate) => ({ candidate, count: first.split(candidate).length }))
    .sort((a, b) => b.count - a.count)[0].candidate;

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (char === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          quoted = !quoted;
        }
      } else if (char === delimiter && !quoted) {
        out.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
    out.push(current.trim());
    return out;
  };

  const columns = splitLine(lines[0]).map((name, index) => name || `عمود_${index + 1}`);
  const rows: Row[] = [];
  for (const line of lines.slice(1, 4001)) {
    const cells = splitLine(line);
    if (cells.every((cell) => cell.length === 0)) continue;
    const row: Row = {};
    columns.forEach((column, index) => {
      row[column] = cells[index] ?? "";
    });
    rows.push(row);
  }
  return { columns, rows };
}

export function parseJsonTable(text: string): { columns: string[]; rows: Row[] } {
  const parsed: unknown = JSON.parse(text);
  let records: Record<string, unknown>[] = [];

  if (Array.isArray(parsed)) {
    records = parsed.map((item) =>
      typeof item === "object" && item !== null && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : { value: item },
    );
  } else if (parsed && typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    const arrayKey = Object.keys(obj).find((key) => Array.isArray(obj[key]));
    if (arrayKey) {
      records = (obj[arrayKey] as unknown[]).map((item) =>
        typeof item === "object" && item !== null && !Array.isArray(item)
          ? (item as Record<string, unknown>)
          : { value: item },
      );
    } else {
      records = [obj];
    }
  }

  const columnSet = new Set<string>();
  for (const record of records.slice(0, 500)) {
    Object.keys(record).forEach((key) => columnSet.add(key));
  }
  const columns = Array.from(columnSet).slice(0, 40);
  const rows: Row[] = records.slice(0, 4000).map((record) => {
    const row: Row = {};
    for (const column of columns) {
      const value = record[column];
      row[column] =
        typeof value === "string"
          ? value
          : value === null || value === undefined
            ? ""
            : JSON.stringify(value).slice(0, 200);
    }
    return row;
  });
  return { columns, rows };
}

function isDateLike(value: string): boolean {
  if (!/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(value.trim())) return false;
  return !Number.isNaN(Date.parse(value.trim()));
}

export function parseNumber(value: string): number | null {
  const cleaned = value.replace(/[٬,\s]/g, "").replace(/[٠-٩]/g, (digit) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)),
  );
  if (cleaned.length === 0) return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function analyzeColumns(columns: string[], rows: Row[]): ColumnStat[] {
  return columns.map((name) => {
    const values = rows.map((row) => (row[name] ?? "").trim());
    const filled = values.filter((value) => value.length > 0);
    const numbers = filled.map(parseNumber).filter((value): value is number => value !== null);
    const dates = filled.filter(isDateLike);
    const counts = new Map<string, number>();
    for (const value of filled) counts.set(value, (counts.get(value) ?? 0) + 1);
    const top = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([value, count]) => ({ value: value.slice(0, 60), count }));

    const type: ColumnStat["type"] =
      numbers.length >= Math.max(1, Math.floor(filled.length * 0.7))
        ? "number"
        : dates.length >= Math.max(1, Math.floor(filled.length * 0.7))
          ? "date"
          : "text";

    const stat: ColumnStat = {
      name,
      type,
      filled: filled.length,
      missing: values.length - filled.length,
      distinct: counts.size,
      top: type === "text" ? top : undefined,
    };
    if (type === "number" && numbers.length > 0) {
      stat.sum = numbers.reduce((total, value) => total + value, 0);
      stat.avg = stat.sum / numbers.length;
      stat.min = Math.min(...numbers);
      stat.max = Math.max(...numbers);
    }
    return stat;
  });
}

const fmt = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(2);

function buildMarkdown(
  rel: string,
  columns: string[],
  rows: Row[],
  stats: ColumnStat[],
  kind: string,
): string {
  const table = [
    "| الحقل | النوع | قيم موجودة | مفقودة | قيم مختلفة | ملاحظات |",
    "| --- | --- | --- | --- | --- | --- |",
    ...stats.map((stat) => {
      let note = "";
      if (stat.type === "number" && stat.sum !== undefined) {
        note = `مجموع ${fmt(stat.sum)} · متوسط ${fmt(stat.avg ?? 0)} · من ${fmt(stat.min ?? 0)} إلى ${fmt(stat.max ?? 0)}`;
      } else if (stat.top && stat.top.length > 0) {
        note = `الأكثر تكراراً: ${stat.top[0].value} (${stat.top[0].count})`;
      }
      return `| \`${stat.name}\` | ${stat.type === "number" ? "رقمي" : stat.type === "date" ? "تاريخ" : "نصي"} | ${stat.filled} | ${stat.missing} | ${stat.distinct} | ${note} |`;
    }),
  ].join("\n");

  const previewColumns = columns.slice(0, 6);
  const preview = [
    `| ${previewColumns.join(" | ")} |`,
    `| ${previewColumns.map(() => "---").join(" | ")} |`,
    ...rows.slice(0, 5).map((row) => `| ${previewColumns.map((c) => (row[c] ?? "").slice(0, 24)).join(" | ")} |`),
  ].join("\n");

  return [
    `**ملف البيانات:** \`${rel}\` — ${kind} · ${rows.length} صف · ${columns.length} حقل`,
    "",
    table,
    "",
    "**عيّنة من الصفوف:**",
    "",
    preview,
  ].join("\n");
}

export const dataAnalyze: ToolSpec = {
  name: "data.analyze",
  title: "تحليل بيانات محلية",
  description: "يحلل ملف CSV أو JSON داخل النطاق المسموح ويستخرج إحصاءات وأهم الأنماط.",
  risk: "sensitive",
  section: "data_analysis",
  alsoRequires: ["local_read"],
  inputs: ["path"],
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
    if (!scoped.ok) {
      return { ok: false, summary: `تم رفض تحليل \`${rel}\`.`, error: scoped.reason };
    }
    let text = "";
    try {
      if (fs.statSync(scoped.abs).size > ctx.policy.local_read.max_bytes) {
        return {
          ok: false,
          summary: `الملف \`${scoped.rel}\` يتجاوز حد القراءة المسموح في السياسة.`,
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

    const lower = scoped.rel.toLowerCase();
    let parsed: { columns: string[]; rows: Row[] };
    let kind = "CSV";
    try {
      if (lower.endsWith(".json")) {
        parsed = parseJsonTable(text);
        kind = "JSON";
      } else {
        parsed = parseCsv(text);
      }
    } catch (error) {
      return {
        ok: false,
        summary: `تعذّر تحليل بنية \`${scoped.rel}\`.`,
        error: error instanceof Error ? error.message : "parse failed",
      };
    }

    if (parsed.rows.length === 0) {
      return { ok: false, summary: "الملف لا يحتوي على صفوف قابلة للتحليل.", error: "empty dataset" };
    }

    const stats = analyzeColumns(parsed.columns, parsed.rows);
    const numericColumns = stats.filter((stat) => stat.type === "number");
    const highlights: string[] = [];
    if (numericColumns.length > 0) {
      const biggest = numericColumns.reduce((best, stat) =>
        (stat.max ?? 0) > (best.max ?? 0) ? stat : best,
      );
      highlights.push(
        `أكبر قيمة في الحقل الرقمي \`${biggest.name}\` هي ${fmt(biggest.max ?? 0)} (متوسط ${fmt(biggest.avg ?? 0)}).`,
      );
    }
    const busiest = [...stats].sort((a, b) => b.distinct - a.distinct)[0];
    if (busiest) {
      highlights.push(`الحقل \`${busiest.name}\` يحمل أعلى تنوع: ${busiest.distinct} قيمة مختلفة.`);
    }
    const sparse = stats.filter((stat) => stat.missing > 0);
    if (sparse.length > 0) {
      highlights.push(`حقول بها قيم ناقصة: ${sparse.map((stat) => `\`${stat.name}\``).join("، ")}.`);
    }

    const markdown = `${buildMarkdown(scoped.rel, parsed.columns, parsed.rows, stats, kind)}\n\n**ملاحظات مستخرجة:**\n\n${highlights
      .map((line) => `- ${line}`)
      .join("\n")}`;

    return {
      ok: true,
      summary: `تم تحليل \`${scoped.rel}\`: ${parsed.rows.length} صف و${parsed.columns.length} حقل (${formatBytes(text.length)}).`,
      data: {
        path: scoped.rel,
        rows: parsed.rows.length,
        columns: parsed.columns,
        stats,
        highlights,
        markdown,
      },
    };
  },
};

type MailMessage = {
  from?: string;
  to?: string;
  subject?: string;
  date?: string;
  body?: string;
  labels?: string[];
  [key: string]: unknown;
};

const MAIL_FILE = "workspace/emails.json";

export const mailRead: ToolSpec = {
  name: "mail.read",
  title: "قراءة صندوق بريد محلي",
  description:
    "يقرأ ملف رسائل محلي (بيانات تجريبية) ويعرض الرسائل المطابقة لعبارة بحث. لا يتصل بأي حساب بريد حقيقي.",
  risk: "sensitive",
  section: "local_read",
  inputs: ["query", "limit"],
  async run(input, ctx) {
    if (!ctx.policy.local_read.enabled) {
      return { ok: false, summary: "القراءة المحلية معطّلة في السياسة.", error: "local_read disabled" };
    }
    const rel = asString(input.path, MAIL_FILE);
    const scoped = resolveScopedPath(rel, ctx.policy.local_read.allowed_dirs);
    if (!scoped.ok) {
      return { ok: false, summary: "تم رفض قراءة صندوق البريد.", error: scoped.reason };
    }
    let messages: MailMessage[] = [];
    try {
      const stat = fs.statSync(scoped.abs);
      if (!stat.isFile()) {
        return { ok: false, summary: "مسار البريد المحلي ليس ملفاً.", error: "not a file" };
      }
      if (stat.size > ctx.policy.local_read.max_bytes) {
        return {
          ok: false,
          summary: "ملف البريد المحلي يتجاوز حد القراءة المسموح في السياسة.",
          error: "file exceeds local_read.max_bytes",
        };
      }
      const parsed: unknown = JSON.parse(fs.readFileSync(scoped.abs, "utf8"));
      if (Array.isArray(parsed)) {
        messages = parsed as MailMessage[];
      } else if (parsed && typeof parsed === "object") {
        const container = parsed as Record<string, unknown>;
        const key = Object.keys(container).find((name) => Array.isArray(container[name]));
        messages = key ? (container[key] as MailMessage[]) : [];
      }
    } catch (error) {
      return {
        ok: false,
        summary: "تعذّرت قراءة ملف الرسائل المحلي.",
        error: error instanceof Error ? error.message : "read failed",
      };
    }
    if (messages.length === 0) {
      return { ok: false, summary: "لا توجد رسائل في الملف المحلي.", error: "no messages" };
    }

    const query = asString(input.query);
    const limit = Math.min(Math.max(asNumber(input.limit, 20), 1), 50);
    const tokens = searchTokens(query);
    const filtered =
      tokens.length > 0
        ? messages.filter((message) => {
            const haystack = normalizeArabic(
              `${message.from ?? ""} ${message.subject ?? ""} ${message.body ?? ""} ${(message.labels ?? []).join(" ")}`,
            );
            return tokens.every((token) => haystack.includes(token));
          })
        : messages;
    const selected = filtered.slice(0, limit);

    const senderCounts = new Map<string, number>();
    for (const message of messages) {
      const sender = (message.from ?? "غير معروف").replace(/<.*>/, "").trim();
      senderCounts.set(sender, (senderCounts.get(sender) ?? 0) + 1);
    }
    const topSenders = Array.from(senderCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([sender, count]) => ({ sender, count }));

    const markdown = [
      `**صندوق البريد المحلي:** \`${scoped.rel}\` · ${messages.length} رسالة${query ? ` · البحث: «${query}» أعاد ${filtered.length} نتيجة` : ""}`,
      "",
      ...selected.map(
        (message, index) =>
          `${index + 1}. **${message.subject ?? "بدون عنوان"}** — ${message.from ?? "مرسل غير معروف"}${message.date ? ` · ${message.date}` : ""}${message.labels?.length ? ` · [${message.labels.join(", ")}]` : ""}`,
      ),
    ].join("\n");

    return {
      ok: true,
      summary: query
        ? `تمت قراءة ${messages.length} رسالة، و${filtered.length} منها تطابق «${query}».`
        : `تمت قراءة ${messages.length} رسالة من الصندوق المحلي.`,
      data: {
        path: scoped.rel,
        total: messages.length,
        matched: filtered.length,
        messages: selected.map((message) => ({
          from: message.from ?? "",
          subject: message.subject ?? "",
          date: message.date ?? "",
          labels: message.labels ?? [],
          excerpt: (message.body ?? "").slice(0, 400),
        })),
        topSenders,
        markdown,
      },
    };
  },
};
