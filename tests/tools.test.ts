import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultPolicy } from "@/lib/policy";
import { dataAnalyze, mailRead } from "@/lib/tools/data";
import { fileRead, fileWrite, projectAudit, workspaceList } from "@/lib/tools/fs";
import { readScopedFile, resolveScopedPath } from "@/lib/paths";
import type { SecurityPolicy, ToolContext } from "@/lib/types";

const ROOT = process.env.COMMANDER_ROOT as string;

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

describe("file tools", () => {
  it("file.read reads in-scope files and flags policy truncation", async () => {
    const ok = await fileRead.run({ path: "workspace/notes.md" }, ctx());
    expect(ok.ok).toBe(true);
    expect(ok.data?.truncated).toBe(false);
    const big = await fileRead.run(
      { path: "workspace/emails.json" },
      ctx((policy) => {
        policy.local_read.max_bytes = 1024;
      }),
    );
    expect(big.ok).toBe(true);
    expect(big.data?.truncated).toBe(true);
  });

  it("scoped path resolution rejects a symlinked ancestor directory", () => {
    const target = path.join(ROOT, "workspace/data");
    const link = path.join(ROOT, "workspace/ancestor-link-test");
    fs.symlinkSync(target, link, "dir");
    try {
      const result = resolveScopedPath("workspace/ancestor-link-test/sales.csv", ["workspace"]);
      expect(result.ok).toBe(false);
    } finally {
      fs.rmSync(link, { recursive: true, force: true });
    }
  });

  it("scoped descriptor reads reject a final-component symlink", () => {
    const target = path.join(ROOT, "workspace/notes.md");
    const link = path.join(ROOT, "workspace/notes-link-test.md");
    fs.symlinkSync(target, link);
    try {
      expect(() => readScopedFile(link, 1024, true)).toThrow();
    } finally {
      fs.rmSync(link, { force: true });
    }
  });

  it("file.read refuses secrets and out-of-scope files", async () => {
    for (const target of [".env", "../../.env", "src/secret.ts", "/etc/hostname"]) {
      const result = await fileRead.run({ path: target }, ctx());
      expect(result.ok, target).toBe(false);
    }
  });

  it("file.write writes only inside workspace/outputs with private permissions", async () => {
    const result = await fileWrite.run(
      { path: "workspace/outputs/report-test.md", content: "# تقرير\n" },
      ctx(),
    );
    expect(result.ok).toBe(true);
    const abs = path.join(ROOT, "workspace/outputs/report-test.md");
    expect(fs.readFileSync(abs, "utf8")).toBe("# تقرير\n");
    expect(fs.statSync(abs).mode & 0o777).toBe(0o600);

    for (const target of ["workspace/notes.md", "../../evil.md", "docs/new.md"]) {
      expect((await fileWrite.run({ path: target, content: "x" }, ctx())).ok, target).toBe(false);
    }
    expect(fs.readFileSync(path.join(ROOT, "workspace/notes.md"), "utf8")).not.toBe("x");
  });

  it("file.write reconciles a matching file and refuses to overwrite a conflict on retry", async () => {
    if (!fileWrite.reconcile) throw new Error("file.write reconciliation is required");
    const target = "workspace/outputs/recovery-check.md";
    const abs = path.join(ROOT, target);
    const recoveryContext = { ...ctx(), executionKey: "test:recovery:file", executionAttempt: 2 };
    fs.writeFileSync(abs, "# recovered\\n");
    const recovered = await fileWrite.reconcile(
      { path: target, content: "# recovered\\n" },
      recoveryContext,
    );
    expect(recovered?.ok).toBe(true);
    expect(fs.readFileSync(abs, "utf8")).toBe("# recovered\\n");

    const conflict = await fileWrite.reconcile(
      { path: target, content: "# changed\\n" },
      recoveryContext,
    );
    expect(conflict?.ok).toBe(false);
    expect(fs.readFileSync(abs, "utf8")).toBe("# recovered\\n");
  });

  it("workspace.list is refused when local reads are disabled", async () => {
    expect((await workspaceList.run({}, ctx())).ok).toBe(true);
    const refused = await workspaceList.run(
      {},
      ctx((policy) => {
        policy.local_read.enabled = false;
      }),
    );
    expect(refused.ok).toBe(false);
  });
});

