import { requireOwnerPage } from "@/lib/auth-page";
import Link from "next/link";
import { notFound } from "next/navigation";
import TaskView from "@/components/TaskView";
import { getTaskDetail } from "@/lib/engine";
import type { TaskDetailJson } from "@/lib/view";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const taskId = Number(id);
  if (!Number.isFinite(taskId)) notFound();
  const detail = await getTaskDetail(taskId);
  if (!detail) notFound();

  const initialTask = JSON.parse(JSON.stringify(detail)) as TaskDetailJson;

  return (
    <div className="space-y-4">
      <Link href="/tasks" className="inline-block text-xs text-slate-400 hover:text-emerald-300">
        ← رجوع إلى قائمة المهام
      </Link>
      <TaskView initialTask={initialTask} />
    </div>
  );
}
