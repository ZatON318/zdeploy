import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

type Database = PostgresJsDatabase<typeof schema>;

/**
 * Lazy singleton. Keeping the connection out of module scope means the panel
 * can be imported during `next build` without a live database.
 */
const globalForDb = globalThis as unknown as {
  __zdeploySql?: ReturnType<typeof postgres>;
  __zdeployDb?: Database;
};

export function getDb(): Database {
  if (globalForDb.__zdeployDb) {
    return globalForDb.__zdeployDb;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env first.");
  }

  const sql = postgres(connectionString, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
  });

  const db = drizzle(sql, { schema });
  globalForDb.__zdeploySql = sql;
  globalForDb.__zdeployDb = db;
  return db;
}

export async function closeDb(): Promise<void> {
  await globalForDb.__zdeploySql?.end({ timeout: 5 });
  globalForDb.__zdeploySql = undefined;
  globalForDb.__zdeployDb = undefined;
}

export * from "./schema";
