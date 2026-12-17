import { db } from "@/db";
import { memories } from "@/db/schema";
import { desc, ilike, or } from "drizzle-orm";
import { logEvent, logEventStrict } from "@/lib/audit";
import { asNumber, asString, asStringArray, type ToolSpec } from "@/lib/types";

const KINDS = new Set(["fact", "preference", "project", "note"]);

export const memorySave: ToolSpec = {
  name: "memory.save",
  title: "حفظ في الذاكرة",
  description: "يحفظ معلومة يوافق عليها المالك في الذاكرة طويلة الأمد مع تصنيف ووسوم.",
  risk: "sensitive",
  section: "memory_write",
  inputs: ["content", "kind", "tags"],
  async run(input, ctx) {
    if (!ctx.policy.memory_write.enabled) {
      return { ok: false, summary: "الكتابة في الذاكرة معطّلة في السياسة.", error: "memory_write disabled" };
    }
    const content = asString(input.content).trim();
    if (content.length < 3) {
      return { ok: false, summary: "المحتوى قصير جداً للحفظ.", error: "content too short" };
    }
    const kindRaw = asString(input.kind, "fact");
    const kind = KINDS.has(kindRaw) ? kindRaw : "fact";
    const tags = asStringArray(input.tags).slice(0, 8);

    try {
      await logEventStrict("MEMORY_SAVE_REQUESTED", {
        actor: "owner",
        severity: "notice",
        detail: { source: "agent_tool", taskId: ctx.taskId, kind, tags, contentLength: Math.min(content.length, 4000) },
      });
      const [row] = await db
        .insert(memories)
        .values({ kind, content: content.slice(0, 4000), tags, sourceTaskId: ctx.taskId })
        .returning({ id: memories.id });
      await logEvent("MEMORY_SAVED_BY_AGENT", {
        actor: "owner",
        severity: "notice",
        detail: { id: row?.id ?? null, sourceTaskId: ctx.taskId, kind, tags },
      });
      return {
        ok: true,
        summary: `تم حفظ المعلومة في الذاكرة (#${row?.id ?? "?"}).`,
        data: { memoryId: row?.id ?? null, kind, tags },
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
  description: "يسترجع عناصر الذاكرة طويلة الأمد وفق سياسة قراءة مستقلة وموافقة المالك عند الحاجة.",
  risk: "sensitive",
  section: "memory_read",
  inputs: ["query", "limit"],
  async run(input) {
    const query = asString(input.query).trim();
    const limit = Math.min(Math.max(asNumber(input.limit, 8), 1), 25);
    try {
      const tokens = query
        .split(/\s+/)
        .map((token) => token.replace(/^(ال|و|ب|ل|عن|في)/u, "").trim())
        .filter((token) => token.length > 2)
        .slice(0, 6);
      const terms = [query, ...tokens].filter((term) => term.length > 0);
      const conditions = terms.flatMap((term) => [
        ilike(memories.content, `%${term}%`),
        ilike(memories.kind, `%${term}%`),
      ]);

      const rows =
        conditions.length > 0
          ? await db
              .select()
              .from(memories)
              .where(or(...conditions))
              .orderBy(desc(memories.pinned), desc(memories.id))
              .limit(limit)
          : await db
              .select()
              .from(memories)
              .orderBy(desc(memories.pinned), desc(memories.id))
              .limit(limit);

      const markdown =
        rows.length === 0
          ? "لا توجد عناصر مطابقة في الذاكرة."
          : rows
              .map(
                (row) =>
                  `- **#${row.id}** [${row.kind}] ${row.content}${row.tags.length ? ` _(${row.tags.join(", ")})_` : ""}`,
              )
              .join("\n");

      return {
        ok: true,
        summary:
          rows.length === 0
            ? "لا توجد عناصر مطابقة في الذاكرة."
            : `تم استرجاع ${rows.length} عنصراً من الذاكرة.`,
        data: {
          markdown,
          items: rows.map((row) => ({
            id: row.id,
            kind: row.kind,
            content: row.content,
            tags: row.tags,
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
