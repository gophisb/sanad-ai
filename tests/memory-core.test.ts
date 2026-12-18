import { describe, expect, it } from "vitest";
import { memorySearchTerms, rankMemoryRows, sanitizeMemoryForDisplay, validateMemoryContent } from "@/lib/memory-core";

const base = {
  kind: "fact",
  tags: ["سند", "مشروع"],
  pinned: false,
  confidence: 80,
  importance: 60,
  sourceType: "owner_explicit",
  verificationStatus: "owner_confirmed",
  securityClass: "internal",
};

describe("memory core — candidate safety", () => {
  it("accepts ordinary Arabic knowledge and preserves the original text", () => {
    const content = "أفضل أن يحتفظ سند بسبب القرار وتاريخه ومصدره.";
    expect(validateMemoryContent(content)).toEqual({ ok: true, content });
  });

  it.each([
    "API_KEY=sk-proj-12345678901234567890",
    "password: very-secret-password-value",
    "Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature",
    "ghp_abcdefghijklmnopqrstuvwxyz1234567890",
    "AIza123456789012345678901234567890123456",
    "sk_live_12345678901234567890",
    "-----BEGIN PRIVATE KEY-----",
  ])("rejects likely credentials: %s", (content) => {
    expect(validateMemoryContent(content).ok).toBe(false);
  });

  it("redacts secret-like legacy rows before exposing them to the owner UI", () => {
    const row = sanitizeMemoryForDisplay({
      id: 9,
      kind: "note",
      content: "API_KEY=sk-proj-12345678901234567890",
      tags: ["credential"],
      rationale: "private",
      projectKey: "sanad",
      securityClass: "internal",
    });
    expect(row.redacted).toBe(true);
    expect(row.content).toContain("محتوى محجوب");
    expect(row.tags).toEqual([]);
    expect(row.rationale).toBeNull();
  });

  it("rejects invalid and oversized content", () => {
    expect(validateMemoryContent("x").ok).toBe(false);
    expect(validateMemoryContent("x".repeat(4001)).ok).toBe(false);
    expect(validateMemoryContent(null).ok).toBe(false);
  });
});

describe("memory core — Arabic retrieval ranking", () => {
  it("normalizes Arabic query text without changing stored content", () => {
    const result = memorySearchTerms("مَاذَا تَتَذَكَّرُ عَنِ الْمَشَارِيع؟");
    expect(result.normalized).toContain("المشاريع");
    expect(result.terms.length).toBeGreaterThan(0);
  });

  it("ranks exact phrase and matching rationale above unrelated records", () => {
    const rows = [
      { ...base, id: 1, content: "يفضل سند التقارير المختصرة", rationale: null },
      { ...base, id: 2, content: "قرار الذاكرة: حفظ سبب القرار ومصدره", rationale: "حتى يمكن مراجعة سبب اختيار التصميم" },
      { ...base, id: 3, content: "معلومة عن الطقس", rationale: null },
    ];
    const ranked = rankMemoryRows("سبب القرار ومصدره", rows);
    expect(ranked[0].id).toBe(2);
  });

  it("does not return expired or superseded memories", () => {
    const rows = [
      { ...base, id: 1, content: "معلومة سارية", validUntil: null, supersededBy: null },
      { ...base, id: 2, content: "معلومة منتهية", validUntil: "2020-01-01T00:00:00.000Z", supersededBy: null },
      { ...base, id: 3, content: "معلومة استبدلت", validUntil: null, supersededBy: 4 },
      { ...base, id: 4, content: "معلومة مستقبلية", validFrom: "2099-01-01T00:00:00.000Z", validUntil: null, supersededBy: null },
    ];
    expect(rankMemoryRows("", rows).map((row) => row.id)).toEqual([1]);
  });

  it("uses pinned, verified and confidence metadata without treating it as certainty", () => {
    const rows = [
      { ...base, id: 1, content: "قرار عام", confidence: 30, importance: 30, verificationStatus: "unverified" },
      { ...base, id: 2, content: "قرار مثبت", confidence: 95, importance: 90, pinned: true, verificationStatus: "independently_verified" },
    ];
    expect(rankMemoryRows("قرار", rows)[0].id).toBe(2);
  });
});
