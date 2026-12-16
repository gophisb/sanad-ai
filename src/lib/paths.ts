import fs from "node:fs";
import path from "node:path";
import { asRecord, asStringArray } from "@/lib/types";

/**
 * All file access in COMMANDER AI is scoped to the project root and further
 * restricted by the security policy. Paths are always expressed relative to
 * the project root (e.g. "workspace/emails.json").
 */
function resolveProjectRoot(): { root: string; source: "env" | "cwd" } {
  const configured = (process.env.COMMANDER_ROOT ?? "").trim();
  if (configured.length > 0) return { root: path.resolve(configured), source: "env" };
  return { root: path.resolve(process.cwd()), source: "cwd" };
}

/**
 * CB-5: the security root is resolved ONCE at boot. COMMANDER_ROOT pins it
 * explicitly; otherwise the working directory at boot is used. Later chdir()
 * calls never move the scope.
 */
const ROOT_INFO = resolveProjectRoot();
export const PROJECT_ROOT = ROOT_INFO.root;
export const PROJECT_ROOT_SOURCE = ROOT_INFO.source;

export type RootCheck = {
  ok: boolean;
  root: string;
  source: "env" | "cwd";
  problems: string[];
};

/** Boot-time verification of the pinned root (used by instrumentation). */
export function verifyProjectRoot(): RootCheck {
  const problems: string[] = [];
  try {
    if (!fs.statSync(PROJECT_ROOT).isDirectory()) problems.push("root is not a directory");
  } catch {
    problems.push("root does not exist");
  }
  if (path.parse(PROJECT_ROOT).root === PROJECT_ROOT) {
    problems.push("root must not be the filesystem root");
  }
  if (!fs.existsSync(path.join(PROJECT_ROOT, "workspace"))) {
    problems.push("workspace/ directory is missing");
  }
  return { ok: problems.length === 0, root: PROJECT_ROOT, source: PROJECT_ROOT_SOURCE, problems };
}

export type ScopeResult =
  | { ok: true; abs: string; rel: string }
  | { ok: false; reason: string };

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Resolve the real path of a target, following symlinks of existing ancestors. */
function realTarget(abs: string): string {
  let cursor = abs;
  const tail: string[] = [];
  while (true) {
    try {
      const real = fs.realpathSync(cursor);
      return path.join(real, ...tail.reverse());
    } catch {
      const parent = path.dirname(cursor);
      if (parent === cursor) return abs;
      tail.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

/**
 * Reject symlinks in every existing path component. This prevents a path
 * from relying on a symlinked ancestor that could redirect later file access.
 * Descriptor-relative openat2-style race resistance still requires OS-level
 * support and is documented separately.
 */
function hasSymlinkComponent(abs: string): boolean {
  const relative = path.relative(PROJECT_ROOT, abs);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return true;

  let cursor = PROJECT_ROOT;
  const components = relative.split(path.sep).filter(Boolean);
  try {
    if (fs.lstatSync(cursor).isSymbolicLink()) return true;
  } catch {
    return true;
  }

  for (const component of components) {
    cursor = path.join(cursor, component);
    try {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink()) return true;
      if (cursor !== abs && !stat.isDirectory()) return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") break;
      return true;
    }
  }
  return false;
}

export function normalizeRel(input: string): string {
  return input.replace(/\\/g, "/").trim().replace(/^\.\//, "");
}

/**
 * Validate a relative path against the policy allowed directories.
 * Blocks absolute paths, traversal, symlink escapes and null bytes.
 */
export function resolveScopedPath(rawPath: string, allowedDirs: string[]): ScopeResult {
  const rel = normalizeRel(rawPath);
  if (!rel) return { ok: false, reason: "المسار فارغ" };
  if (rel.includes("\0")) return { ok: false, reason: "المسار يحتوي على محارف غير صالحة" };
  if (path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) {
    return { ok: false, reason: "المسارات المطلقة غير مسموحة" };
  }
  const segments = rel.split("/");
  if (segments.some((segment) => segment === "..")) {
    return { ok: false, reason: "محاولة خروج عن النطاق (path traversal) مرفوضة" };
  }

  const abs = path.resolve(PROJECT_ROOT, rel);
  if (!isInside(PROJECT_ROOT, abs)) {
    return { ok: false, reason: "المسار خارج حدود المشروع" };
  }

  if (hasSymlinkComponent(abs)) {
    return { ok: false, reason: "المسارات التي تحتوي على روابط رمزية في أي مكوّن مرفوضة" };
  }

  const realRoot = realTarget(PROJECT_ROOT);
  const real = realTarget(abs);
  if (!isInside(realRoot, real)) {
    return { ok: false, reason: "المسار الحقيقي خارج حدود المشروع (رابط رمزي مرفوض)" };
  }

  const allowedPaths = allowedDirs.map((dir) => path.resolve(PROJECT_ROOT, dir));
  if (allowedPaths.some((dir) => !isInside(PROJECT_ROOT, dir) || hasSymlinkComponent(dir))) {
    return { ok: false, reason: "إعداد مجلد مسموح غير آمن أو يحتوي على رابط رمزي" };
  }
  const realAllowed = allowedPaths.map((dir) => realTarget(dir));
  const relToProject = normalizeRel(path.relative(PROJECT_ROOT, abs));
  const allowedByPolicy = realAllowed.some((dir) => isInside(dir, real));
  if (!allowedByPolicy) {
    return {
      ok: false,
      reason: `المسار خارج المجلدات المسموحة في السياسة (${allowedDirs.join(", ") || "لا شيء"})`,
    };
  }
  void relToProject;
  return { ok: true, abs: real, rel };
}

/**
 * Read a previously scoped regular file through one file descriptor. O_NOFOLLOW
 * prevents a final-component symlink swap between scope validation and open.
 */
export function readScopedFile(abs: string, maxBytes: number, truncate = true): { content: string; size: number; truncated: boolean } {
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  const fd = fs.openSync(abs, fs.constants.O_RDONLY | noFollow);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error("not a regular file");
    if (!truncate && stat.size > maxBytes) throw new Error("file exceeds local_read.max_bytes");
    const length = Math.min(stat.size, maxBytes);
    const buffer = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
      const count = fs.readSync(fd, buffer, offset, length - offset, offset);
      if (count === 0) break;
      offset += count;
    }
    return { content: buffer.subarray(0, offset).toString("utf8"), size: stat.size, truncated: stat.size > maxBytes };
  } finally {
    fs.closeSync(fd);
  }
}

export type FileEntry = { path: string; bytes: number; ext: string };

const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  ".vercel",
  "dist",
  "build",
  ".turbo",
]);

export function listWorkspaceFiles(maxDepth = 3): FileEntry[] {
  const root = path.join(PROJECT_ROOT, "workspace");
  const out: FileEntry[] = [];

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth || out.length > 300) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(abs, depth + 1);
      } else if (entry.isFile()) {
        let bytes = 0;
        try {
          bytes = fs.statSync(abs).size;
        } catch {
          bytes = 0;
        }
        out.push({
          path: normalizeRel(path.relative(PROJECT_ROOT, abs)),
          bytes,
          ext: path.extname(entry.name).toLowerCase(),
        });
      }
    }
  };

  walk(root, 1);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} م.ب`;
}

export function allowedReadDirs(policy: Record<string, unknown>): string[] {
  const localRead = asRecord(policy.local_read);
  return asStringArray(localRead.allowed_dirs);
}
