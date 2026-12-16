import { defineConfig } from "drizzle-kit";
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/control-schema.ts",
  out: "./drizzle/control",
});
