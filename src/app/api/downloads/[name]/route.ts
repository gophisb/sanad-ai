import fs from "node:fs";
import path from "node:path";
import { logEvent } from "@/lib/audit";
import { requireOwnerApi } from "@/lib/auth";
import { listReleases, releasesDir } from "@/lib/releases";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ name: string }> };

/** Owner-only download of a release archive (exact-name allowlist from releases/). */
export async function GET(request: Request, { params }: Ctx) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const { name } = await params;
  const release = listReleases().find((item) => item.name === name);
  if (!release) return Response.json({ ok: false, error: "الملف غير موجود" }, { status: 404 });

  const data = new Uint8Array(fs.readFileSync(path.join(releasesDir(), release.name)));
  await logEvent("RELEASE_DOWNLOADED", { actor: "owner", detail: { name: release.name, bytes: release.bytes } });
  return new Response(data, {
    headers: {
      "content-type": release.name.endsWith(".zip") ? "application/zip" : "text/plain; charset=utf-8",
      "content-disposition": `attachment; filename="${release.name}"`,
      "content-length": String(data.byteLength),
      "cache-control": "no-store",
    },
  });
}
