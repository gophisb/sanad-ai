import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { desc, inArray } from "drizzle-orm";
import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import { buildChain, stableStringify, toJsonl, verifyChain, type ChainRow } from "@/lib/audit-chain";
import { runBootChecks } from "@/lib/boot";
import { createTask } from "@/lib/engine";
import { buildLocalPlan } from "@/lib/planner";
import { defaultPolicy } from "@/lib/policy";
import { RateLimiter } from "@/lib/ratelimit";
import { dataCompare } from "@/lib/tools/compare";
import { fileSearch } from "@/lib/tools/search";
import { taskList } from "@/lib/tools/tasks";
import type { SecurityPolicy, ToolContext } from "@/lib/types";

const REPO = process.cwd();
const ROOT = process.env.COMMANDER_ROOT as string;
const TEST_DB = process.env.TEST_DATABASE_URL as string;

function ctx(mutate?: (policy: SecurityPolicy) => void): ToolContext {
  const policy = defaultPolicy();
  mutate?.(policy);
  return {
    taskId: 1,
    taskTitle: "اختبار",
    command: "اختبار",
    previous: [],
    policy,
    executionKey: "test:1:1",
    executionFingerprint: "test-fingerprint",
    executionAttempt: 1,
  };
}

describe("rate limiter (B2-7)", () => {
  it("allows the limit, blocks, then recovers when the window slides", () => {
    const limiter = new RateLimiter(3, 1_000);
    expect([0, 1, 2].map((i) => limiter.consume("k", 100 + i).ok)).toEqual([true, true, true]);
    const blocked = limiter.consume("k", 200);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBe(900);
    expect(limiter.consume("other", 200).ok).toBe(true);
    expect(limiter.consume("k", 1_101).ok).toBe(true);
  });
});

