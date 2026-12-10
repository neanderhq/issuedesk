import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolClient } from "pg";
import * as schema from "./schema";

export class WorkspaceBusyError extends Error {}

let lockPool: Pool | undefined;
const lockUsers = { immediate: false, revocation: false };
type Transaction = Parameters<Parameters<NodePgDatabase<typeof schema>["transaction"]>[0]>[0];

function getLockPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  if (!lockPool) {
    // One connection can hold the lock while a revocation joins PostgreSQL's wait queue.
    lockPool = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 10000 });
    lockPool.on("error", () => console.error("[database] idle lock connection lost"));
  }
  return lockPool;
}

export async function withWorkspaceLock<T>(operation: (transaction: Transaction) => Promise<T>, waitMilliseconds = 0) {
  const pool = getLockPool();
  const deadline = Date.now() + waitMilliseconds;
  const lane = waitMilliseconds > 0 ? "revocation" : "immediate";
  if (lockUsers.revocation || (lane === "immediate" && lockUsers.immediate)) throw new WorkspaceBusyError();
  lockUsers[lane] = true;
  let client: PoolClient | undefined;
  try {
    try {
      client = await pool.connect();
    } catch {
      throw new WorkspaceBusyError();
    }
    return await drizzle(client, { schema }).transaction(async (transaction) => {
      if (waitMilliseconds) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new WorkspaceBusyError();
        await transaction.execute(sql`SELECT set_config('lock_timeout', ${`${remaining}ms`}, true)`);
        try {
          await transaction.execute(sql`SELECT pg_advisory_xact_lock(914728331)`);
        } catch (error) {
          const cause = error instanceof Error ? error.cause ?? error : error;
          if ((cause as { code?: string })?.code === "55P03") throw new WorkspaceBusyError();
          throw error;
        }
        await transaction.execute(sql`SELECT set_config('lock_timeout', '0', true)`);
      } else {
        const { rows: [lock] } = await transaction.execute<{ acquired: boolean }>(
          sql`SELECT pg_try_advisory_xact_lock(914728331) AS acquired`,
        );
        if (!lock.acquired) throw new WorkspaceBusyError();
      }
      return operation(transaction);
    });
  } finally {
    try { client?.release(); }
    finally { lockUsers[lane] = false; }
  }
}
