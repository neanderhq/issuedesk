import { Pool, type PoolClient } from "pg";
import { setTimeout as delay } from "node:timers/promises";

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

export async function withWorkspaceLock<T>(operation: () => Promise<T>, waitMilliseconds = 0) {
  const pool = getLockPool();
  const deadline = Date.now() + waitMilliseconds;
  while (lockInUse && Date.now() < deadline) {
    await delay(Math.min(50, Math.max(1, deadline - Date.now())));
  }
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
    if (waitMilliseconds) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        reusable = true;
        throw new WorkspaceBusyError();
      }
      await client.query("SELECT set_config('lock_timeout', $1, false)", [`${remaining}ms`]);
      try {
        await client.query("SELECT pg_advisory_lock(914728331)");
      } catch (error) {
        if ((error as { code?: string }).code === "55P03") throw new WorkspaceBusyError();
        throw error;
      } finally {
        await client.query("RESET lock_timeout");
      }
    } else {
      const { rows: [lock] } = await client.query<{ acquired: boolean }>("SELECT pg_try_advisory_lock(914728331) AS acquired");
      if (!lock.acquired) {
        reusable = true;
        throw new WorkspaceBusyError();
      }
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
