import { describe, expect, it } from "vitest";
import {
  createSearchApprovalScope,
  matchesSearchApprovalScope,
} from "@/lib/external-approval-scope";

const destination = { provider: "tavily", host: "api.tavily.com" };
const approvedAt = new Date("2026-12-18T12:00:00.000Z");
const digest = "request-digest";

describe("external search approval scope", () => {
  it("creates a complete, non-secret approval snapshot", () => {
    expect(createSearchApprovalScope(destination, digest, approvedAt)).toEqual({
      provider: destination.provider,
      host: destination.host,
      requestDigest: digest,
      approvedAt: approvedAt.toISOString(),
    });
  });

  it("accepts only the exact approved provider, host, request, and timestamp", () => {
    const snapshot = createSearchApprovalScope(destination, digest, approvedAt);
    expect(matchesSearchApprovalScope(snapshot, destination, digest, approvedAt)).toBe(true);
  });

  it.each([
    ["provider", { ...destination, provider: "brave" }, digest, approvedAt],
    ["host", { ...destination, host: "api.search.brave.com" }, digest, approvedAt],
    ["query/request digest", destination, "different-request-digest", approvedAt],
    ["approval timestamp", destination, digest, new Date("2026-12-18T12:00:01.000Z")],
  ])("rejects a changed %s", (_dimension, changedDestination, changedDigest, changedAt) => {
    const snapshot = createSearchApprovalScope(destination, digest, approvedAt);
    expect(matchesSearchApprovalScope(snapshot, changedDestination, changedDigest, changedAt)).toBe(false);
  });

  it("fails closed when the snapshot or current scope is incomplete", () => {
    expect(matchesSearchApprovalScope(null, destination, digest, approvedAt)).toBe(false);
    expect(matchesSearchApprovalScope({}, destination, digest, approvedAt)).toBe(false);
    expect(matchesSearchApprovalScope(
      createSearchApprovalScope(destination, digest, approvedAt),
      null,
      digest,
      approvedAt,
    )).toBe(false);
    expect(matchesSearchApprovalScope(
      createSearchApprovalScope(destination, digest, approvedAt),
      destination,
      null,
      approvedAt,
    )).toBe(false);
    expect(matchesSearchApprovalScope(
      createSearchApprovalScope(destination, digest, approvedAt),
      destination,
      digest,
      null,
    )).toBe(false);
  });
});
