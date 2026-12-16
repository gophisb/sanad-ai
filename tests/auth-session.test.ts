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
