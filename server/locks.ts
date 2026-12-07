import { getDb } from "./db";

export class WorkspaceBusyError extends Error {}

export async function withWorkspaceLock<T>(operation: () => Promise<T>) {
  const client = await getDb().$client.connect();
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
