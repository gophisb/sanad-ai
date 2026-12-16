import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
  __commanderTaskLockPool?: Pool;
};

// Keep application queries and long-lived advisory locks in separate pools.
// A runner holds its lock connection while issuing ordinary queries through
// the application pool; sharing a small pool can exhaust every connection.
export const pool =
  globalForDb.__arenaNextJsPostgresqlPool ??
  new Pool({
    connectionString: databaseUrl,
    max: 10,
  });

export const taskLockPool =
  globalForDb.__commanderTaskLockPool ??
  new Pool({
    connectionString: databaseUrl,
    max: 5,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__arenaNextJsPostgresqlPool = pool;
  globalForDb.__commanderTaskLockPool = taskLockPool;
}

export const db = drizzle(pool);
