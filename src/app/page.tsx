import { requireOwnerPage } from "@/lib/auth-page";
import Console from "@/components/Console";
import { recentEvents } from "@/lib/audit";
import { getTaskDetail, listTasks } from "@/lib/engine";
import { providerInfo } from "@/lib/llm";
import { getPolicy } from "@/lib/policy";
import type { AuditJson, TaskDetailJson } from "@/lib/view";

export const dynamic = "force-dynamic";

const EXAMPLES = [
  "حلّل ملف المبيعات وأنشئ تقريراً",
  "اقرأ رسائل البريد ولخّصها في تقرير",
  "أجرِ تدقيقاً هندسياً للمشروع",
  "احفظ معلومة: أفضّل التقارير المختصرة",
  "ماذا تتذكر عن تفضيلاتي؟",
  "ابحث في الإنترنت عن أحدث إصدارات Next.js",
];

export default async function HomePage() {
  await requireOwnerPage();
  const policy = await getPolicy();
  const info = providerInfo(policy.cloud_model.provider);
  const latest = await listTasks(1);
  const detail = latest.length > 0 ? await getTaskDetail(latest[0].id) : null;
  const events = await recentEvents(12);

  const initialTask = detail
    ? (JSON.parse(JSON.stringify(detail)) as TaskDetailJson)
    : null;
  const initialEvents = JSON.parse(JSON.stringify(events)) as AuditJson[];

  return (
    <Console
      provider={{
        name: info.name,
        label: info.label,
        model: info.model,
        configured: info.configured,
        destinationHost: info.destinationHost,
        destinationPath: info.destinationPath,
        requestMethod: info.requestMethod,
        authHeaderName: info.authHeaderName,
      }}
      policy={policy}
      initialTask={initialTask}
      initialEvents={initialEvents}
      examples={EXAMPLES}
    />
  );
}
