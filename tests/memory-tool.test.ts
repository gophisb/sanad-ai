import { afterEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { memories } from "@/db/schema";
import { eq, inArray } from "drizzle-orm";
import { memoryRecall } from "@/lib/tools/memory";

let insertedIds: number[] = [];

afterEach(async () => {
  if (insertedIds.length) await db.delete(memories).where(inArray(memories.id, insertedIds));
  insertedIds = [];
});

describe("memory tool — persistent retrieval", () => {
  it("returns active matching facts and excludes expired, superseded and secret-like legacy rows", async () => {
    const now = new Date();
    const rows = await db.insert(memories).values([
      {
        kind: "decision",
        content: "قرار مشروع سند: الاحتفاظ بسبب القرار ومصدره في الذاكرة.",
        tags: ["sanad-memory-integration"],
        sourceType: "owner_explicit",
        sourceRef: "test:memory-tool",
        rationale: "لضمان مراجعة القرار لاحقاً.",
        projectKey: "sanad-memory-integration",
        confidence: 100,
        importance: 90,
        verificationStatus: "owner_confirmed",
        securityClass: "internal",
        validFrom: now,
        recordedAt: now,
      },
      {
        kind: "fact",
        content: "قرار مشروع سند قديم منتهي الصلاحية.",
        tags: [],
        sourceType: "legacy",
        confidence: 50,
        importance: 50,
        verificationStatus: "unverified",
        securityClass: "internal",
        validFrom: new Date("2020-01-01T00:00:00.000Z"),
        validUntil: new Date("2021-01-01T00:00:00.000Z"),
        recordedAt: new Date("2020-01-01T00:00:00.000Z"),
      },
      {
        kind: "fact",
        content: "قرار مشروع سند API_KEY=sk-proj-12345678901234567890",
        tags: [],
        sourceType: "legacy",
        confidence: 50,
        importance: 50,
        verificationStatus: "unverified",
        securityClass: "internal",
        validFrom: now,
        recordedAt: now,
      },
      {
        kind: "fact",
        content: "قرار مشروع سند تم استبداله.",
        tags: [],
        sourceType: "legacy",
        confidence: 50,
        importance: 50,
        verificationStatus: "unverified",
        securityClass: "internal",
        validFrom: now,
        recordedAt: now,
        supersededBy: 999999,
      },
    ]).returning({ id: memories.id });
    insertedIds = rows.map((row) => row.id);

    const result = await memoryRecall.run({ query: "قرار مشروع سند سبب القرار ومصدره", limit: 10 }, {} as never);
    expect(result.ok).toBe(true);
    const items = result.data?.items as { id: number; sourceType: string; verificationStatus: string }[];
    expect(items.map((item) => item.id)).toContain(rows[0].id);
    expect(items.map((item) => item.id)).not.toContain(rows[1].id);
    expect(items.map((item) => item.id)).not.toContain(rows[2].id);
    expect(items.map((item) => item.id)).not.toContain(rows[3].id);
    expect(items.find((item) => item.id === rows[0].id)).toMatchObject({
      sourceType: "owner_explicit",
      verificationStatus: "owner_confirmed",
    });
  });
});
