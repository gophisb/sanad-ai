import crypto from "node:crypto";

/**
 * B2-6 — tamper-evident audit export.
 * hash_i = sha256(hash_{i-1} + "\n" + canonical(row_i)), hash_0 = 64 zeros.
 * Because the trail is append-only and the chain deterministic, an older
 * export's head must reappear unchanged inside any newer export.
 * Mirror implementation (no dependencies): scripts/verify-audit-export.mjs
 */
export const AUDIT_EXPORT_FORMAT = "commander-audit-export";
export const GENESIS_HASH = "0".repeat(64);

export type ChainRow = {
  id: number;
  ts: string;
  actor: string;
  event: string;
  severity: string;
  detail: unknown;
};

export type ChainEntry = ChainRow & { prev: string; hash: string };

export function stableStringify(value: unknown): string {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

export function canonicalRow(row: ChainRow): string {
  return stableStringify({
    id: row.id,
    ts: row.ts,
    actor: row.actor,
    event: row.event,
    severity: row.severity,
    detail: row.detail ?? {},
  });
}

export function chainHash(prev: string, row: ChainRow): string {
  return crypto.createHash("sha256").update(`${prev}\n${canonicalRow(row)}`, "utf8").digest("hex");
}

export function buildChain(rows: ChainRow[]): { entries: ChainEntry[]; head: string } {
  let prev = GENESIS_HASH;
  const entries = rows.map((row) => {
    const hash = chainHash(prev, row);
    const entry: ChainEntry = { ...row, prev, hash };
    prev = hash;
    return entry;
  });
  return { entries, head: prev };
}

export function verifyChain(
  entries: ChainEntry[],
  expectedHead?: string,
): { ok: boolean; head: string; brokenAt?: number; reason?: string } {
  let prev = GENESIS_HASH;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.prev !== prev) return { ok: false, head: prev, brokenAt: index, reason: "broken link" };
    const hash = chainHash(prev, entry);
    if (hash !== entry.hash) return { ok: false, head: prev, brokenAt: index, reason: "content altered" };
    prev = hash;
  }
  if (expectedHead !== undefined && expectedHead !== prev) {
    return { ok: false, head: prev, reason: "head mismatch" };
  }
  return { ok: true, head: prev };
}

export function toJsonl(entries: ChainEntry[], head: string, generatedAt: string): string {
  const header = {
    type: AUDIT_EXPORT_FORMAT,
    version: 1,
    generatedAt,
    count: entries.length,
    head,
    algorithm: 'sha256(prev + "\\n" + canonical(row)); genesis = 64 zeros',
  };
  return `${[JSON.stringify(header), ...entries.map((entry) => JSON.stringify(entry))].join("\n")}\n`;
}
