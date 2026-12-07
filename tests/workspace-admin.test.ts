import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "pg";
import { getDb } from "../server/db";
import { withWorkspaceAdminLock } from "../server/http";

type Transaction = Parameters<Parameters<typeof withWorkspaceAdminLock>[1]>[0];

test("a queued restore is denied after the caller loses the Admin role", { timeout: 1000 }, async (t) => {
  t.mock.method(Client.prototype, "connect", async () => {});
  t.mock.method(Client.prototype, "end", async () => {});
  const queued = Promise.withResolvers<void>();
  const acquired = Promise.withResolvers<void>();
  t.mock.method(Client.prototype, "query", async () => {
    queued.resolve();
    await acquired.promise;
  });
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://test.invalid/workspace";
  t.after(() => {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  });

  const caller = { role: "Admin" };
  const target = { active: false, role: "Member" };
  const access = {
    membership: { id: "caller", workspaceId: "workspace", role: caller.role },
    session: { user: { id: "user" } },
  };
  const lockedRead = async (strength: string) => {
    assert.equal(strength, "no key update");
    return [{ role: caller.role }];
  };
  const db = {
    select: () => ({ from: () => ({ where: () => ({ for: lockedRead }) }) }),
  } as unknown as Transaction;
  const transaction = t.mock.method(getDb(), "transaction", async <T>(operation: (db: Transaction) => Promise<T>) => operation(db));
  const restore = t.mock.fn(async () => {
    target.active = true;
    return Response.json(target);
  });

  const pending = withWorkspaceAdminLock(access, restore);
  try {
    assert.equal(await Promise.race([queued.promise, pending]), undefined);
    assert.equal(transaction.mock.callCount(), 0);
    caller.role = "Member";
  } finally {
    acquired.resolve();
  }

  assert.equal((await pending).status, 403);
  assert.equal(transaction.mock.callCount(), 1);
  assert.equal(restore.mock.callCount(), 0);
  assert.deepEqual(target, { active: false, role: "Member" });
});
