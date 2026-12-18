import { requireOwnerApi } from "@/lib/auth";
import { db } from "@/db";
import { memories } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { logEvent, logEventStrict } from "@/lib/audit";
import { getPolicy } from "@/lib/policy";
import { containsLikelySecret, sanitizeMemoryForDisplay, validateMemoryContent } from "@/lib/memory-core";
import { asString, asStringArray } from "@/lib/types";

export const dynamic = "force-dynamic";

const KINDS = new Set(["fact", "preference", "project", "note", "decision", "procedure", "episode"]);

async function listMemories() {
  const rows = await db.select().from(memories).orderBy(desc(memories.pinned), desc(memories.importance), desc(memories.id)).limit(200);
  return rows.map(sanitizeMemoryForDisplay);
}

function deniedPolicy() {
  return Response.json({ ok: false, error: "الكتابة في الذاكرة معطّلة في السياسة الأمنية." }, { status: 403 });
}

export async function GET(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  return Response.json({ ok: true, memories: await listMemories() });
}

export async function POST(request: Request) {
  const denied = await requireOwnerApi(request);
  if (denied) return denied;
  const policy = await getPolicy();
  if (!policy.memory_write.enabled) return deniedPolicy();

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: "طلب JSON غير صالح." }, { status: 400 });
  }
  const action = asString(body.action, "save");

  if (action === "delete") {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      return Response.json({ ok: false, error: "معرّف غير صالح" }, { status: 400 });
    }
    await logEventStrict("MEMORY_DELETE_REQUESTED", { actor: "owner", severity: "notice", detail: { id, channel: "owner_ui" } });
    const deleted = await db.delete(memories).where(eq(memories.id, id)).returning({ id: memories.id });
    await logEvent("MEMORY_DELETED", { actor: "owner", severity: "notice", detail: { id, existed: deleted.length > 0 } });
    return Response.json({ ok: true, memories: await listMemories() });
  }

  if (action === "pin") {
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id < 1 || typeof body.pinned !== "boolean") {
      return Response.json({ ok: false, error: "بيانات التثبيت غير صالحة" }, { status: 400 });
    }
    await logEventStrict("MEMORY_PIN_REQUESTED", { actor: "owner", severity: "notice", detail: { id, pinned: body.pinned, channel: "owner_ui" } });
    await db.update(memories).set({ pinned: body.pinned }).where(eq(memories.id, id));
    await logEvent("MEMORY_PINNED", { actor: "owner", detail: { id, pinned: body.pinned } });
    return Response.json({ ok: true, memories: await listMemories() });
  }

  if (action !== "save") {
    return Response.json({ ok: false, error: "إجراء ذاكرة غير معروف." }, { status: 400 });
  }

  const checked = validateMemoryContent(body.content);
  if (!checked.ok) return Response.json({ ok: false, error: checked.reason }, { status: 400 });
  const kindRaw = asString(body.kind, "fact");
  const kind = KINDS.has(kindRaw) ? kindRaw : "fact";
  const tags = asStringArray(body.tags).map((tag) => tag.trim().slice(0, 40)).filter(Boolean).slice(0, 8);
  const rationale = asString(body.rationale).trim().slice(0, 1000) || null;
  const projectKey = asString(body.projectKey).trim().slice(0, 120) || null;
  if ([...tags, rationale ?? "", projectKey ?? ""].some(containsLikelySecret)) {
    return Response.json({ ok: false, error: "رُفض الحفظ لأن أحد حقول المصدر أو الوسوم يشبه بيانات اعتماد سرية." }, { status: 400 });
  }
  const now = new Date();
  const validFromRaw = asString(body.validFrom).trim();
  const validUntilRaw = asString(body.validUntil).trim();
  const validFrom = validFromRaw ? new Date(validFromRaw) : now;
  const validUntil = validUntilRaw ? new Date(validUntilRaw) : null;
  if (Number.isNaN(validFrom.getTime()) || (validUntil && (Number.isNaN(validUntil.getTime()) || validUntil <= validFrom))) {
    return Response.json({ ok: false, error: "الفترة الزمنية للذكرى غير صالحة." }, { status: 400 });
  }

  await logEventStrict("MEMORY_SAVE_REQUESTED", {
    actor: "owner",
    severity: "notice",
    detail: { kind, tags, channel: "owner_ui", contentLength: checked.content.length },
  });
  const [row] = await db.insert(memories).values({
    kind,
    content: checked.content,
    tags,
    sourceType: "owner_explicit",
    sourceRef: "owner-ui",
    rationale,
    projectKey,
    confidence: 100,
    importance: 70,
    verificationStatus: "owner_confirmed",
    securityClass: "internal",
    validFrom,
    validUntil,
    recordedAt: now,
  }).returning({ id: memories.id });
  await logEvent("MEMORY_SAVED_BY_OWNER", {
    actor: "owner",
    detail: { id: row?.id ?? null, kind, tags, sourceType: "owner_explicit" },
  });
  return Response.json({ ok: true, memories: await listMemories() });
}
