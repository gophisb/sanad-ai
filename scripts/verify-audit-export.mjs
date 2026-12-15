#!/usr/bin/env node
/**
 * COMMANDER AI — offline verifier for audit exports (JSONL + SHA-256 hash chain).
 * No dependencies. Mirrors src/lib/audit-chain.ts exactly.
 *
 *   node scripts/verify-audit-export.mjs export.jsonl
 *   node scripts/verify-audit-export.mjs older.jsonl --against newer.jsonl
 *
 * Exit codes: 0 = verified, 1 = verification failed, 2 = usage / unreadable file.
 */
import crypto from "node:crypto";
import fs from "node:fs";

const GENESIS = "0".repeat(64);

function stableStringify(value) {
  if (value === undefined || value === null) return "null";
  if (typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
}

function canonicalRow(row) {
  return stableStringify({
    id: row.id, ts: row.ts, actor: row.actor, event: row.event, severity: row.severity, detail: row.detail ?? {},
  });
}

function chainHash(prev, row) {
  return crypto.createHash("sha256").update(`${prev}\n${canonicalRow(row)}`, "utf8").digest("hex");
}

function load(file) {
  const lines = fs.readFileSync(file, "utf8").split("\n").filter((line) => line.trim().length > 0);
  if (lines.length === 0) throw new Error(`${file}: empty file`);
  const header = JSON.parse(lines[0]);
  if (header.type !== "commander-audit-export") throw new Error(`${file}: not a COMMANDER AI audit export`);
  return { file, header, entries: lines.slice(1).map((line) => JSON.parse(line)) };
}

function verify({ file, header, entries }) {
  let prev = GENESIS;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (entry.prev !== prev) return { ok: false, message: `${file}: broken link at entry #${entry.id} (position ${index + 1})` };
    const hash = chainHash(prev, entry);
    if (hash !== entry.hash) return { ok: false, message: `${file}: content altered at entry #${entry.id} (position ${index + 1})` };
    prev = hash;
  }
  if (entries.length !== header.count) return { ok: false, message: `${file}: count mismatch (header ${header.count}, found ${entries.length})` };
  if (prev !== header.head) return { ok: false, message: `${file}: head mismatch — entries removed, added or reordered` };
  return { ok: true, message: `${file}: ✓ ${entries.length} entries verified · head ${prev.slice(0, 16)}…` };
}

const args = process.argv.slice(2);
if (args.length !== 1 && !(args.length === 3 && args[1] === "--against")) {
  console.error("usage: node scripts/verify-audit-export.mjs <export.jsonl> [--against <newer-export.jsonl>]");
  process.exit(2);
}

let exitCode = 0;
try {
  const primary = load(args[0]);
  const first = verify(primary);
  console.log(first.message);
  if (!first.ok) exitCode = 1;
  if (args.length === 3) {
    const newer = load(args[2]);
    const second = verify(newer);
    console.log(second.message);
    if (!second.ok) exitCode = 1;
    if (first.ok && second.ok) {
      const pivot = newer.entries[primary.header.count - 1];
      const samePrefix =
        primary.header.count === 0 ||
        (pivot !== undefined && pivot.hash === primary.header.head && pivot.id === primary.entries.at(-1)?.id);
      if (samePrefix) {
        console.log("✓ the older export is an unaltered prefix of the newer export (no past entry changed or removed)");
      } else {
        console.log("✗ the older export is NOT a prefix of the newer export — history was altered");
        exitCode = 1;
      }
    }
  }
} catch (error) {
  console.error(`✗ ${error instanceof Error ? error.message : String(error)}`);
  exitCode = 2;
}
process.exit(exitCode);
