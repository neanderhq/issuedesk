import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import { WorkspaceBusyError } from "./locks";
import * as schema from "./schema";
let database: (NodePgDatabase<typeof schema> & { $client: Pool }) | undefined;
let signupPrecheckPool: Pool | undefined;
// Lazy: builds do not need credentials or a live database.
export function getDb() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  if (!database) {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 10000 });
    // Idle clients can disappear during database recovery. The pool replaces them.
    // Logging the pg Client/Error object can expose connection/session data.
    pool.on("error", () => console.error("[database] idle connection lost"));
    database = drizzle(pool, { schema });
  }
  return database;
}

export async function withSignupPrecheck<T>(operation: (db: NodePgDatabase<typeof schema>) => Promise<T>) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  if (!signupPrecheckPool) {
    // Keep eligibility checks independent of shared queries and advisory locks.
    signupPrecheckPool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 250 });
    signupPrecheckPool.on("error", () => console.error("[database] idle signup precheck connection lost"));
  }
  let client: PoolClient;
  try {
    client = await signupPrecheckPool.connect();
  } catch {
    throw new WorkspaceBusyError();
  }
  try {
    return await operation(drizzle(client, { schema }));
  } finally {
    client.release();
  }
}
