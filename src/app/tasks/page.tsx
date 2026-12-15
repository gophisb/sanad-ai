import { requireOwnerPage } from "@/lib/auth-page";
import Link from "next/link";
import { listTasks } from "@/lib/engine";
import { STATUS_LABELS } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  await requireOwnerPage();
  const tasks = await listTasks(80);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-black text-slate-50">المهام</h1>
        <p className="mt-1 text-xs text-slate-400">
          كل مهمة حالة دائمة في قاعدة البيانات: خطواتها، موافقاتها، نتائجها، وأخطاؤها. يمكن
          استئناف أي مهمة بعد إغلاق التطبيق.
        </p>
      </header>

      {tasks.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-white/10 p-8 text-center text-sm text-slate-400">
          لا توجد مهام بعد. ابدأ من <Link href="/" className="text-emerald-300 underline">مركز القيادة</Link>.
        </p>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03]">
          <table className="w-full text-right text-xs">
            <thead className="bg-white/[0.04] text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">#</th>
                <th className="px-4 py-3 font-medium">العنوان</th>
                <th className="px-4 py-3 font-medium">النية</th>
                <th className="px-4 py-3 font-medium">المخطِّط</th>
                <th className="px-4 py-3 font-medium">الحالة</th>
                <th className="px-4 py-3 font-medium">التاريخ</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.id} className="border-t border-white/5 hover:bg-white/[0.03]">
                  <td className="px-4 py-3 text-slate-500">{task.id}</td>
                  <td className="px-4 py-3">
                    <Link href={`/tasks/${task.id}`} className="text-slate-100 hover:text-emerald-300">
                      {task.title}
                    </Link>
                    <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">{task.command}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-400">{task.intent}</td>
                  <td className="px-4 py-3 text-slate-400">{task.planner}</td>
                  <td className="px-4 py-3 text-slate-300">
                    {STATUS_LABELS[task.status] ?? task.status}
                  </td>
                  <td className="px-4 py-3 text-slate-500">
                    {new Date(task.createdAt).toLocaleString("ar", {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
