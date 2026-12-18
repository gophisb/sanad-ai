import { db } from "@/db";
import { memories } from "@/db/schema";
import { and, desc, gt, ilike, isNull, lte, or } from "drizzle-orm";
import { containsLikelySecret, memorySearchTerms, rankMemoryRows, validateMemoryContent } from "@/lib/memory-core";
import { asNumber, asString, asStringArray, type ToolSpec } from "@/lib/types";

const KINDS = new Set(["fact", "preference", "project", "note", "decision", "procedure", "episode"]);

function optionalDate(value: unknown): Date | null | undefined {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export const memorySave: ToolSpec = {
  name: "memory.save",
  title: "حفظ في الذاكرة",
  description: "يحفظ معلومة صريحة يطلب المالك حفظها بعد اجتياز موافقة بوابة الأمان، مع المصدر والثقة والسياق والفترة الزمنية.",
  risk: "sensitive",
  section: "memory_write",
  inputs: ["content", "kind", "tags", "rationale", "projectKey", "validFrom", "validUntil"],
  async run(input, ctx) {
    if (!ctx.policy.memory_write.enabled) {
      return { ok: false, summary: "الكتابة في الذاكرة معطّلة في السياسة.", error: "memory_write disabled" };
    }
    const checked = validateMemoryContent(input.content);
    if (!checked.ok) return { ok: false, summary: checked.reason, error: "memory_candidate_rejected" };

    const kindRaw = asString(input.kind, "fact");
    const kind = KINDS.has(kindRaw) ? kindRaw : "fact";
    const tags = asStringArray(input.tags).map((tag) => tag.trim().slice(0, 40)).filter(Boolean).slice(0, 8);
    const rationale = asString(input.rationale).trim().slice(0, 1000) || null;
    const projectKey = asString(input.projectKey).trim().slice(0, 120) || null;
    if ([...tags, rationale ?? "", projectKey ?? ""].some(containsLikelySecret)) {
      return { ok: false, summary: "رُفض الحفظ لأن أحد حقول المصدر أو الوسوم يشبه بيانات اعتماد سرية.", error: "memory_metadata_rejected" };
    }
    const now = new Date();
    const validFromParsed = optionalDate(input.validFrom);
    const validUntil = optionalDate(input.validUntil);
    if (validFromParsed === undefined || validUntil === undefined) {
      return { ok: false, summary: "الفترة الزمنية للذكرى غير صالحة.", error: "invalid_memory_dates" };
    }
    const validFrom = validFromParsed ?? now;
    if (validUntil && validUntil <= validFrom) {
      return { ok: false, summary: "الفترة الزمنية للذكرى غير صالحة.", error: "invalid_memory_dates" };
    }

    try {
      const [row] = await db
        .insert(memories)
        .values({
          kind,
          content: checked.content,
          tags,
          sourceTaskId: ctx.taskId,
          sourceType: "owner_command",
          sourceRef: `task:${ctx.taskId}`,
          rationale,
          projectKey,
          confidence: 95,
          importance: 60,
          verificationStatus: "owner_confirmed",
          securityClass: "internal",
          validFrom,
          validUntil,
          recordedAt: now,
        })
        .returning({ id: memories.id });
      return {
        ok: true,
        summary: `تم حفظ المعلومة في الذاكرة (#${row?.id ?? "?"}) مع مصدرها وفترتها الزمنية.`,
        data: { memoryId: row?.id ?? null, kind, tags, sourceType: "owner_command", verificationStatus: "owner_confirmed" },
      };
    } catch (error) {
      return {
        ok: false,
        summary: "تعذّر حفظ المعلومة.",
        error: error instanceof Error ? error.message : "insert failed",
      };
    }
  },
};

export const memoryRecall: ToolSpec = {
  name: "memory.recall",
  title: "استرجاع من الذاكرة",
  description: "يبحث في الذاكرة العربية مع ترتيب بحسب صلة المحتوى والمصدر والثقة والأهمية والصلاحية الزمنية، مع استبعاد السجلات المنتهية والمستبدلة والمحتوى الشبيه بالأسرار.",
  risk: "safe",
  section: "none",
  inputs: ["query", "limit"],
  async run(input) {
    const query = asString(input.query).trim();
    const limit = Math.min(Math.max(asNumber(input.limit, 8), 1), 25);
    try {
      const { terms } = memorySearchTerms(query);
      const now = new Date();
      const active = [
        isNull(memories.supersededBy),
        lte(memories.validFrom, now),
        or(isNull(memories.validUntil), gt(memories.validUntil, now)),
      ];
      const textMatch = terms.length
        ? or(...terms.flatMap((term) => [
            ilike(memories.content, `%${term}%`),
            ilike(memories.rationale, `%${term}%`),
            ilike(memories.projectKey, `%${term}%`),
          ]))
        : undefined;
      const where = textMatch ? and(...active, textMatch) : and(...active);
      const candidates = await db
        .select()
        .from(memories)
        .where(where)
        .orderBy(desc(memories.pinned), desc(memories.importance), desc(memories.confidence), desc(memories.id))
        .limit(100);
      // Legacy rows are treated as untrusted and secret-like content is never surfaced.
      const safeCandidates = candidates.filter((row) => {
        const metadata = [row.rationale ?? "", row.projectKey ?? "", ...(row.tags ?? [])].join(" ");
        return !containsLikelySecret(row.content) &&
          !containsLikelySecret(metadata) &&
          ["public", "internal"].includes(row.securityClass);
      });
      const rows = rankMemoryRows(query, safeCandidates).slice(0, limit);

      const markdown = rows.length === 0
        ? "لا توجد عناصر نشطة ومطابقة في الذاكرة."
        : rows.map((row) =>
            `- **#${row.id}** [${row.kind}] ${row.content} — المصدر: ${row.sourceType}; التحقق: ${row.verificationStatus}; الثقة: ${row.confidence}/100${row.projectKey ? `; المشروع: ${row.projectKey}` : ""}${row.rationale ? `; السبب/السياق: ${row.rationale}` : ""}`,
          ).join("\n");

      return {
        ok: true,
        summary: rows.length === 0 ? "لا توجد عناصر نشطة ومطابقة في الذاكرة." : `تم استرجاع ${rows.length} عنصراً بعد فحص المصدر والصلاحية.`,
        data: {
          markdown,
          items: rows.map((row) => ({
            id: row.id,
            kind: row.kind,
            content: row.content,
            tags: row.tags,
            sourceType: row.sourceType,
            sourceRef: row.sourceRef,
            rationale: row.rationale,
            projectKey: row.projectKey,
            confidence: row.confidence,
            importance: row.importance,
            verificationStatus: row.verificationStatus,
            validFrom: row.validFrom,
            validUntil: row.validUntil,
            createdAt: row.createdAt,
          })),
        },
      };
    } catch (error) {
      return {
        ok: false,
        summary: "تعذّر استرجاع الذاكرة.",
        error: error instanceof Error ? error.message : "query failed",
      };
    }
  },
};
