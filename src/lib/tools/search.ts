import fs from "node:fs";
import path from "node:path";
import { normalizeArabic, searchTokens } from "@/lib/arabic";
import { PROJECT_ROOT, normalizeRel, resolveScopedPath } from "@/lib/paths";
import { asNumber, asString, type ToolSpec } from "@/lib/types";

const SEARCHABLE = new Set([".md", ".txt", ".csv", ".json"]);
const MAX_FILES = 200;

/** file.search — content search limited to local_read.allowed_dirs (no symlinks, size-capped). */
export const fileSearch: ToolSpec = {
  name: "file.search",
  title: "بحث داخل الملفات المحلية",
  description:
    "يبحث عن عبارة داخل ملفات النص في المجلدات المسموحة للقراءة، ويعرض الأسطر المطابقة مع أرقامها.",
  risk: "sensitive",
  section: "local_read",
  inputs: ["query", "limit"],
  retrySafety: "safe_retry",
  async run(input, ctx) {
    if (!ctx.policy.local_read.enabled) {
      return { ok: false, summary: "القراءة المحلية معطّلة في السياسة.", error: "local_read disabled" };
    }
    const query = asString(input.query).trim();
    const tokens = searchTokens(query);
    if (tokens.length === 0) {
      return { ok: false, summary: "عبارة البحث فارغة.", error: "empty query" };
    }
    const limit = Math.min(Math.max(asNumber(input.limit, 30), 1), 100);
    const allowed = ctx.policy.local_read.allowed_dirs;
    let realRoot = PROJECT_ROOT;
    try {
      realRoot = fs.realpathSync(PROJECT_ROOT);
    } catch {
      realRoot = PROJECT_ROOT;
    }

    const matches: { path: string; line: number; text: string }[] = [];
    let scanned = 0;
    for (const dir of allowed) {
      const scoped = resolveScopedPath(dir, allowed);
      if (!scoped.ok) continue;
      const stack = [scoped.abs];
      while (stack.length > 0 && scanned < MAX_FILES && matches.length < limit) {
        const current = stack.pop() as string;
        let entries: fs.Dirent[] = [];
        try {
          entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (scanned >= MAX_FILES || matches.length >= limit) break;
          if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
          const abs = path.join(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(abs);
            continue;
          }
          if (!entry.isFile() || !SEARCHABLE.has(path.extname(entry.name).toLowerCase())) continue;
          let size = 0;
          try {
            size = fs.lstatSync(abs).size;
          } catch {
            continue;
          }
          if (size > ctx.policy.local_read.max_bytes) continue;
          scanned += 1;
          let text = "";
          try {
            text = fs.readFileSync(abs, "utf8");
          } catch {
            continue;
          }
          const rel = normalizeRel(path.relative(realRoot, abs));
          const lines = text.split("\n");
          for (let index = 0; index < lines.length && matches.length < limit; index += 1) {
            const normalized = normalizeArabic(lines[index]);
            if (tokens.every((token) => normalized.includes(token))) {
              matches.push({ path: rel, line: index + 1, text: lines[index].trim().slice(0, 160) });
            }
          }
        }
      }
    }

    const files = new Set(matches.map((match) => match.path));
    const markdown =
      matches.length === 0
        ? `لا نتائج لـ «${query}» (فُحص ${scanned} ملفاً).`
        : [
            `**نتائج البحث عن «${query}»** — ${matches.length} سطر في ${files.size} ملف (فُحص ${scanned} ملفاً)`,
            "",
            "| الملف | السطر | النص |",
            "| --- | --- | --- |",
            ...matches.map(
              (match) => `| \`${match.path}\` | ${match.line} | ${match.text.replace(/\|/g, "\\|")} |`,
            ),
          ].join("\n");

    return {
      ok: true,
      summary:
        matches.length === 0
          ? `لا نتائج لـ «${query}» (فُحص ${scanned} ملفاً).`
          : `وُجدت ${matches.length} نتيجة لـ «${query}» في ${files.size} ملف.`,
      data: { query, matches, scanned, markdown },
    };
  },
};
