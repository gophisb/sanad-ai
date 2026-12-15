import { spawnSync } from "node:child_process";
import { Client } from "pg";
import { AUDIT_GUARD_SQL } from "../../src/lib/dbguard";

const DEFAULT_URL = "postgresql://postgres:postgres@127.0.0.1:5432/commander_test";

/** Recreate the disposable test database, push the schema and install DB guards. */
export default async function setup(): Promise<void> {
  const url = new URL(process.env.TEST_DATABASE_URL ?? DEFAULT_URL);
  const dbName = url.pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+$/.test(dbName) || !dbName.includes("test")) {
    throw new Error(`Refusing to reset "${dbName}": test database names must contain "test".`);
  }

  const adminUrl = new URL(url.toString());
  adminUrl.pathname = "/postgres";
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${dbName}`);
  } finally {
    await admin.end();
  }

  const push = spawnSync(
    "npx",
    ["drizzle-kit", "push", "--config=drizzle.test.config.ts", "--force"],
    { env: { ...process.env, TEST_DATABASE_URL: url.toString() }, encoding: "utf8", timeout: 180_000 },
  );
  if (push.status !== 0) {
    throw new Error(`drizzle-kit push failed:\n${push.stdout}\n${push.stderr}`);
  }

  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(AUDIT_GUARD_SQL);
  } finally {
    await client.end();
  }
}
