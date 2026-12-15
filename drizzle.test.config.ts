import { defineConfig } from "drizzle-kit";

/** Schema push target for the disposable test database (see tests/setup/global.ts). */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  dbCredentials: {
    url:
      process.env.TEST_DATABASE_URL ??
      "postgresql://postgres:postgres@127.0.0.1:5432/commander_test",
  },
});
