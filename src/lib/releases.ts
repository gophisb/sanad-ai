import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT } from "@/lib/paths";

export type ReleaseFile = { name: string; bytes: number; sha256: string | null; modifiedAt: string };

const RELEASE_NAME = /^[A-Za-z0-9._-]+\.(zip|txt)$/;

export function releasesDir(): string {
  return path.join(PROJECT_ROOT, "releases");
}

/** Release archives built by scripts/package_release.py (regular files only). */
export function listReleases(): ReleaseFile[] {
  const dir = releasesDir();
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const sums = new Map<string, string>();
  try {
    for (const line of fs.readFileSync(path.join(dir, "SHA256SUMS.txt"), "utf8").split("\n")) {
      const match = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/);
      if (match) sums.set(match[2].trim(), match[1]);
    }
  } catch {
    /* checksums are optional */
  }
  return entries
    .filter((entry) => entry.isFile() && RELEASE_NAME.test(entry.name))
    .map((entry) => {
      const stat = fs.statSync(path.join(dir, entry.name));
      return {
        name: entry.name,
        bytes: stat.size,
        sha256: sums.get(entry.name) ?? null,
        modifiedAt: stat.mtime.toISOString(),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
