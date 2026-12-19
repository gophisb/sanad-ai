import { describe, expect, it } from "vitest";
import {
  buildSessionCookie,
  checkStateChangingRequest,
  clientKey,
  createSessionPayload,
  hashPassphrase,
  isSecureRequest,
  normalizePassphrase,
  signSession,
  validatePassphrase,
  verifyPassphrase,
  verifySessionToken,
  AttemptLimiter,
} from "@/lib/session";
import crypto from "node:crypto";

describe("owner authentication primitives", () => {
  it("normalises Arabic Unicode and enforces passphrase bounds", () => {
    expect(normalizePassphrase("ا\u0654")).toBe("أ");
    expect(validatePassphrase("short")).toContain("10");
    expect(validatePassphrase("1234567890")).toBeNull();
    expect(validatePassphrase("x".repeat(257))).not.toBeNull();
  });

  it("hashes and verifies a passphrase with bounded scrypt parameters", async () => {
    const credential = await hashPassphrase("correct horse battery", 3);
    expect(await verifyPassphrase("correct horse battery", credential)).toBe(true);
    expect(await verifyPassphrase("wrong passphrase", credential)).toBe(false);
    expect(await verifyPassphrase("x".repeat(257), credential)).toBe(false);
    expect(await verifyPassphrase("correct horse battery", { ...credential, n: 1_000_000 })).toBe(false);
  });

  it("signs sessions and rejects tampering, expiry and version changes", () => {
    const secret = crypto.randomBytes(48);
    const now = 1_800_000_000_000;
    const payload = createSessionPayload(2, now);
    const token = signSession(secret, payload);
    expect(verifySessionToken(secret, token, 2, now)).toEqual(payload);
    expect(verifySessionToken(secret, token, 3, now)).toBeNull();
    expect(verifySessionToken(secret, token + "x", 2, now)).toBeNull();
    expect(verifySessionToken(secret, token, 2, now + 13 * 60 * 60 * 1000)).toBeNull();
  });

  it("does not trust spoofable forwarded IP headers unless a trusted proxy is configured", () => {
    const previous = process.env.COMMANDER_TRUST_PROXY;
    try {
      delete process.env.COMMANDER_TRUST_PROXY;
      expect(clientKey(new Headers({ "x-forwarded-for": "203.0.113.9" }))).toBe("local-client");
      process.env.COMMANDER_TRUST_PROXY = "true";
      expect(clientKey(new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" }))).toBe("203.0.113.9");
    } finally {
      if (previous === undefined) delete process.env.COMMANDER_TRUST_PROXY;
      else process.env.COMMANDER_TRUST_PROXY = previous;
    }
  });

  it("does not trust spoofed forwarded protocol unless a trusted proxy is configured", () => {
    const previous = process.env.COMMANDER_TRUST_PROXY;
    try {
      delete process.env.COMMANDER_TRUST_PROXY;
      expect(isSecureRequest(new Headers({ "x-forwarded-proto": "https" }), "http://internal:3000")).toBe(false);
      process.env.COMMANDER_TRUST_PROXY = "true";
      expect(isSecureRequest(new Headers({ "x-forwarded-proto": "https, http" }), "http://internal:3000")).toBe(true);
      expect(isSecureRequest(new Headers({ "x-forwarded-proto": "http" }), "https://commander.example")).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.COMMANDER_TRUST_PROXY;
      else process.env.COMMANDER_TRUST_PROXY = previous;
    }
  });

  it("validates Origin against the request URL and ignores spoofed forwarded hosts", () => {
    const base = { "content-type": "application/json" };
    expect(checkStateChangingRequest("POST", new Headers({
      ...base,
      origin: "https://attacker.example",
      "sec-fetch-site": "same-origin",
      "x-forwarded-host": "attacker.example",
    }), "https://commander.example/api/auth").ok).toBe(false);
    expect(checkStateChangingRequest("POST", new Headers({
      ...base,
      origin: "https://commander.example",
      "sec-fetch-site": "same-origin",
    }), "https://commander.example/api/auth").ok).toBe(true);
    const previous = process.env.COMMANDER_TRUST_PROXY;
    try {
      process.env.COMMANDER_TRUST_PROXY = "true";
      expect(checkStateChangingRequest("POST", new Headers({
        ...base,
        origin: "https://commander.example",
        "sec-fetch-site": "same-origin",
        "x-forwarded-host": "commander.example",
        "x-forwarded-proto": "https",
      }), "http://internal:3000/api/auth").ok).toBe(true);
      expect(checkStateChangingRequest("POST", new Headers({
        ...base,
        origin: "https://attacker.example",
        "sec-fetch-site": "same-origin",
        "x-forwarded-host": "commander.example",
        "x-forwarded-proto": "https",
      }), "http://internal:3000/api/auth").ok).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.COMMANDER_TRUST_PROXY;
      else process.env.COMMANDER_TRUST_PROXY = previous;
    }
    expect(checkStateChangingRequest("POST", new Headers(base), "https://commander.example/api/auth").ok).toBe(true);
  });

  describe("AttemptLimiter", () => {
    it("locks after the configured number of failures", () => {
      const limiter = new AttemptLimiter(5, 900_000, 900_000);
      for (let i = 0; i < 5; i += 1) limiter.fail("client-a", i);
      expect(limiter.retryAfterMs("client-a", 5)).toBe(899_999);
    });

    it("does not reset or bypass a live lock when the failure window has elapsed", () => {
      const limiter = new AttemptLimiter(2, 100, 200);
      limiter.fail("client-a", 0);
      limiter.fail("client-a", 10);
      limiter.fail("client-a", 150);
      expect(limiter.retryAfterMs("client-a", 150)).toBe(60);
      expect(limiter.retryAfterMs("client-a", 211)).toBe(0);
      limiter.fail("client-a", 211);
      expect(limiter.retryAfterMs("client-a", 211)).toBe(0);
    });

    it("starts a fresh window only after both the window and lock have expired", () => {
      const limiter = new AttemptLimiter(2, 100, 200);
      limiter.fail("client-a", 0);
      limiter.fail("client-a", 10);
      limiter.fail("client-a", 211);
      expect(limiter.retryAfterMs("client-a", 211)).toBe(0);
      limiter.fail("client-a", 212);
      expect(limiter.retryAfterMs("client-a", 212)).toBe(200);
    });

    it("prunes expired unlocked entries when recording a new failure", () => {
      const limiter = new AttemptLimiter(5, 100, 50, 3);
      limiter.fail("old-a", 0);
      limiter.fail("old-b", 0);
      limiter.fail("new-a", 200);
      const entries = (limiter as unknown as { entries: Map<string, unknown> }).entries;
      expect(entries.has("old-a")).toBe(false);
      expect(entries.has("old-b")).toBe(false);
      expect(entries.has("new-a")).toBe(true);
    });

    it("keeps the map bounded and applies a shared overflow bucket", () => {
      const limiter = new AttemptLimiter(2, 1_000, 500, 3);
      limiter.fail("client-a", 0);
      limiter.fail("client-b", 0);
      limiter.fail("client-c", 0);
      limiter.fail("client-d", 1);
      const entries = (limiter as unknown as { entries: Map<string, unknown> }).entries;
      expect(entries.size).toBeLessThanOrEqual(3);
      expect(limiter.retryAfterMs("untracked-client", 2)).toBeGreaterThan(0);
    });

    it("checks the overflow lock after a tracked client's stale record expires", () => {
      const limiter = new AttemptLimiter(2, 100, 500, 3);
      limiter.fail("client-a", 0);
      limiter.fail("client-b", 0);
      limiter.fail("overflow-a", 1);
      limiter.fail("overflow-a", 2);

      // client-a's per-key record is stale, but the shared overflow bucket is locked.
      expect(limiter.retryAfterMs("client-a", 200)).toBe(302);
    });

    it("never evicts active per-client locks to make room", () => {
      const limiter = new AttemptLimiter(2, 1_000, 500, 3);
      limiter.fail("locked-a", 0);
      limiter.fail("locked-a", 1);
      limiter.fail("locked-b", 0);
      limiter.fail("locked-b", 1);
      limiter.fail("overflow-a", 2);
      limiter.fail("overflow-a", 3);
      expect(limiter.retryAfterMs("locked-a", 4)).toBeGreaterThan(0);
      expect(limiter.retryAfterMs("locked-b", 4)).toBeGreaterThan(0);
      expect(limiter.retryAfterMs("another-untracked-client", 4)).toBeGreaterThan(0);
      const entries = (limiter as unknown as { entries: Map<string, unknown> }).entries;
      expect(entries.size).toBe(3);
    });

    it("never returns a negative retry duration and reset removes a client record", () => {
      const limiter = new AttemptLimiter(2, 100, 50);
      limiter.fail("client-a", 0);
      limiter.fail("client-a", 1);
      const entries = (limiter as unknown as { entries: Map<string, unknown> }).entries;
      expect(entries.has("client-a")).toBe(true);
      expect(limiter.retryAfterMs("client-a", 52)).toBe(0);
      limiter.reset("client-a");
      expect(entries.has("client-a")).toBe(false);
    });

    it("rejects a maxEntries value that cannot reserve an overflow slot", () => {
      expect(() => new AttemptLimiter(5, 100, 100, 1)).toThrow(RangeError);
    });
  });

  it("sets HttpOnly and Secure cookie flags for HTTPS", () => {
    const cookie = buildSessionCookie("signed-token", true);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=None");
  });

  it("rejects cross-site state-changing requests and non-JSON bodies", () => {
    expect(checkStateChangingRequest("POST", new Headers({
      "sec-fetch-site": "cross-site",
      "content-type": "application/json",
    })).ok).toBe(false);
    expect(checkStateChangingRequest("POST", new Headers({
      "sec-fetch-site": "same-origin",
      "content-type": "text/plain",
    })).ok).toBe(false);
    expect(checkStateChangingRequest("POST", new Headers({
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    })).ok).toBe(true);
  });
});
