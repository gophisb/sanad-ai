#!/usr/bin/env node
/**
 * COMMANDER AI — least-privilege application role (B2-1).
 *
 * Run ONCE with the owner/migration role (the one that runs `npx drizzle-kit push`):
 *   OWNER_DATABASE_URL=postgresql://postgres:***@127.0.0.1:5432/app_db \
 *   APP_ROLE=commander_app APP_PASSWORD='a-long-random-password' \
 *   node scripts/db/least-privilege.mjs
 *
 * Then start the app with DATABASE_URL pointing at APP_ROLE. The app role can
 * read/write application tables and APPEND to the audit trail, but it cannot
 * update/delete audit rows, disable the audit triggers, or create objects.
 */
import pg from "pg";

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(2);
}

const ownerUrl = process.env.OWNER_DATABASE_URL || process.env.DATABASE_URL;
const role = process.env.APP_ROLE || "commander_app";
const password = process.env.APP_PASSWORD || "";
if (!ownerUrl) fail("OWNER_DATABASE_URL (or DATABASE_URL) is required");
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) fail("APP_ROLE must match ^[a-z_][a-z0-9_]{0,62}$");
if (password.length < 16 || password.includes("\u0000")) fail("APP_PASSWORD must be at least 16 characters");

const ident = `"${role}"`;
const literal = (value) => `'${String(value).replace(/'/g, "''")}'`;
const APP_TABLES = ["settings", "tasks", "task_steps", "memories", "documents"];

const statements = [
  ["role exists", `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${literal(role)}) THEN CREATE ROLE ${ident}; END IF; END $$`],
  ["login without elevated attributes", `ALTER ROLE ${ident} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${literal(password)}`],
  ["schema usage", `GRANT USAGE ON SCHEMA public TO ${ident}`],
  ["reset table privileges", `REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${ident}`],
  ["application tables (read/write)", `GRANT SELECT, INSERT, UPDATE, DELETE ON ${APP_TABLES.join(", ")} TO ${ident}`],
  ["audit trail (select + append only)", `GRANT SELECT, INSERT ON audit_events TO ${ident}`],
  ["sequences", `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${ident}`],
];
const optional = [["no object creation in schema public", "REVOKE CREATE ON SCHEMA public FROM PUBLIC"]];

async function main() {
  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  try {
    for (const [label, sql] of statements) {
      await owner.query(sql);
      console.log(`✓ ${label}`);
    }
    for (const [label, sql] of optional) {
      try {
        await owner.query(sql);
        console.log(`✓ ${label}`);
      } catch (error) {
        console.warn(`! ${label}: ${error.message}`);
      }
    }
  } finally {
    await owner.end();
  }

  const appUrl = new URL(ownerUrl);
  appUrl.username = role;
  appUrl.password = password;
  const app = new pg.Client({ connectionString: appUrl.toString() });
  await app.connect();
  let ok = true;
  try {
    await app.query("SELECT count(*) FROM tasks");
    console.log("✓ self-check: app role can read application tables");
    for (const [label, sql] of [
      ["cannot UPDATE audit_events", "UPDATE audit_events SET event = event WHERE false"],
      ["cannot DELETE audit_events", "DELETE FROM audit_events WHERE false"],
      ["cannot disable the audit triggers", "ALTER TABLE audit_events DISABLE TRIGGER ALL"],
    ]) {
      try {
        await app.query(sql);
        ok = false;
        console.error(`✗ self-check: ${label} — statement unexpectedly succeeded`);
      } catch {
        console.log(`✓ self-check: ${label}`);
      }
    }
  } finally {
    await app.end();
  }
  if (!ok) process.exit(1);
  appUrl.password = "****";
  console.log(`\nStart the app with:\n  DATABASE_URL=${appUrl.toString()}`);
}

main().catch((error) => {
  console.error(`✗ ${error.message}`);
  process.exit(1);
});
