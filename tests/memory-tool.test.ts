import { afterEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { memories } from "@/db/schema";
import { inArray } from "drizzle-orm";
import { memoryRecall, memorySave } from "@/lib/tools/memory";
import { defaultPolicy } from "@/lib/policy";

let insertedIds: number[] = [];

afterEach(async () => {
  if (insertedIds.length) await db.delete(memories).where(inArray(memories.id, insertedIds));
  insertedIds = [];
});

describe("memory tool — candidate controls", () => {
  const context = {
    taskId: 44,
    taskTitle: "اختبار",
    command: "اختبار",
    previous: [],
    policy: defaultPolicy(),
  };

  it("rejects credential-like content before writing", async () => {
    const result = await memorySave.run({ content: "API_KEY=sk-proj-12345678901234567890" }, context);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("memory_candidate_rejected");
    expect(await db.select().from(memories).where(inArray(memories.sourceTaskId, [44]))).toHaveLength(0);
  });

  it("rejects secret-like metadata and malformed validity dates", async () => {
    const metadata = await memorySave.run(
      { content: "تفضيل تقارير مختصرة", rationale: "API_KEY=sk-proj-12345678901234567890" },
      context,
    );
    expect(metadata.ok).toBe(false);
    expect(metadata.error).toBe("memory_metadata_rejected");

    const date = await memorySave.run(
      { content: "تفضيل تقارير مختصرة", validFrom: "not-a-date" },
      context,
    );
    expect(date.ok).toBe(false);
    expect(date.error).toBe("invalid_memory_dates");
  });

  it("refuses writes when the owner disables the memory section", async () => {
    const policy = defaultPolicy();
    policy.memory_write.enabled = false;
    const result = await memorySave.run(
      { content: "معلومة اختبارية صالحة" },
      { ...context, policy },
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe("memory_write disabled");
  });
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
        content: "قرار مشروع سند معلومة مستقبلية.",
        tags: [],
        sourceType: "legacy",
        confidence: 50,
        importance: 50,
        verificationStatus: "unverified",
        securityClass: "internal",
        validFrom: new Date("2099-01-01T00:00:00.000Z"),
        recordedAt: now,
      },
      {
        kind: "fact",
        content: "سجل مرجعي غير مرتبط بموضوع البحث.",
        tags: [],
        sourceType: "legacy",
        confidence: 50,
        importance: 50,
        verificationStatus: "unverified",
        securityClass: "internal",
        validFrom: now,
        recordedAt: now,
      },
    ]).returning({ id: memories.id });
    const [superseded] = await db.insert(memories).values({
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
      supersededBy: rows[3].id,
    }).returning({ id: memories.id });
    insertedIds = [...rows.map((row) => row.id), superseded.id];

    const result = await memoryRecall.run({ query: "قرار مشروع سند سبب القرار ومصدره", limit: 10 }, {} as never);
    expect(result.ok).toBe(true);
    const items = result.data?.items as { id: number; sourceType: string; verificationStatus: string }[];
    expect(items.map((item) => item.id)).toContain(rows[0].id);
    expect(items.map((item) => item.id)).not.toContain(rows[1].id);
    expect(items.map((item) => item.id)).not.toContain(rows[2].id);
    expect(items.map((item) => item.id)).not.toContain(superseded.id);
    expect(items.find((item) => item.id === rows[0].id)).toMatchObject({
      sourceType: "owner_explicit",
      verificationStatus: "owner_confirmed",
    });
  });
});
