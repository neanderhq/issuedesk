import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
let database: NodePgDatabase<typeof schema> | undefined;

/** Two saves that wait for each other: the database has undone this one completely, so it can run again. */
const undone = (error: unknown) => ["40P01", "40001"].includes(((error as { cause?: { code?: string } })?.cause ?? error as { code?: string })?.code ?? "");

function againWhenUndone(own: NodePgDatabase<typeof schema>) {
  const once = own.transaction.bind(own);
  own.transaction = async (work, config) => {
    for (let left = 3; ; left -= 1) {
      try { return await once(work, config); }
      catch (error) { if (!left || !undone(error)) throw error; }
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.random() * 60));
    }
  };
  return own;
}

// Lazy: builds do not need credentials or a live database.
export function getDb() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  if (!database) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 10000 });
    // Idle clients can disappear during database recovery. The pool replaces them.
    // Logging the pg Client/Error object can expose connection/session data.
    pool.on("error", () => console.error("[database] idle connection lost"));
    database = againWhenUndone(drizzle(pool, { schema }));
  }
  return database;
}
