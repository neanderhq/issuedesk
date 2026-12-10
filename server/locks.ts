import { Pool, type PoolClient } from "pg";

export class WorkspaceBusyError extends Error {}

let lockPool: Pool | undefined;
let lockInUse = false;

function getLockPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  if (!lockPool) {
    // Keep workspace locks off the application pool and allow a normal database handshake.
    lockPool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
    lockPool.on("error", () => console.error("[database] idle lock connection lost"));
  }
  return lockPool;
}

export async function withWorkspaceLock<T>(operation: () => Promise<T>) {
  const pool = getLockPool();
  if (lockInUse) throw new WorkspaceBusyError();
  lockInUse = true;
  let client: PoolClient | undefined;
  let reusable = false;
  try {
    try {
      client = await pool.connect();
    } catch {
      throw new WorkspaceBusyError();
    }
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
    try { client?.release(!reusable); }
    finally { lockInUse = false; }
  }
}
