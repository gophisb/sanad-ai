import { desc } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { asNumber, type ToolSpec } from "@/lib/types";

const STATUS_AR: Record<string, string> = {
  pending: "بالانتظار",
  running: "قيد التنفيذ",
  awaiting_approval: "بانتظار الموافقة",
  paused: "متوقفة مؤقتاً",
  done: "مكتملة",
  failed: "فاشلة",
  blocked: "محجوبة",
  cancelled: "ملغاة",
};

/** task.list — read-only view of the durable task history (no file access). */
export const taskList: ToolSpec = {
  name: "task.list",
  title: "عرض المهام السابقة",
  description: "يعرض آخر المهام وحالاتها من سجل المهام الدائم (قراءة فقط من قاعدة البيانات).",
  risk: "safe",
  section: "none",
  inputs: ["limit"],
  retrySafety: "safe_retry",
  async run(input, ctx) {
    const limit = Math.min(Math.max(asNumber(input.limit, 10), 1), 50);
    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        intent: tasks.intent,
        createdAt: tasks.createdAt,
      })
      .from(tasks)
      .orderBy(desc(tasks.id))
      .limit(limit + 1);
    const listed = rows.filter((row) => row.id !== ctx.taskId).slice(0, limit);
    const counts: Record<string, number> = {};
    for (const row of listed) counts[row.status] = (counts[row.status] ?? 0) + 1;

    const markdown =
      listed.length === 0
        ? "لا توجد مهام سابقة."
        : [
            "| # | المهمة | النية | الحالة | التاريخ |",
            "| --- | --- | --- | --- | --- |",
            ...listed.map(
              (row) =>
                `| ${row.id} | ${row.title.replace(/\|/g, "\\|")} | ${row.intent} | ${STATUS_AR[row.status] ?? row.status} | ${row.createdAt.toISOString().slice(0, 16).replace("T", " ")} |`,
            ),
          ].join("\n");

    return {
      ok: true,
      summary:
        listed.length === 0
          ? "لا توجد مهام سابقة."
          : `آخر ${listed.length} مهمة: ${Object.entries(counts)
              .map(([status, count]) => `${STATUS_AR[status] ?? status} ${count}`)
              .join("، ")}.`,
      data: {
        tasks: listed.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
        counts,
        markdown,
      },
    };
  },
};
