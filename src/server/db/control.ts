import "server-only";
import { Pool } from "pg";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./control-schema";
import { env } from "../env";

export type ControlDb = NodePgDatabase<typeof schema>;

const g = globalThis as unknown as { __controlPool?: Pool; __controlDb?: ControlDb };

export function controlPool(): Pool {
  if (!g.__controlPool) {
    g.__controlPool = new Pool({ connectionString: env().CONTROL_DATABASE_URL, max: 10 });
    g.__controlPool.on("error", (e) => console.error("[control-db] idle client error", e.message));
  }
  return g.__controlPool;
}

export function controlDb(): ControlDb {
  if (!g.__controlDb) g.__controlDb = drizzle(controlPool(), { schema });
  return g.__controlDb;
}

export { schema as c };
