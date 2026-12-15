import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

/**
 * Every test file runs against an isolated, temporary project root
 * (COMMANDER_ROOT) so file tools never touch the real repository.
 */
const repoRoot = process.cwd();
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "commander-fixture-"));

for (const rel of [
  "workspace/emails.json",
  "workspace/employees.csv",
  "workspace/notes.md",
  "workspace/data/sales.csv",
]) {
  const target = path.join(fixtureRoot, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, rel), target);
}
fs.mkdirSync(path.join(fixtureRoot, "workspace", "outputs"), { recursive: true });
fs.mkdirSync(path.join(fixtureRoot, "docs"), { recursive: true });
fs.writeFileSync(path.join(fixtureRoot, "docs", "GUIDE.md"), "# دليل\nسطر ثانٍ\n");
fs.mkdirSync(path.join(fixtureRoot, "src"), { recursive: true });
fs.writeFileSync(path.join(fixtureRoot, "src", "secret.ts"), "export const SECRET = 'do-not-read';\n");
fs.writeFileSync(path.join(fixtureRoot, ".env"), "DATABASE_URL=postgresql://should-never-be-read\n");

process.env.COMMANDER_ROOT = fixtureRoot;

afterAll(async () => {
  try {
    const mod = await import("@/db");
    await mod.pool.end();
  } catch {
    /* pool already closed or never opened */
  }
  delete (globalThis as Record<string, unknown>).__arenaNextJsPostgresqlPool;
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
});
