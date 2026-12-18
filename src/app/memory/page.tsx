import { requireOwnerPage } from "@/lib/auth-page";
import { desc } from "drizzle-orm";
import MemoryManager from "@/components/MemoryManager";
import { db } from "@/db";
import { memories } from "@/db/schema";
import type { MemoryJson } from "@/lib/view";
import { sanitizeMemoryForDisplay } from "@/lib/memory-core";

export const dynamic = "force-dynamic";

export default async function MemoryPage() {
  await requireOwnerPage();
  const rows = await db
    .select()
    .from(memories)
    .orderBy(desc(memories.pinned), desc(memories.id))
    .limit(200);
  const initial = JSON.parse(JSON.stringify(rows.map(sanitizeMemoryForDisplay))) as MemoryJson[];

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-black text-slate-50">الذاكرة</h1>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          ذاكرة طويلة الأمد تحت سيطرة المالك بالكامل: لا تُحفظ أي معلومة تلقائياً دون طلبك، وتُعرض معها جهة المصدر ودرجة الثقة وحالة التحقق،
          ويمكنك التثبيت أو الحذف في أي وقت. كل عملية تُسجَّل في سجل التدقيق.
        </p>
      </header>
      <MemoryManager initial={initial} />
    </div>
  );
}
