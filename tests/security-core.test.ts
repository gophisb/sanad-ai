import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { desc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { auditEvents, settings } from "@/db/schema";
import { logEvent } from "@/lib/audit";
import { auditGuardActive } from "@/lib/dbguard";
import { evaluateGate, type GateSubject } from "@/lib/gate";
import { externalFetch, externalRequestDigest } from "@/lib/egress";
import { digestConsentContext, issueExternalConsent } from "@/lib/external-consent";
import {
  PROJECT_ROOT,
  PROJECT_ROOT_SOURCE,
  resolveScopedPath,
  verifyProjectRoot,
} from "@/lib/paths";
import {
  POLICY_KEY,
  coercePolicy,
  defaultPolicy,
  getPolicy,
  sanitizeDirs,
  updatePolicy,
} from "@/lib/policy";
import { TOOLS } from "@/lib/tools";

const ROOT = process.env.COMMANDER_ROOT as string;
const READ_DIRS = ["workspace", "docs"];

const subject = (overrides: Partial<GateSubject>): GateSubject => ({
  name: "probe",
  section: "none",
  risk: "safe",
  ...overrides,
});

describe("gate — single decision point (G1)", () => {
  it("no section → allow", () => {
    expect(evaluateGate(subject({}), {}, defaultPolicy()).decision).toBe("allow");
  });

  it("disabled section → deny", () => {
    const decision = evaluateGate(subject({ section: "internet", risk: "external" }), {}, defaultPolicy());
    expect(decision).toMatchObject({ decision: "deny", rule: "internet_disabled" });
  });

  it("approval flag → require_approval", () => {
    expect(evaluateGate(subject({ section: "local_read" }), {}, defaultPolicy()).decision).toBe(
      "require_approval",
    );
  });

  it("external tools always require owner approval even if the internet approval flag is disabled", () => {
    const policy = defaultPolicy();
    policy.internet.enabled = true;
    policy.internet.approval_required = false;
    expect(evaluateGate(subject({ section: "internet", risk: "external" }), {}, policy).decision).toBe("require_approval");
  });

  it("persistent memory writes always require owner approval even if the policy toggle is false", () => {
    const policy = defaultPolicy();
    policy.memory_write.enabled = true;
    policy.memory_write.approval_required = false;
    expect(evaluateGate(subject({ section: "memory_write", risk: "sensitive" }), {}, policy).decision).toBe("require_approval");
    policy.memory_write.enabled = false;
    expect(evaluateGate(subject({ section: "memory_write", risk: "sensitive" }), {}, policy).decision).toBe("deny");
  });

  it("memory reads use an independent owner-controlled policy section", () => {
    const policy = defaultPolicy();
    expect(evaluateGate(subject({ section: "memory_read", risk: "sensitive" }), {}, policy).decision).toBe("require_approval");
    policy.memory_read.approval_required = false;
    expect(evaluateGate(subject({ section: "memory_read", risk: "sensitive" }), {}, policy).decision).toBe("allow");
    policy.memory_read.enabled = false;
    expect(evaluateGate(subject({ section: "memory_read", risk: "sensitive" }), {}, policy).decision).toBe("deny");
  });

  it("enabled without approval → allow", () => {
    expect(evaluateGate(subject({ section: "report_write" }), {}, defaultPolicy()).decision).toBe("allow");
  });

  it("multi-section: the strictest requirement wins", () => {
    const decision = evaluateGate(
      subject({ section: "data_analysis", alsoRequires: ["local_read"] }),
      {},
      defaultPolicy(),
    );
    expect(decision).toMatchObject({
      decision: "require_approval",
      rule: "local_read_approval_required",
    });
  });

  it("multi-section: any disabled section denies", () => {
    const policy = defaultPolicy();
    policy.local_read.enabled = false;
    const decision = evaluateGate(
      subject({ section: "data_analysis", alsoRequires: ["local_read"] }),
      {},
      policy,
    );
    expect(decision.decision).toBe("deny");
  });

  it("enabled-only requirement: denies when disabled, ignores its approval flag otherwise", () => {
    const policy = defaultPolicy();
    expect(evaluateGate(subject({ requiresEnabled: ["local_read"] }), {}, policy).decision).toBe("allow");
    policy.local_read.enabled = false;
    expect(evaluateGate(subject({ requiresEnabled: ["local_read"] }), {}, policy).decision).toBe("deny");
  });

  it("fail-safe: a missing approval flag means approval is required", () => {
    const policy = defaultPolicy() as unknown as Record<string, unknown>;
    policy.report_write = { enabled: true };
    expect(evaluateGate(subject({ section: "report_write" }), {}, policy as never).decision).toBe(
      "require_approval",
    );
  });

  it("fail-safe: a missing section is treated as disabled", () => {
    const policy = defaultPolicy() as unknown as Record<string, unknown>;
    delete policy.memory_write;
    expect(evaluateGate(subject({ section: "memory_write" }), {}, policy as never).decision).toBe("deny");
  });

  it("every registered tool that touches files depends on local_read", () => {
    const policy = defaultPolicy();
    policy.local_read.enabled = false;
    for (const name of ["workspace.list", "file.read", "data.analyze", "mail.read", "project.audit"]) {
      expect(evaluateGate(TOOLS[name], {}, policy).decision, name).toBe("deny");
    }
  });
});

describe("outbound request fingerprint", () => {
  it("changes when URL, method, header names, or body changes", () => {
    const scope = { purpose: "cloud_model" as const, provider: "openai", model: "gpt-4o-mini" };
    const url = "https://api.openai.com/v1/chat/completions";
    const base: RequestInit = {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer secret-a" },
      body: '{"prompt":"approved"}',
    };
    const digest = externalRequestDigest(url, base, scope);
    expect(externalRequestDigest(url, { ...base, body: '{"prompt":"changed"}' }, scope)).not.toBe(digest);
    expect(externalRequestDigest(url, { ...base, method: "PUT" }, scope)).not.toBe(digest);
    expect(externalRequestDigest("https://api.groq.com/openai/v1/chat/completions", base, scope)).not.toBe(digest);
    expect(externalRequestDigest(url, { ...base, headers: { "content-type": "application/json", "x-extra": "x" } }, scope)).not.toBe(digest);
    // Secret rotation does not disclose or fingerprint the secret value itself.
    expect(externalRequestDigest(url, { ...base, headers: { "content-type": "application/json", authorization: "Bearer secret-b" } }, scope)).toBe(digest);
  });
});

describe("outbound gateway — fail closed", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("refuses an external request without a server-issued consent token", async () => {
    await updatePolicy({
      internet: { enabled: true, approval_required: true },
      cloud_model: { enabled: true, approval_required: true, provider: "openai" },
    });
    const url = "https://api.openai.com/v1/chat/completions";
    const init: RequestInit = { method: "POST" };
    await expect(
      externalFetch(url, init, {
        purpose: "cloud_model",
        provider: "openai",
        consentToken: "",
        requestDigest: externalRequestDigest(url, init, { purpose: "cloud_model", provider: "openai" }),
      }),
    ).rejects.toThrow("موافقة اتصال خارجية");
  });

  it("refuses all external requests while internet policy is disabled", async () => {
    await updatePolicy({
      internet: { enabled: false, approval_required: true },
      cloud_model: { enabled: false, approval_required: true, provider: "openai" },
    });
    await expect(
      externalFetch("https://api.openai.com/v1/chat/completions", {}, {
        purpose: "cloud_model",
        provider: "openai",
        consentToken: "not-a-real-token",
        requestDigest: digestConsentContext("test command"),
      }),
    ).rejects.toThrow("الإنترنت معطّل");
  });

  it("rejects a provider key being sent to another provider's otherwise-allowed host", async () => {
    await updatePolicy({
      internet: { enabled: true, approval_required: true },
      cloud_model: { enabled: true, approval_required: true, provider: "openai" },
    });
    const url = "https://api.groq.com/openai/v1/chat/completions";
    const init: RequestInit = {
      method: "POST",
      headers: { authorization: "Bearer test-key" },
      body: "{}",
    };
    const requestDigest = externalRequestDigest(url, init, {
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
    });
    const consentToken = await issueExternalConsent({
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      host: "api.groq.com",
      requestDigest,
    });
    globalThis.fetch = vi.fn();
    await expect(externalFetch(url, init, {
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      consentToken,
      requestDigest,
    })).rejects.toThrow("مضيف أو مسار أو طريقة الطلب لا تطابق واجهة المزوّد المعتمدة");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("rejects a non-API path even when the provider host is valid", async () => {
    await updatePolicy({
      internet: { enabled: true, approval_required: true },
      cloud_model: { enabled: true, approval_required: true, provider: "openai" },
    });
    const url = "https://api.openai.com/v1/keys";
    const init: RequestInit = { method: "POST", headers: { authorization: "Bearer test-key" }, body: "{}" };
    const requestDigest = externalRequestDigest(url, init, {
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
    });
    const consentToken = await issueExternalConsent({
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      host: "api.openai.com",
      requestDigest,
    });
    globalThis.fetch = vi.fn();
    await expect(externalFetch(url, init, {
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      consentToken,
      requestDigest,
    })).rejects.toThrow("مضيف أو مسار أو طريقة الطلب لا تطابق واجهة المزوّد المعتمدة");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("consumes a matching consent token once and rejects replay", async () => {
    await updatePolicy({
      internet: { enabled: true, approval_required: true },
      cloud_model: { enabled: true, approval_required: true, provider: "openai" },
    });
    const url = "https://api.openai.com/v1/chat/completions";
    const init: RequestInit = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
    const requestDigest = externalRequestDigest(url, init, { purpose: "cloud_model", provider: "openai", model: "gpt-4o-mini" });
    const consentToken = await issueExternalConsent({
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      host: "api.openai.com",
      requestDigest,
    });
    globalThis.fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    const options = {
      purpose: "cloud_model" as const,
      provider: "openai",
      model: "gpt-4o-mini",
      consentToken,
      requestDigest,
    };
    const first = await externalFetch(url, init, options);
    expect(first.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    await expect(
      externalFetch(url, init, options),
    ).rejects.toThrow("استُخدمت سابقاً");
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it("rejects consent bound to another destination or request digest", async () => {
    await updatePolicy({
      internet: { enabled: true, approval_required: true },
      cloud_model: { enabled: true, approval_required: true, provider: "openai" },
    });
    const url = "https://api.openai.com/v1/chat/completions";
    const approvedInit: RequestInit = { method: "POST", body: '{"approved":true}' };
    const requestDigest = externalRequestDigest(url, approvedInit, { purpose: "cloud_model", provider: "openai", model: "gpt-4o-mini" });
    const consentToken = await issueExternalConsent({
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      host: "api.openai.com",
      requestDigest,
    });
    await expect(
      externalFetch(url, { method: "POST", body: '{"approved":false}' }, {
        purpose: "cloud_model",
        provider: "openai",
        model: "gpt-4o-mini",
        consentToken,
        requestDigest,
      }),
    ).rejects.toThrow("بصمة الطلب الفعلي لا تطابق الموافقة");
  });

  it("enforces the gateway timeout even when the caller supplies its own signal", async () => {
    await updatePolicy({
      internet: { enabled: true, approval_required: true },
      cloud_model: { enabled: true, approval_required: true, provider: "openai" },
    });
    const url = "https://api.openai.com/v1/chat/completions";
    const init: RequestInit = { method: "POST", body: "{}" };
    const requestDigest = externalRequestDigest(url, init, {
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
    });
    const consentToken = await issueExternalConsent({
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      host: "api.openai.com",
      requestDigest,
    });
    const caller = new AbortController();
    globalThis.fetch = vi.fn((_input, requestInit) => new Promise<Response>((_resolve, reject) => {
      const signal = requestInit?.signal as AbortSignal;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      if (signal.aborted) reject(signal.reason);
    }));

    await expect(externalFetch(url, { ...init, signal: caller.signal }, {
      purpose: "cloud_model",
      provider: "openai",
      model: "gpt-4o-mini",
      consentToken,
      requestDigest,
      timeoutMs: 15,
    })).rejects.toThrow();
    expect(caller.signal.aborted).toBe(false);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const effectiveSignal = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].signal as AbortSignal;
    expect(effectiveSignal.aborted).toBe(true);
  });
});

describe("policy — owner-controlled, coerced, versioned", () => {
  beforeEach(async () => {
    await db.delete(settings).where(eq(settings.key, POLICY_KEY));
  });

  it("defaults deny external and execution capabilities", async () => {
    const policy = await getPolicy();
    expect(policy.internet.enabled).toBe(false);
    expect(policy.memory_write.approval_required).toBe(true);
    expect(policy.cloud_model.enabled).toBe(false);
    expect(policy.command_exec.enabled).toBe(false);
    expect(policy.cloud_model.approval_required).toBe(true);
    expect(policy.memory_write.approval_required).toBe(true);
    expect(policy.background_exec.enabled).toBe(false);
    expect(policy.local_read.approval_required).toBe(true);
    expect(policy.project_inspect).toMatchObject({ enabled: true, approval_required: true });
  });

  it("rejects unsafe scope directories", () => {
    expect(
      sanitizeDirs(["../etc", "/abs", "C:/win", "a/../../b", "workspace/", "./docs"], ["fallback"]),
    ).toEqual(["workspace", "docs"]);
    expect(sanitizeDirs(["../only-bad"], ["fallback"])).toEqual(["fallback"]);
  });

  it("owner_authority cannot change and malformed values are coerced safely", () => {
    const policy = coercePolicy({
      owner_authority: "model",
      internet: { enabled: "yes" },
      memory_write: { enabled: true, approval_required: false },
      local_read: { max_bytes: -5 },
    });
    expect(policy.owner_authority).toBe("exclusive");
    expect(policy.internet.enabled).toBe(false);
    expect(policy.local_read.max_bytes).toBe(262_144);
  });

  it("updates are versioned and audited", async () => {
    const before = await getPolicy();
    const after = await updatePolicy({ internet: { enabled: true, approval_required: true } });
    expect(after.version).toBe(before.version + 1);
    expect(after.updated_by).toBe("owner");
    const [event] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.event, "POLICY_UPDATED"))
      .orderBy(desc(auditEvents.id))
      .limit(1);
    expect(event.detail).toMatchObject({ version: after.version, changed: ["internet"] });
  });
});

describe("paths — pinned root & scope enforcement (CB-5)", () => {
  const created: string[] = [];
  afterEach(() => {
    for (const target of created.splice(0)) fs.rmSync(target, { recursive: true, force: true });
  });

  it("the root is pinned from COMMANDER_ROOT and verified", () => {
    expect(PROJECT_ROOT).toBe(path.resolve(ROOT));
    expect(PROJECT_ROOT_SOURCE).toBe("env");
    expect(verifyProjectRoot()).toMatchObject({ ok: true, source: "env", problems: [] });
  });

  it("changing the working directory does not move the scope", () => {
    const original = process.cwd();
    try {
      process.chdir(os.tmpdir());
      const result = resolveScopedPath("workspace/notes.md", READ_DIRS);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.abs).toBe(fs.realpathSync(path.join(ROOT, "workspace/notes.md")));
      }
    } finally {
      process.chdir(original);
    }
  });

  it.each([
    ["../../.env", "traversal"],
    ["workspace/../.env", "traversal inside path"],
    ["/etc/passwd", "absolute"],
    ["C:\\Windows\\win.ini", "windows absolute"],
    ["workspace/notes.md\0.png", "null byte"],
    ["", "empty"],
    ["src/secret.ts", "outside allowed dirs"],
    [".env", "secret at project root"],
  ])("rejects %j (%s)", (input) => {
    expect(resolveScopedPath(input, READ_DIRS).ok).toBe(false);
  });

  it("accepts in-scope files", () => {
    expect(resolveScopedPath("workspace/notes.md", READ_DIRS).ok).toBe(true);
    expect(resolveScopedPath("docs/GUIDE.md", READ_DIRS).ok).toBe(true);
  });

  it("rejects a symlink that escapes the project root", () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "commander-outside-"));
    fs.writeFileSync(path.join(outside, "loot.txt"), "secret");
    const link = path.join(ROOT, "workspace", "escape-link");
    fs.symlinkSync(outside, link);
    created.push(link, outside);
    expect(resolveScopedPath("workspace/escape-link/loot.txt", READ_DIRS).ok).toBe(false);
  });

  it("rejects a symlink into an out-of-scope directory of the same project", () => {
    const link = path.join(ROOT, "workspace", "src-link");
    fs.symlinkSync(path.join(ROOT, "src"), link);
    created.push(link);
    expect(resolveScopedPath("workspace/src-link/secret.ts", READ_DIRS).ok).toBe(false);
  });
});

describe("audit trail — append-only at the database level (CB-6)", () => {
  it("guard triggers are installed", async () => {
    expect(await auditGuardActive()).toBe(true);
  });

  it("rejects UPDATE, DELETE and TRUNCATE", async () => {
    await logEvent("GUARD_PROBE", { detail: { probe: true } });
    const [row] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.event, "GUARD_PROBE"))
      .limit(1);
    expect(row).toBeDefined();

    await expect(
      db.update(auditEvents).set({ event: "TAMPERED" }).where(eq(auditEvents.id, row.id)).execute(),
    ).rejects.toThrow();
    await expect(db.delete(auditEvents).where(eq(auditEvents.id, row.id)).execute()).rejects.toThrow();
    await expect(db.execute(sql`truncate table audit_events`)).rejects.toThrow();

    const [still] = await db.select().from(auditEvents).where(eq(auditEvents.id, row.id));
    expect(still.event).toBe("GUARD_PROBE");
  });
});
