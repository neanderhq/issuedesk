import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pool } from 'pg';
import { withWorkspaceLock, WorkspaceBusyError } from '../server/locks.ts';

function lockFixture(t, { acquired = true, released = true, checkoutError, handshake } = {}) {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql:///workspace_lock_fixture';
  t.after(() => {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  });

  const acquire = t.mock.fn(async () => ({ rows: [{ acquired }] }));
  const unlock = t.mock.fn(async () => ({ rows: [{ released }] }));
  const release = t.mock.fn();
  const checkout = t.mock.method(Pool.prototype, 'connect', async function () {
    assert.equal(this.options.max, 1);
    assert.equal(this.options.connectionTimeoutMillis, 10000);
    await handshake;
    if (checkoutError) throw checkoutError;
    return {
      query(sql) {
        if (sql.startsWith('SELECT pg_try_advisory_lock(')) return acquire();
        assert.match(sql, /^SELECT pg_advisory_unlock\(/);
        return unlock();
      },
      release,
    };
  });
  return { acquire, unlock, release, checkout };
}

test('callers fail promptly while a cold lock connection is opening', async t => {
  const handshake = Promise.withResolvers();
  const { checkout } = lockFixture(t, { handshake: handshake.promise });
  const first = withWorkspaceLock(async () => 'saved');
  try {
    await assert.rejects(withWorkspaceLock(async () => assert.fail('Workspace lock was already in use')), WorkspaceBusyError);
    assert.equal(checkout.mock.callCount(), 1);
  } finally { handshake.resolve(); }
  assert.equal(await first, 'saved');
});

test('the workspace lock reports a busy checkout without calling the operation', async t => {
  const { acquire, unlock, release } = lockFixture(t, { checkoutError: new Error('fixture timeout') });
  const operation = t.mock.fn();
  await assert.rejects(withWorkspaceLock(operation), WorkspaceBusyError);
  assert.equal(operation.mock.callCount(), 0);
  assert.equal(acquire.mock.callCount(), 0);
  assert.equal(unlock.mock.callCount(), 0);
  assert.equal(release.mock.callCount(), 0);
});

test('the workspace lock returns an unlocked session to the pool when busy', async t => {
  const { acquire, unlock, release } = lockFixture(t, { acquired: false });
  const operation = t.mock.fn();
  await assert.rejects(withWorkspaceLock(operation), WorkspaceBusyError);
  assert.equal(operation.mock.callCount(), 0);
  assert.equal(acquire.mock.callCount(), 1);
  assert.equal(unlock.mock.callCount(), 0);
  assert.deepEqual(release.mock.calls.map(call => call.arguments), [[false]]);
});

test('the workspace lock releases the session when the operation fails', async t => {
  const { unlock, release } = lockFixture(t);
  const failure = new Error('fixture operation failed');
  await assert.rejects(withWorkspaceLock(async () => { throw failure; }), error => error === failure);
  assert.equal(unlock.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls.map(call => call.arguments), [[false]]);
});

test('the workspace lock discards a session whose unlock is unconfirmed', async t => {
  const { unlock, release } = lockFixture(t, { released: false });
  assert.equal(await withWorkspaceLock(async () => 'saved'), 'saved');
  assert.equal(unlock.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls.map(call => call.arguments), [[true]]);
});
