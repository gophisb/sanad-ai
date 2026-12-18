import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import {
  PROJECT_ROOT,
  formatBytes,
  listWorkspaceFiles,
  resolveScopedPath,
  readScopedFile,
} from "@/lib/paths";
import { asRecord, asString, type ToolSpec } from "@/lib/types";

const MAX_EXCERPT = 6000;

export const workspaceList: ToolSpec = {
  name: "workspace.list",
  title: "جرد ملفات مساحة العمل",
  description: "يعرض قائمة ملفات مجلد workspace بأحجامها دون أي تعديل.",
  risk: "safe",
  section: "none",
  requiresEnabled: ["local_read"],
  inputs: [],
  retrySafety: "safe_retry",
  async run(_input, ctx) {
    if (!ctx.policy.local_read.enabled) {
      return { ok: false, summary: "القراءة المحلية معطّلة في السياسة.", error: "local_read disabled" };
    }
    const files = listWorkspaceFiles();
    if (files.length === 0) {
      return { ok: true, summary: "مساحة العمل فارغة حالياً.", data: { files: [] } };
    }
    const lines = files.map((file) => `- \`${file.path}\` (${formatBytes(file.bytes)})`);
    return {
      ok: true,
      summary: `تم العثور على ${files.length} ملفاً في مساحة العمل.`,
      data: {
        files,
        markdown: `| الملف | الحجم |\n| --- | --- |\n${files
          .map((file) => `| \`${file.path}\` | ${formatBytes(file.bytes)} |`)
          .join("\n")}`,
        preview: lines.join("\n"),
      },
    };
  },
};

export const fileRead: ToolSpec = {
  name: "file.read",
  title: "قراءة ملف محلي",
  description: "يقرأ ملفاً نصياً داخل المجلدات المسموحة في السياسة الأمنية.",
  risk: "sensitive",
  section: "local_read",
  inputs: ["path"],
  retrySafety: "safe_retry",
  async run(input, ctx) {
    const rel = asString(input.path);
    if (!ctx.policy.local_read.enabled) {
      return { ok: false, summary: "قراءة الملفات معطّلة في السياسة.", error: "local_read disabled" };
    }
    const scoped = resolveScopedPath(rel, ctx.policy.local_read.allowed_dirs);
    if (!scoped.ok) {
      return { ok: false, summary: `تم رفض قراءة \`${rel}\`.`, error: scoped.reason };
    }
    const limit = ctx.policy.local_read.max_bytes;
    let content = "";
    let fileSize = 0;
    let truncatedByPolicy = false;
    try {
      const loaded = readScopedFile(scoped.abs, limit, true);
      content = loaded.content;
      fileSize = loaded.size;
      truncatedByPolicy = loaded.truncated;
    } catch (error) {
      return {
        ok: false,
        summary: "فشلت قراءة الملف.",
        error: error instanceof Error ? error.message : "read failed",
      };
    }
    const lines = content.split("\n").length;
    const excerpt = content.length > MAX_EXCERPT ? `${content.slice(0, MAX_EXCERPT)}\n…` : content;
    return {
      ok: true,
      summary: `تمت قراءة \`${scoped.rel}\` (${lines} سطر، ${formatBytes(fileSize)}).`,
      data: {
        path: scoped.rel,
        bytes: fileSize,
        lines,
        truncated: truncatedByPolicy,
        excerpt,
        markdown: `**مقتطف من \`${scoped.rel}\`**\n\n\`\`\`\n${excerpt.slice(0, 1200)}\n\`\`\``,
      },
    };
  },
};

