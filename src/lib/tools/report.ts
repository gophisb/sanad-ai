import crypto from "node:crypto";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { eq } from "drizzle-orm";
import { asString, type ToolInputPreparation, type ToolSpec } from "@/lib/types";

function nowLabel(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function prepareReport(input: Record<string, unknown>, ctx: Parameters<NonNullable<ToolSpec["prepareInput"]>>[1]): ToolInputPreparation {
  const usable = ctx.previous.filter((item) => item.summary.trim().length > 0);
  if (usable.length === 0) return { ok: false, error: "لا توجد نتائج سابقة لبناء التقرير." };

  const title = asString(input.title).trim() || ctx.taskTitle;
  const body = usable
    .map((item) => {
      const markdown = asString(item.data?.markdown);
      const section = [`### ${item.idx + 1}. ${item.title}`, "", `> ${item.summary}`, ""];
      if (markdown.length > 0) section.push(markdown, "");
      return section.join("\n");
    })
    .join("\n");

  const content = [
    `# ${title}`,
    "",
    `- **مهمة رقم:** #${ctx.taskId}`,
    `- **الطلب الأصلي:** ${ctx.command}`,
    `- **تاريخ الإنشاء:** ${nowLabel(ctx.taskCreatedAt ?? new Date(0))}`,
    "- **أُنشئ بواسطة:** COMMANDER AI — مسار محلي أولاً",
    "",
    "## الملخص التنفيذي",
    "",
    ...usable.map((item) => `- ${item.title}: ${item.summary}`),
    "",
    "## التفاصيل",
    "",
    body,
    "## ملاحظة أمنية",
    "",
    "أُنتج هذا التقرير بعد المرور عبر بوابة السياسة والموافقات وسُجّلت جميع خطواته في سجل التدقيق.",
    "",
  ].join("\n");

  return { ok: true, input: { ...input, title, content } };
}

export const reportCreate: ToolSpec = {
  name: "report.create",
  title: "إنشاء تقرير",
  description:
    "يبني تقريراً بصيغة Markdown من نتائج الخطوات السابقة ويحفظه في قاعدة البيانات. محتوى التقرير يُجهّز قبل أي موافقة ولا يكتب على القرص.",
  risk: "safe",
  section: "report_write",
  inputs: ["title"],
  retrySafety: "reconcile_first",
  async reconcile(input, ctx) {
    const [row] = await db.select().from(documents)
      .where(eq(documents.idempotencyKey, ctx.executionKey)).limit(1);
    if (!row) return null;
    const actualHash = crypto.createHash("sha256").update(row.content, "utf8").digest("hex");
    const expectedTitle = asString(input.title).trim() || ctx.taskTitle;
    const expectedContent = asString(input.content);
    if (row.actionFingerprint !== ctx.executionFingerprint || row.taskId !== ctx.taskId ||
        row.title !== expectedTitle || row.content !== expectedContent) {
      return { ok: false, summary: "عُثر على تقرير سابق بهوية أو محتوى مختلف؛ أُوقفت الإعادة منعاً لإنشاء نسخة مكررة.", error: "report idempotency conflict" };
    }
    return {
      ok: true,
      summary: `تمت مطابقة التقرير السابق «${row.title}» (#${row.id}) دون إنشاء نسخة جديدة.`,
      data: { documentId: row.id, title: row.title, markdown: row.content, chars: row.content.length, contentHash: actualHash },
    };
  },
  prepareInput(input, ctx) {
    return prepareReport(input, ctx);
  },
  async run(input, ctx) {
    if (!ctx.policy.report_write.enabled) {
      return { ok: false, summary: "إنشاء التقارير معطّل في السياسة.", error: "report_write disabled" };
    }
    const title = asString(input.title).trim() || ctx.taskTitle;
    const content = asString(input.content);
    if (content.trim().length === 0) {
      return { ok: false, summary: "محتوى التقرير غير موجود.", error: "prepared report content missing" };
    }

    try {
      const [inserted] = await db
        .insert(documents)
        .values({
          taskId: ctx.taskId,
          title,
          content,
          idempotencyKey: ctx.executionKey,
          actionFingerprint: ctx.executionFingerprint,
        })
        .onConflictDoNothing({ target: documents.idempotencyKey })
        .returning({ id: documents.id });
      const [row] = inserted
        ? await db.select().from(documents).where(eq(documents.id, inserted.id)).limit(1)
        : await db.select().from(documents).where(eq(documents.idempotencyKey, ctx.executionKey)).limit(1);
      if (!row || row.actionFingerprint !== ctx.executionFingerprint || row.taskId !== ctx.taskId ||
          row.title !== title || row.content !== content) {
        return { ok: false, summary: "تعارضت هوية التقرير مع أثر موجود؛ لم تُنشأ نسخة ثانية.", error: "report idempotency conflict" };
      }
      return {
        ok: true,
        summary: `تم إنشاء التقرير «${row.title}» وحفظه (${row.content.split("\n").length} سطر).`,
        data: {
          documentId: row.id,
          title: row.title,
          markdown: row.content,
          chars: row.content.length,
          contentHash: crypto.createHash("sha256").update(row.content, "utf8").digest("hex"),
        },
      };
    } catch (error) {
      return {
        ok: false,
        summary: "تعذّر حفظ التقرير.",
        error: error instanceof Error ? error.message : "insert failed",
      };
    }
  },
  requiresVerification: true,
  async verify(_input, ctx, result) {
    const data = result.data ?? {};
    const documentId = typeof data.documentId === "number" ? data.documentId : 0;
    const expectedHash = typeof data.contentHash === "string" ? data.contentHash : "";
    if (documentId <= 0 || !expectedHash) {
      return { ok: false, summary: "نتيجة التقرير لا تحتوي المعرف وبصمة المحتوى." };
    }
    const [row] = await db.select().from(documents).where(eq(documents.id, documentId)).limit(1);
    if (!row) return { ok: false, summary: "التقرير غير موجود في قاعدة البيانات بعد إنشائه." };
    const actualHash = crypto.createHash("sha256").update(row.content, "utf8").digest("hex");
    const valid = row.taskId === ctx.taskId && actualHash === expectedHash;
    return {
      ok: valid,
      summary: valid ? "تم التحقق من حفظ التقرير وربطه بالمهمة ومطابقة محتواه." : "التقرير المحفوظ لا يطابق المهمة أو بصمة المحتوى.",
      evidence: { documentId, taskId: row.taskId, expectedHash, actualHash },
    };
  },
};