describe("audit export hash chain (B2-6)", () => {
  const rows: ChainRow[] = [
    { id: 1, ts: "2026-01-01T00:00:00.000Z", actor: "owner", event: "TASK_CREATED", severity: "info", detail: { taskId: 1, b: [1, 2], a: "x" } },
    { id: 2, ts: "2026-01-01T00:00:01.000Z", actor: "security_gate", event: "POLICY_DENIED", severity: "warning", detail: { rule: "internet_disabled" } },
    { id: 3, ts: "2026-01-01T00:00:02.000Z", actor: "owner", event: "APPROVAL_GRANTED", severity: "notice", detail: {} },
  ];

  it("canonical form is independent of key order", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it("detects modification, deletion, reordering and truncation", () => {
    const { entries, head } = buildChain(rows);
    expect(verifyChain(entries, head).ok).toBe(true);
    const modified = entries.map((entry) => ({ ...entry }));
    modified[1] = { ...modified[1], event: "APPROVAL_GRANTED" };
    expect(verifyChain(modified, head)).toMatchObject({ ok: false, brokenAt: 1 });
    expect(verifyChain([entries[0], entries[2]], head).ok).toBe(false);
    expect(verifyChain([entries[1], entries[0], entries[2]], head).ok).toBe(false);
    expect(verifyChain(entries.slice(0, 2), head).ok).toBe(false);
  });

  it("the offline verifier script agrees with the server implementation", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "commander-audit-"));
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [path.join(REPO, "scripts/verify-audit-export.mjs"), ...args], {
        encoding: "utf8",
      });
    try {
      const older = buildChain(rows.slice(0, 2));
      const newer = buildChain(rows);
      const olderFile = path.join(dir, "older.jsonl");
      const newerFile = path.join(dir, "newer.jsonl");
      fs.writeFileSync(olderFile, toJsonl(older.entries, older.head, "2026-01-01T00:00:03.000Z"));
      fs.writeFileSync(newerFile, toJsonl(newer.entries, newer.head, "2026-01-01T00:00:04.000Z"));
      expect(run(newerFile).status).toBe(0);
      expect(run(olderFile, "--against", newerFile).status).toBe(0);

      const tamperedFile = path.join(dir, "tampered.jsonl");
      fs.writeFileSync(tamperedFile, fs.readFileSync(newerFile, "utf8").replace("POLICY_DENIED", "POLICY_UPDATED"));
      expect(run(tamperedFile).status).toBe(1);
      expect(run(olderFile, "--against", tamperedFile).status).toBe(1);
      expect(run().status).toBe(2);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("new registry tools (B2-4)", () => {
  it("file.search finds matches only inside the allowed read scope", async () => {
    const found = await fileSearch.run({ query: "موافقة" }, ctx());
    expect(found.ok).toBe(true);
    const matches = found.data?.matches as { path: string; line: number }[];
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((m) => m.path.startsWith("workspace/") || m.path.startsWith("docs/"))).toBe(true);

    const secret = await fileSearch.run({ query: "SECRET" }, ctx());
    expect(secret.data?.matches).toEqual([]);
    const env = await fileSearch.run({ query: "DATABASE_URL" }, ctx());
    expect(env.data?.matches).toEqual([]);
    const refused = await fileSearch.run(
      { query: "موافقة" },
      ctx((policy) => {
        policy.local_read.enabled = false;
      }),
    );
    expect(refused.ok).toBe(false);
  });

  it("data.compare aggregates by Arabic category and metric hints", async () => {
    const result = await dataCompare.run(
      { path: "workspace/data/sales.csv", groupBy: "المنطقة", metric: "المبيعات" },
      ctx(),
    );
    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({ groupBy: "region", metric: "revenue" });

    const expected = new Map<string, number>();
    for (const line of fs.readFileSync(path.join(ROOT, "workspace/data/sales.csv"), "utf8").trim().split("\n").slice(1)) {
      const cells = line.split(",");
      expected.set(cells[2], (expected.get(cells[2]) ?? 0) + Number(cells[5]));
    }
    const groups = result.data?.groups as { name: string; value: number }[];
    expect(groups).toHaveLength(expected.size);
    for (const group of groups) expect(group.value).toBe(expected.get(group.name));

    const byTeam = await dataCompare.run({ path: "workspace/employees.csv", groupBy: "الفريق" }, ctx());
    expect(byTeam.data).toMatchObject({ groupBy: "team", metric: null });

    const refused = await dataCompare.run(
      { path: "workspace/data/sales.csv" },
      ctx((policy) => {
        policy.local_read.enabled = false;
      }),
    );
    expect(refused.ok).toBe(false);
  });

  it("task.list reads the durable task history", async () => {
    const created = await createTask("احفظ معلومة: مهمة لاختبار سجل المهام");
    const result = await taskList.run({ limit: 5 }, { ...ctx(), taskId: -1 });
    expect(result.ok).toBe(true);
    expect((result.data?.tasks as { id: number }[]).some((task) => task.id === created.task.id)).toBe(true);
  });
});

describe("local planner — 30 Arabic requests (B2-3)", () => {
  it.each([
    ["اقرأ رسائل البريد ولخّصها في تقرير", "mail", "mail.read"],
    ["لخّص الرسائل العاجلة", "mail", "mail.read"],
    ["اعرض الرسائل من sara", "mail", "mail.read"],
    ["ما آخر الإيميلات؟", "mail", "mail.read"],
    ["افتح صندوق الوارد", "mail", "mail.read"],
    ["حلّل ملف المبيعات وأنشئ تقريراً", "data_analysis", "workspace.list"],
    ["حلل بيانات الموظفين", "data_analysis", "workspace.list"],
    ["أعطني إحصائيات المبيعات", "data_analysis", "workspace.list"],
    ["ما متوسط الأرقام في الجدول؟", "data_analysis", "workspace.list"],
    ["قارن المبيعات حسب المنطقة", "data_compare", "workspace.list"],
    ["قارن الإيرادات حسب المنتج", "data_compare", "workspace.list"],
    ["وزّع الموظفين حسب الفريق", "data_compare", "workspace.list"],
    ["ابحث في الملفات عن الموافقة", "file_search", "file.search"],
    ["ابحث في المستندات عن السياسة", "file_search", "file.search"],
    ["ابحث في مساحة العمل عن Termux", "file_search", "file.search"],
    ["ابحث في الإنترنت عن أحدث إصدارات Next.js", "web_search", "web.search"],
    ["ابحث عن أسعار الذهب اليوم", "web_search", "web.search"],
    ["بحث جوجل عن Drizzle ORM", "web_search", "web.search"],
    ["احفظ معلومة: أفضّل التقارير المختصرة", "memory_save", "memory.save"],
    ["خزّن هذه المعلومة: اجتماع الفريق يوم الأحد", "memory_save", "memory.save"],
    ["ماذا تتذكر عن التقارير؟", "memory_recall", "memory.recall"],
    ["استرجع ما تعرفه عن المشروع", "memory_recall", "memory.recall"],
    ["أجرِ تدقيقاً هندسياً للمشروع", "project_audit", "project.audit"],
    ["اعمل جرد لبنية المشروع", "project_audit", "project.audit"],
    ["اعرض المهام السابقة", "task_list", "task.list"],
    ["ما هي آخر المهام؟", "task_list", "task.list"],
    ["اعرض ملاحظات المشروع", "general", "workspace.list"],
    ["لخّص ملف الملاحظات", "general", "workspace.list"],
    ["ساعدني", "general", "workspace.list"],
    ["مرحبا", "general", "workspace.list"],
  ])("%s → %s", (command, intent, firstTool) => {
    const plan = buildLocalPlan(command);
    expect(plan.intent).toBe(intent);
    expect(plan.steps[0].tool).toBe(firstTool);
  });

  it("extracts comparison hints, search queries and asks for clarification when vague", () => {
    expect(buildLocalPlan("قارن المبيعات حسب المنطقة").steps[1].input).toMatchObject({
      path: "workspace/data/sales.csv",
      groupBy: "المنطقة",
      metric: "المبيعات",
    });
    expect(buildLocalPlan("ابحث في الملفات عن الموافقة").steps[0].input.query).toBe("الموافقة");
    const vague = buildLocalPlan("ساعدني");
    expect(vague.steps).toHaveLength(1);
    expect(vague.note).toBeTruthy();
  });
});

describe("least-privilege database role (B2-1)", () => {
  const ROLE = "commander_app_test";
  const PASSWORD = `t-${crypto.randomBytes(12).toString("hex")}`;

  afterAll(async () => {
    const admin = new Client({ connectionString: TEST_DB });
    await admin.connect();
    try {
      await admin.query(`DROP OWNED BY "${ROLE}"`);
    } catch {
      /* role may not exist */
    }
    try {
      await admin.query(`DROP ROLE IF EXISTS "${ROLE}"`);
    } finally {
      await admin.end();
    }
  });

  it("the app role can work but cannot tamper with the audit trail", async () => {
    const result = spawnSync(process.execPath, [path.join(REPO, "scripts/db/least-privilege.mjs")], {
      env: { ...process.env, OWNER_DATABASE_URL: TEST_DB, APP_ROLE: ROLE, APP_PASSWORD: PASSWORD },
      encoding: "utf8",
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);

    const appUrl = new URL(TEST_DB);
    appUrl.username = ROLE;
    appUrl.password = PASSWORD;
    const app = new Client({ connectionString: appUrl.toString() });
    await app.connect();
    try {
      await app.query("select count(*) from tasks");
      await app.query("insert into audit_events (event, actor) values ('LEAST_PRIVILEGE_PROBE', 'test')");
      await expect(app.query("delete from audit_events")).rejects.toThrow(/permission denied/);
      await expect(app.query("update audit_events set event = 'X'")).rejects.toThrow(/permission denied/);
      await expect(app.query("alter table audit_events disable trigger all")).rejects.toThrow(/must be owner/);
      await expect(
        app.query("drop trigger audit_events_no_update_delete on audit_events"),
      ).rejects.toThrow(/must be owner/);
      await expect(app.query("create table rogue (id int)")).rejects.toThrow(/permission denied/);
    } finally {
      await app.end();
    }
  });
});

describe("boot checks (CB-5 / CB-6)", () => {
  it("verify the pinned root and the active audit guard", async () => {
    await runBootChecks();
    const events = await db
      .select()
      .from(auditEvents)
      .where(
        inArray(auditEvents.event, [
          "BOOT_ROOT_VERIFIED",
          "BOOT_ROOT_PROBLEM",
          "AUDIT_GUARD_ACTIVE",
          "AUDIT_GUARD_FAILED",
        ]),
      )
      .orderBy(desc(auditEvents.id))
      .limit(2);
    expect(events.map((event) => event.event).sort()).toEqual(["AUDIT_GUARD_ACTIVE", "BOOT_ROOT_VERIFIED"]);
  });
});
