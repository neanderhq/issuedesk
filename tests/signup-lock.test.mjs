import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { getTableName } from 'drizzle-orm';
import { Client, Pool } from 'pg';
import { POST } from '../app/api/signup/route.ts';
import { user } from '../server/auth-schema.ts';
import { getDb } from '../server/db.ts';

const userTableQuery = `from "${getTableName(user)}"`;

function signupFixture(t, {
  invitationStates = [true],
  initialized = true,
  acquired = false,
  released = true,
  sharedPoolSaturated = false,
  precheckPoolSaturated = false,
  existingUsers = 0,
} = {}) {
  const databaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql:///signup_test';
  t.after(() => {
    if (databaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = databaseUrl;
  });

  const workspaceId = randomUUID();
  const invitationId = randomUUID();
  const email = 'new-member@example.invalid';
  const timestamp = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  t.mock.method(Client.prototype, 'connect', () => assert.fail('Unexpected direct database connection'));
  let invitationChecks = 0;
  const query = t.mock.fn(async ({ text }) => {
    if (text.includes('from "workspaces"')) {
      return { rows: initialized ? [[workspaceId, 'Test workspace', 'TT', timestamp]] : [] };
    }
    if (text.includes('from "invitations"')) {
      const valid = invitationStates[invitationChecks++];
      return { rows: valid ? [[invitationId, workspaceId, email, 'Member', '', expiresAt, timestamp, null, null]] : [] };
    }
    if (text.includes(userTableQuery)) return { rows: [[existingUsers]] };
    assert.fail('Unexpected signup query');
  });
  const poolQuery = Pool.prototype.query;
  t.mock.method(Pool.prototype, 'query', function (...args) {
    // Send queries through pg's checkout path when simulating shared-pool saturation.
    return sharedPoolSaturated ? poolQuery.apply(this, args) : query(...args);
  });
  const precheckRelease = t.mock.fn();
  const release = t.mock.fn();
  const acquire = t.mock.fn(async (sql) => {
    assert.match(sql, /\bpg_try_advisory_lock\(/);
    return { rows: [{ acquired }] };
  });
  const unlock = t.mock.fn(async (sql) => {
    assert.match(sql, /\bpg_advisory_unlock\(/);
    return { rows: [{ released }] };
  });
  const sharedPool = getDb().$client;
  let precheckPool;
  const connect = t.mock.method(Pool.prototype, 'connect', async function () {
    if (this === sharedPool) {
      assert.ok(sharedPoolSaturated, 'Unexpected shared-pool checkout');
      return new Promise(() => {});
    }
    precheckPool ??= this;
    if (this === precheckPool) {
      assert.ok(this.options.connectionTimeoutMillis > 0 && this.options.connectionTimeoutMillis <= 250);
      if (precheckPoolSaturated) {
        await delay(this.options.connectionTimeoutMillis);
        throw new Error('Test precheck checkout timed out');
      }
      return { query, release: precheckRelease };
    }
    assert.equal(precheckRelease.mock.callCount(), 1);
    return { query: (sql) => sql.includes('pg_try_advisory_lock') ? acquire(sql) : unlock(sql), release };
  });
  const origin = 'http://localhost:3000';
  const request = new Request(`${origin}/api/signup`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'New Member',
      email,
      password: randomUUID(),
      invitationToken: initialized ? randomUUID() : undefined,
    }),
  });
  return { request, query, connect, acquire, unlock, precheckRelease, release };
}

test('signup releases its connection within one second when the lock is held and the shared pool is full', { timeout: 1000 }, async (t) => {
  const { request, connect, acquire, precheckRelease, release } = signupFixture(t, { sharedPoolSaturated: true });
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(connect.mock.callCount(), 2);
  assert.equal(acquire.mock.callCount(), 1);
  assert.equal(precheckRelease.mock.callCount(), 1);
  assert.equal(release.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls[0].arguments, [false]);
});

test('signup rejects an invalid invitation before acquiring the workspace lock', { timeout: 1000 }, async (t) => {
  const { request, connect, acquire, precheckRelease } = signupFixture(t, { invitationStates: [false] });
  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(acquire.mock.callCount(), 0);
  assert.equal(precheckRelease.mock.callCount(), 1);
});

test('signup returns a retryable response when the eligibility checkout times out', { timeout: 1000 }, async (t) => {
  const { request, query, connect, acquire, precheckRelease } = signupFixture(t, { precheckPoolSaturated: true });
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Workspace is busy. Try again shortly' });
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(query.mock.callCount(), 0);
  assert.equal(acquire.mock.callCount(), 0);
  assert.equal(precheckRelease.mock.callCount(), 0);
});

test('signup without a committed workspace defers the user count until it holds the lock', { timeout: 1000 }, async (t) => {
  const { request, query, acquire } = signupFixture(t, { initialized: false });
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(query.mock.callCount(), 1);
  assert.equal(acquire.mock.callCount(), 1);
});

test('signup rejects bootstrap with an existing user and releases the workspace lock', { timeout: 1000 }, async (t) => {
  const { request, query, acquire, unlock, release } = signupFixture(t, {
    initialized: false,
    acquired: true,
    existingUsers: 1,
  });
  const response = await POST(request);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'A valid invitation is required to join this workspace' });
  assert.equal(acquire.mock.callCount(), 1);
  // Only the workspace lookups and the user count ran. No account or workspace was created.
  assert.equal(query.mock.callCount(), 3);
  assert.ok(query.mock.calls[2].arguments[0].text.includes(userTableQuery));
  assert.equal(unlock.mock.callCount(), 1);
  assert.equal(release.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls[0].arguments, [false]);
});

test('signup rejects an invitation that becomes invalid after lock acquisition and releases the lock', { timeout: 1000 }, async (t) => {
  const { request, query, acquire, unlock, release } = signupFixture(t, {
    invitationStates: [true, false],
    acquired: true,
  });
  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    error: 'Invitation is invalid, expired, or belongs to another email address',
  });
  // Both eligibility checks ran, and signup stopped before querying capacity or creating an account.
  assert.equal(query.mock.callCount(), 4);
  assert.equal(acquire.mock.callCount(), 1);
  assert.equal(unlock.mock.callCount(), 1);
  assert.equal(release.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls[0].arguments, [false]);
});

test('signup discards the lock session when PostgreSQL reports that the unlock failed', { timeout: 1000 }, async (t) => {
  const { request, unlock, release } = signupFixture(t, {
    invitationStates: [true, false],
    acquired: true,
    released: false,
  });
  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(unlock.mock.callCount(), 1);
  assert.equal(release.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls[0].arguments, [true]);
});
