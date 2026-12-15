import { requireOwnerApi } from "@/lib/auth";
import { listTasks } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const rows = await listTasks(60);
  return Response.json({ ok: true, tasks: rows });
}
