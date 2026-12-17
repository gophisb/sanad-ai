import { requireOwnerApi } from "@/lib/auth";
import { db } from "@/db";
import { memories } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { logEvent, logEventStrict } from "@/lib/audit";
import { asString, asStringArray } from "@/lib/types";
import { getPolicy } from "@/lib/policy";

export const dynamic = "force-dynamic";

const KINDS = new Set(["fact", "preference", "project", "note"]);

export async function GET(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const rows = await db.select().from(memories).orderBy(desc(memories.pinned), desc(memories.id)).limit(200);
  return Response.json({ ok: true, memories: rows });
}

export async function POST(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const action = asString(body.action, "save");

  // Deletion remains available for owner privacy even when memory writes are disabled.
  if (action !== "delete") {
    const policy = await getPolicy();
    if (!policy.memory_write.enabled) {
      return Response.json(
        { ok: false, error: "الكتابة في الذاكرة معطّلة في السياسة الأمنية." },
        { status: 403 },
      );
    }
  }

  if (action === "delete") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return Response.json({ ok: false, error: "معرّف غير صالح" }, { status: 400 });
    }
    await logEventStrict("MEMORY_DELETE_REQUESTED", { actor: "owner", severity: "notice", detail: { id } });
    await db.delete(memories).where(eq(memories.id, id));
    await logEvent("MEMORY_DELETED", { actor: "owner", severity: "notice", detail: { id } });
    const rows = await db.select().from(memories).orderBy(desc(memories.pinned), desc(memories.id)).limit(200);
    return Response.json({ ok: true, memories: rows });
  }

  if (action === "pin") {
    const id = Number(body.id);
    const pinned = Boolean(body.pinned);
    if (!Number.isFinite(id)) {
      return Response.json({ ok: false, error: "معرّف غير صالح" }, { status: 400 });
    }
    await logEventStrict("MEMORY_PIN_REQUESTED", { actor: "owner", severity: "notice", detail: { id, pinned } });
    await db.update(memories).set({ pinned }).where(eq(memories.id, id));
    await logEvent("MEMORY_PINNED", { actor: "owner", detail: { id, pinned } });
    const rows = await db.select().from(memories).orderBy(desc(memories.pinned), desc(memories.id)).limit(200);
    return Response.json({ ok: true, memories: rows });
  }

  const content = asString(body.content).trim();
  if (content.length < 3) {
    return Response.json({ ok: false, error: "المحتوى قصير جداً" }, { status: 400 });
  }
  const kindRaw = asString(body.kind, "fact");
  const kind = KINDS.has(kindRaw) ? kindRaw : "fact";
  const tags = asStringArray(body.tags).slice(0, 8);
  await logEventStrict("MEMORY_SAVE_REQUESTED", { actor: "owner", severity: "notice", detail: { kind, tags } });
  const [row] = await db
    .insert(memories)
    .values({ kind, content: content.slice(0, 4000), tags })
    .returning();
  await logEvent("MEMORY_SAVED_BY_OWNER", {
    actor: "owner",
    detail: { id: row?.id ?? null, kind, tags },
  });
  const rows = await db.select().from(memories).orderBy(desc(memories.pinned), desc(memories.id)).limit(200);
  return Response.json({ ok: true, memories: rows });
}
