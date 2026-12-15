import { requireOwnerApi } from "@/lib/auth";
import { providerInfo } from "@/lib/llm";
import { getPolicy, updatePolicy } from "@/lib/policy";
import { installedSearchProvider } from "@/lib/tools/web";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const policy = await getPolicy();
  return Response.json({
    ok: true,
    policy,
    provider: providerInfo(policy.cloud_model.provider),
    searchProvider: installedSearchProvider(),
  });
}

export async function PATCH(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const policy = await updatePolicy(body);
    return Response.json({ ok: true, policy });
  } catch (error) {
    return Response.json(
      { ok: false, error: error instanceof Error ? error.message : "تعذّر تحديث السياسة" },
      { status: 400 },
    );
  }
}
