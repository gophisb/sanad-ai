import path from "node:path";
import { defineConfig } from "vitest/config";

/** Tests run against a dedicated, disposable database — never app_db. */
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:5432/commander_test";

export default defineConfig({
  resolve: {
    alias: [{ find: /^@\//, replacement: `${path.resolve(process.cwd(), "src")}/` }],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/setup/global.ts"],
    setupFiles: ["tests/setup/env.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 180_000,
    env: { DATABASE_URL: TEST_DATABASE_URL, TEST_DATABASE_URL, NODE_ENV: "test" },
  },
});
