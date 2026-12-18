import { normalizeArabic, searchTokens } from "@/lib/arabic";

export type MemorySourceType =
  | "owner_explicit"
  | "owner_command"
  | "observed_result"
  | "approved_decision"
  | "legacy";

export type MemoryVerification =
  | "unverified"
  | "owner_confirmed"
  | "independently_verified"
  | "disputed";

export type MemoryCandidateCheck =
  | { ok: true; content: string }
  | { ok: false; reason: string };

const SECRET_PATTERNS = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret)\s*[:=]\s*["']?[^\s"']{8,}/i,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}/i,
  /\bsk-[A-Za-z0-9_-]{16,}\b/i,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/i,
  /\bAKIA[0-9A-Z]{16}\b/i,
  /\bxox[baprs]-[A-Za-z0-9-]{16,}\b/i,
  /\bAIza[0-9A-Za-z_-]{30,}\b/i,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/i,
  /\bglpat-[A-Za-z0-9_-]{20,}\b/i,
  /\bnpm_[A-Za-z0-9]{20,}\b/i,
];

/** Conservative credential-pattern screen; not a general-purpose DLP system. */
export function containsLikelySecret(value: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(value));
}

/** Reject likely credentials before they can enter durable memory. */
export function validateMemoryContent(value: unknown): MemoryCandidateCheck {
  if (typeof value !== "string") return { ok: false, reason: "محتوى الذاكرة غير صالح." };
  const content = value.trim();
  if (content.length < 3) return { ok: false, reason: "المحتوى قصير جداً للحفظ." };
  if (content.length > 4000) return { ok: false, reason: "المحتوى أطول من الحد المسموح (4000 حرف)." };
  if (containsLikelySecret(content)) {
    return { ok: false, reason: "يبدو أن المحتوى يتضمن سراً أو بيانات اعتماد؛ رُفض حفظه." };
  }
  return { ok: true, content };
}

/** Conservative Arabic normalization for retrieval only; original text is preserved. */
export function memorySearchTerms(query: string): { normalized: string; terms: string[] } {
  const normalized = normalizeArabic(query);
  const terms = Array.from(new Set(searchTokens(normalized)))
    .filter((term) => term.length >= 2)
    .slice(0, 8);
  return { normalized, terms };
}

export type MemorySearchRow = {
  id: number;
  kind: string;
  content: string;
  tags: string[];
  pinned: boolean;
  rationale?: string | null;
  projectKey?: string | null;
  confidence?: number;
  importance?: number;
  sourceType?: string;
  verificationStatus?: string;
  validFrom?: Date | string | null;
  validUntil?: Date | string | null;
  supersededBy?: number | null;
};

export function rankMemoryRows<T extends MemorySearchRow>(
  query: string,
  rows: T[],
  now = new Date(),
): T[] {
  const { normalized, terms } = memorySearchTerms(query);
  return rows
    .filter((row) => {
      if (row.supersededBy !== null && row.supersededBy !== undefined) return false;
      if (row.validFrom) {
        const start = row.validFrom instanceof Date ? row.validFrom : new Date(row.validFrom);
        if (!Number.isNaN(start.getTime()) && start > now) return false;
      }
      if (row.validUntil) {
        const expiry = row.validUntil instanceof Date ? row.validUntil : new Date(row.validUntil);
        if (!Number.isNaN(expiry.getTime()) && expiry <= now) return false;
      }
      return true;
    })
    .map((row) => {
      const content = normalizeArabic(row.content);
      const rationale = normalizeArabic(row.rationale ?? "");
      const tags = normalizeArabic((row.tags ?? []).join(" "));
      let score = row.pinned ? 4 : 0;
      if (normalized.length >= 3 && content.includes(normalized)) score += 8;
      for (const term of terms) {
        if (content.includes(term)) score += 3;
        if (rationale.includes(term)) score += 2;
        if (tags.includes(term)) score += 1;
      }
      score += Math.max(0, Math.min(100, row.importance ?? 50)) / 100;
      score += Math.max(0, Math.min(100, row.confidence ?? 50)) / 200;
      if (row.verificationStatus === "owner_confirmed") score += 1;
      if (row.verificationStatus === "independently_verified") score += 1.5;
      return { row, score };
    })
    .filter(({ score }) => terms.length === 0 || score > 0)
    .sort((a, b) => b.score - a.score || b.row.id - a.row.id)
    .map(({ row }) => row);
}

export function sanitizeMemoryForDisplay<T extends {
  content: string;
  tags?: string[] | null;
  rationale?: string | null;
  projectKey?: string | null;
  securityClass?: string | null;
}>(row: T): T & { redacted: boolean } {
  const metadata = [row.rationale ?? "", row.projectKey ?? "", ...(row.tags ?? [])].join(" ");
  const unsafe = !["public", "internal"].includes(row.securityClass ?? "") ||
    containsLikelySecret(row.content) ||
    containsLikelySecret(metadata);
  if (!unsafe) return { ...row, redacted: false };
  return {
    ...row,
    content: "[محتوى محجوب لاحتمال احتوائه على بيانات اعتماد أو معلومات غير مصرح بعرضها]",
    tags: [] as T["tags"],
    rationale: null as T["rationale"],
    projectKey: null as T["projectKey"],
    redacted: true,
  };
}