describe("data tools", () => {
  it("data.analyze computes real statistics from CSV", async () => {
    const result = await dataAnalyze.run({ path: "workspace/data/sales.csv" }, ctx());
    expect(result.ok).toBe(true);
    expect(result.data?.rows).toBe(32);

    const lines = fs
      .readFileSync(path.join(ROOT, "workspace/data/sales.csv"), "utf8")
      .trim()
      .split("\n")
      .slice(1);
    const expectedRevenue = lines.reduce((sum, line) => sum + Number(line.split(",")[5]), 0);
    const stats = result.data?.stats as { name: string; type: string; sum?: number }[];
    const revenue = stats.find((stat) => stat.name === "revenue");
    expect(revenue?.type).toBe("number");
    expect(revenue?.sum).toBe(expectedRevenue);
  });

  it("data.analyze honours local_read (enabled flag, size limit, scope)", async () => {
    const disabled = await dataAnalyze.run(
      { path: "workspace/data/sales.csv" },
      ctx((policy) => {
        policy.local_read.enabled = false;
      }),
    );
    expect(disabled.ok).toBe(false);
    const tooBig = await dataAnalyze.run(
      { path: "workspace/data/sales.csv" },
      ctx((policy) => {
        policy.local_read.max_bytes = 1024;
      }),
    );
    expect(tooBig.ok).toBe(false);
    expect((await dataAnalyze.run({ path: "src/secret.ts" }, ctx())).ok).toBe(false);
  });

  it("mail.read enforces the local_read byte limit before loading JSON", async () => {
    const target = path.join(ROOT, "workspace/emails-oversized.json");
    fs.writeFileSync(target, JSON.stringify([{ body: "x".repeat(2048) }]));
    try {
      const result = await mailRead.run(
        { path: "workspace/emails-oversized.json", query: "" },
        ctx((policy) => {
          policy.local_read.max_bytes = 1024;
        }),
      );
      expect(result.ok).toBe(false);
      expect(result.error).toBe("file exceeds local_read.max_bytes");
    } finally {
      fs.rmSync(target, { force: true });
    }
  });

  it("mail.read filters by explicit tokens (R-14)", async () => {
    const all = await mailRead.run({ query: "" }, ctx());
    expect(all.data).toMatchObject({ total: 10, matched: 10 });
    expect((await mailRead.run({ query: "عاجل" }, ctx())).data?.matched).toBe(4);
    expect((await mailRead.run({ query: "الفاتورة" }, ctx())).data?.matched).toBe(1);
    const refused = await mailRead.run(
      { query: "" },
      ctx((policy) => {
        policy.local_read.enabled = false;
      }),
    );
    expect(refused.ok).toBe(false);
  });
});

describe("project.audit — metadata only (R-05)", () => {
  it("never returns file contents and stays inside project_inspect scope", async () => {
    const result = await projectAudit.run({}, ctx());
    expect(result.ok).toBe(true);
    const serialized = JSON.stringify(result.data);
    expect(serialized).not.toContain("do-not-read");
    expect(serialized).not.toContain("should-never-be-read");

    const narrow = await projectAudit.run(
      {},
      ctx((policy) => {
        policy.project_inspect.allowed_dirs = ["docs"];
      }),
    );
    const areas = (narrow.data?.totals as { areas: { area: string }[] }).areas.map((a) => a.area);
    expect(areas).toEqual(["docs"]);
  });

  it("does not follow symlinks", async () => {
    const link = path.join(ROOT, "docs", "leak.md");
    fs.symlinkSync(path.join(ROOT, "src", "secret.ts"), link);
    try {
      const result = await projectAudit.run(
        {},
        ctx((policy) => {
          policy.project_inspect.allowed_dirs = ["docs"];
        }),
      );
      expect((result.data?.totals as { files: number }).files).toBe(1);
    } finally {
      fs.rmSync(link, { force: true });
    }
  });

  it("is refused when local reads are disabled", async () => {
    const refused = await projectAudit.run(
      {},
      ctx((policy) => {
        policy.local_read.enabled = false;
      }),
    );
    expect(refused.ok).toBe(false);
  });
});