export const fileWrite: ToolSpec = {
  name: "file.write",
  title: "كتابة ملف داخل النطاق",
  description: "يكتب ملفاً نصياً داخل مجلدات الكتابة المسموحة (workspace/outputs).",
  risk: "sensitive",
  section: "file_write",
  inputs: ["path", "content"],
  retrySafety: "reconcile_first",
  async reconcile(input, ctx) {
    const rel = asString(input.path);
    const content = asString(input.content);
    const scoped = resolveScopedPath(rel, ctx.policy.file_write.allowed_dirs);
    if (!scoped.ok) {
      return { ok: false, summary: "تعذّر التحقق من أثر الكتابة ضمن النطاق الحالي؛ لم تُكرر العملية.", error: scoped.reason };
    }
    if (typeof fs.constants.O_NOFOLLOW !== "number") {
      return { ok: false, summary: "لا تتوفر آلية فتح تمنع اتباع الرابط الرمزي؛ أُوقفت الاستعادة بأمان.", error: "O_NOFOLLOW unavailable" };
    }
    let handle: number;
    try {
      handle = fs.openSync(scoped.abs, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      return { ok: false, summary: "تعذّر فتح الملف السابق بأمان؛ أُوقفت الإعادة.", error: "file reconciliation open failed" };
    }
    try {
      const stat = fs.fstatSync(handle);
      if (!stat.isFile()) {
        return { ok: false, summary: "المسار الموجود ليس ملفاً عادياً؛ أُوقفت الإعادة دون تعديل.", error: "existing target is not a regular file" };
      }
      const actual = fs.readFileSync(handle);
      const expectedHash = crypto.createHash("sha256").update(content, "utf8").digest("hex");
      const actualHash = crypto.createHash("sha256").update(actual).digest("hex");
      if (actualHash !== expectedHash) {
        return { ok: false, summary: "الملف موجود لكن محتواه لا يطابق الفعل المطلوب؛ لم تتم الكتابة فوقه. يلزم تدخل المالك.", error: "file reconciliation conflict" };
      }
      return {
        ok: true,
        summary: `تمت مطابقة الملف \`${scoped.rel}\` مع المحتوى المطلوب؛ لم تُكرر الكتابة.`,
        data: { path: scoped.rel, bytes: actual.byteLength, lines: content.split("\n").length, sha256: actualHash },
      };
    } catch {
      return { ok: false, summary: "تعذّرت قراءة الملف للتحقق من أثر الكتابة؛ أُوقفت الإعادة.", error: "file reconciliation read failed" };
    } finally {
      fs.closeSync(handle);
    }
  },
  prepareInput(input, ctx) {
    let content = asString(input.content);
    if (content.trim().length === 0) {
      const report = [...ctx.previous].reverse().find(
        (item) => typeof item.data?.markdown === "string" && item.data.markdown.trim().length > 0,
      );
      content = asString(report?.data?.markdown);
    }
    if (content.trim().length === 0) {
      return { ok: false, error: "لا يوجد محتوى محدد أو تقرير سابق صالح للكتابة." };
    }
    return { ok: true, input: { ...input, content } };
  },
  async run(input, ctx) {
    const rel = asString(input.path);
    if (!ctx.policy.file_write.enabled) {
      return { ok: false, summary: "كتابة الملفات معطّلة في السياسة.", error: "file_write disabled" };
    }
    const scoped = resolveScopedPath(rel, ctx.policy.file_write.allowed_dirs);
    if (!scoped.ok) {
      return { ok: false, summary: `تم رفض الكتابة في \`${rel}\`.`, error: scoped.reason };
    }

    const content = asString(input.content);
    if (content.trim().length === 0) {
      return { ok: false, summary: "لا يوجد محتوى للكتابة.", error: "prepared content missing" };
    }
    if (Buffer.byteLength(content, "utf8") > ctx.policy.file_write.max_bytes) {
      return { ok: false, summary: "المحتوى يتجاوز الحد الأقصى المسموح.", error: "content too large" };
    }

    try {
      fs.mkdirSync(path.dirname(scoped.abs), { recursive: true });
      const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC |
        (fs.constants.O_NOFOLLOW ?? 0) | (ctx.executionAttempt > 1 ? fs.constants.O_EXCL : 0);
      const handle = fs.openSync(scoped.abs, flags, 0o600);
      try {
        fs.fchmodSync(handle, 0o600);
        fs.writeFileSync(handle, content, { encoding: "utf8" });
        fs.fsyncSync(handle);
      } finally {
        fs.closeSync(handle);
      }
    } catch (error) {
      return {
        ok: false,
        summary: "فشلت كتابة الملف.",
        error: error instanceof Error ? error.message : "write failed",
      };
    }
    const bytes = Buffer.byteLength(content, "utf8");
    const sha256 = crypto.createHash("sha256").update(content, "utf8").digest("hex");
    return {
      ok: true,
      summary: `تم حفظ الملف \`${scoped.rel}\` (${formatBytes(bytes)}).`,
      data: { path: scoped.rel, bytes, lines: content.split("\n").length, sha256 },
    };
  },
  requiresVerification: true,
  async verify(_input, ctx, result) {
    const data = asRecord(result.data);
    const rel = asString(data.path);
    const expectedHash = asString(data.sha256);
    if (!rel || !expectedHash) {
      return { ok: false, summary: "مخرجات الكتابة لا تتضمن مساراً وبصمة تحقق." };
    }
    const scoped = resolveScopedPath(rel, ctx.policy.file_write.allowed_dirs);
    if (!scoped.ok) {
      return { ok: false, summary: "تعذّر إعادة حل مسار الملف ضمن نطاق الكتابة." };
    }
    try {
      const actualHash = crypto.createHash("sha256").update(fs.readFileSync(scoped.abs)).digest("hex");
      return {
        ok: actualHash === expectedHash,
        summary: actualHash === expectedHash ? "تمت مطابقة الملف المحفوظ مع بصمة المحتوى." : "محتوى الملف لا يطابق البصمة المسجلة.",
        evidence: { path: scoped.rel, expectedHash, actualHash },
      };
    } catch {
      return { ok: false, summary: "تعذّرت قراءة الملف بعد الكتابة للتحقق من حفظه." };
    }
  },
};

const AUDIT_ROOT_FILES = [
  "README.md",
  "LICENSE",
  "package.json",
  "next.config.ts",
  "drizzle.config.json",
];
const TEXT_EXT = new Set([
  ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".md", ".css",
  ".csv", ".txt", ".html", ".sql", ".yml", ".yaml",
]);
const SKIP = new Set(["node_modules", ".next", ".git", "dist", "build"]);

type AreaStat = { area: string; files: number; lines: number; bytes: number };

function countLines(abs: string): number {
  try {
    return fs.readFileSync(abs, "utf8").split("\n").length;
  } catch {
    return 0;
  }
}

/**
 * project.audit — METADATA ONLY (file counts, line counts, sizes); never returns
 * file contents. Scans only `project_inspect.allowed_dirs` (each validated by
 * resolveScopedPath), never follows symlinks, and checks a fixed allowlist of
 * root files for existence + line count (R-05).
 */
export const projectAudit: ToolSpec = {
  name: "project.audit",
  title: "تدقيق هندسي للمشروع",
  description:
    "يجرد بيانات وصفية فقط (عدد الملفات والأسطر والأحجام) داخل مجلدات فحص المشروع المسموحة، دون عرض أي محتوى.",
  risk: "sensitive",
  section: "project_inspect",
  alsoRequires: ["local_read"],
  inputs: [],
  retrySafety: "safe_retry",
  async run(_input, ctx) {
    if (!ctx.policy.local_read.enabled || !ctx.policy.project_inspect.enabled) {
      return {
        ok: false,
        summary: "فحص بنية المشروع معطّل في السياسة.",
        error: "project_inspect/local_read disabled",
      };
    }
    const allowedDirs = ctx.policy.project_inspect.allowed_dirs;
    const areas: AreaStat[] = [];
    const skipped: string[] = [];
    const largest: { path: string; lines: number }[] = [];
    let totalFiles = 0;
    let totalLines = 0;

    for (const dir of allowedDirs) {
      const scoped = resolveScopedPath(dir, allowedDirs);
      if (!scoped.ok) {
        skipped.push(`${dir}: ${scoped.reason}`);
        continue;
      }
      let rootStat: fs.Stats;
      try {
        rootStat = fs.lstatSync(scoped.abs);
      } catch {
        continue;
      }
      if (!rootStat.isDirectory()) continue;

      let files = 0;
      let lines = 0;
      let bytes = 0;
      const stack = [scoped.abs];
      while (stack.length > 0) {
        const current = stack.pop() as string;
        let entries: fs.Dirent[] = [];
        try {
          entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const entry of entries) {
          if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
          const abs = path.join(current, entry.name);
          if (entry.isDirectory()) {
            if (!SKIP.has(entry.name)) stack.push(abs);
            continue;
          }
          if (!entry.isFile()) continue;
          if (!TEXT_EXT.has(path.extname(entry.name).toLowerCase())) continue;
          let stat: fs.Stats;
          try {
            stat = fs.lstatSync(abs);
          } catch {
            continue;
          }
          if (stat.size > 400_000) continue;
          const count = countLines(abs);
          files += 1;
          bytes += stat.size;
          lines += count;
          totalFiles += 1;
          totalLines += count;
          largest.push({ path: path.relative(PROJECT_ROOT, abs), lines: count });
        }
      }
      areas.push({ area: scoped.rel, files, lines, bytes });
    }

    const rootFiles = AUDIT_ROOT_FILES.map((rel) => {
      const abs = path.join(PROJECT_ROOT, rel);
      let exists = false;
      let lines = 0;
      try {
        exists = fs.lstatSync(abs).isFile();
        if (exists) lines = countLines(abs);
      } catch {
        exists = false;
      }
      return { path: rel, lines, exists };
    });
    largest.sort((a, b) => b.lines - a.lines);
    const top = largest.slice(0, 12);

    const markdown = [
      "| المجال | الملفات | الأسطر | الحجم |",
      "| --- | --- | --- | --- |",
      ...areas.map(
        (area) =>
          `| \`${area.area}\` | ${area.files} | ${area.lines} | ${formatBytes(area.bytes)} |`,
      ),
      `| **الإجمالي** | **${totalFiles}** | **${totalLines}** | — |`,
      "",
      "**أكبر الملفات النصية:**",
      "",
      ...top.map((item) => `- \`${item.path}\` — ${item.lines} سطر`),
      "",
      "**ملفات الجذر الأساسية (وجود + عدد أسطر فقط):**",
      "",
      ...rootFiles.map(
        (item) =>
          `- ${item.exists ? "✅" : "❌"} \`${item.path}\`${item.exists ? ` (${item.lines} سطر)` : " — غير موجود"}`,
      ),
      ...(skipped.length > 0 ? ["", "**مجلدات رُفضت:**", "", ...skipped.map((s) => `- ${s}`)] : []),
    ].join("\n");

    return {
      ok: true,
      summary: `تم جرد ${totalFiles} ملفاً نصياً بإجمالي ${totalLines} سطر في ${areas.length} مجالات (بيانات وصفية فقط).`,
      data: {
        markdown,
        totals: { files: totalFiles, lines: totalLines, areas },
        rootFiles,
        largest: top,
        skipped,
      },
    };
  },
};
