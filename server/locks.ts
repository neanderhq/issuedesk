import { Pool, type PoolClient } from "pg";

export class WorkspaceBusyError extends Error {}

let lockPool: Pool | undefined;

function getLockPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  if (!lockPool) {
    // Advisory lock checkout has its own capacity and short deadline.
    lockPool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 250 });
    lockPool.on("error", () => console.error("[database] idle lock connection lost"));
  }
  return lockPool;
}

export async function withWorkspaceLock<T>(operation: () => Promise<T>) {
  const pool = getLockPool();
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch {
    throw new WorkspaceBusyError();
  }
  let reusable = false;
  try {
    const { rows: [lock] } = await client.query<{ acquired: boolean }>("SELECT pg_try_advisory_lock(914728331) AS acquired");
    if (!lock.acquired) {
      reusable = true;
      throw new WorkspaceBusyError();
    }
    try {
      return await operation();
    } finally {
      const { rows: [lock] } = await client.query<{ released: boolean }>("SELECT pg_advisory_unlock(914728331) AS released");
      reusable = lock.released;
    }
  } finally {
    // Discard the session if acquisition or unlock left its state uncertain.
    client.release(!reusable);
  }
}
