import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pool } from 'pg';
import { withWorkspaceLock, WorkspaceBusyError } from '../server/locks.ts';

function lockFixture(t, { acquired = true, checkoutError, handshake, revocationError } = {}) {
  const previousDatabaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql:///workspace_lock_fixture';
  t.after(() => {
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  });

  const acquire = t.mock.fn(async () => ({ rows: [{ acquired }] }));
  const commands = [];
  const release = t.mock.fn();
  const checkout = t.mock.method(Pool.prototype, 'connect', async function () {
    assert.equal(this.options.max, 2);
    assert.equal(this.options.connectionTimeoutMillis, 10000);
    await handshake;
    if (checkoutError) throw checkoutError;
    return {
      async query(statement) {
        const sql = statement.text;
        commands.push(sql);
        if (sql.startsWith('SELECT pg_try_advisory_xact_lock(')) return acquire();
        if (revocationError && sql.startsWith('SELECT pg_advisory_xact_lock(')) throw revocationError;
        assert.match(sql, /^(begin|commit|rollback|SELECT set_config\(|SELECT pg_advisory_xact_lock\()/);
        return { rows: [] };
      },
      release,
    };
  });
  return { acquire, commands, release, checkout };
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
  const { acquire, commands, release } = lockFixture(t, { checkoutError: new Error('fixture timeout') });
  const operation = t.mock.fn();
  await assert.rejects(withWorkspaceLock(operation), WorkspaceBusyError);
  assert.equal(operation.mock.callCount(), 0);
  assert.equal(acquire.mock.callCount(), 0);
  assert.deepEqual(commands, []);
  assert.equal(release.mock.callCount(), 0);
});

test('the workspace lock rolls back before returning its connection when busy', async t => {
  const { acquire, commands, release } = lockFixture(t, { acquired: false });
  const operation = t.mock.fn();
  await assert.rejects(withWorkspaceLock(operation), WorkspaceBusyError);
  assert.equal(operation.mock.callCount(), 0);
  assert.equal(acquire.mock.callCount(), 1);
  assert.deepEqual(commands, ['begin', 'SELECT pg_try_advisory_xact_lock(914728331) AS acquired', 'rollback']);
  assert.equal(release.mock.callCount(), 1);
});

test('the workspace lock releases the session when the operation fails', async t => {
  const { commands, release } = lockFixture(t);
  const failure = new Error('fixture operation failed');
  await assert.rejects(withWorkspaceLock(async () => { throw failure; }), error => error === failure);
  assert.equal(commands.at(-1), 'rollback');
  assert.equal(release.mock.callCount(), 1);
});

test('a timed out revocation rolls back the same transaction used for the lock', async t => {
  const { commands, release } = lockFixture(t, { revocationError: Object.assign(new Error(), { code: '55P03' }) });
  await assert.rejects(withWorkspaceLock(async () => assert.fail('Timed out locks must not run writes'), 4000), WorkspaceBusyError);
  assert.deepEqual(commands, [
    'begin', "SELECT set_config('lock_timeout', $1, true)", 'SELECT pg_advisory_xact_lock(914728331)', 'rollback',
  ]);
  assert.equal(release.mock.callCount(), 1);
});
