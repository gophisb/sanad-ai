import { requireOwnerApi } from "@/lib/auth";
import { recentEvents } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 60), 1), 300);
  const events = await recentEvents(limit);
  return Response.json({ ok: true, events });
}
