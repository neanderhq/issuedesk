import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, Pool } from 'pg';
import { POST } from '../app/api/signup/route.ts';
import { getDb } from '../server/db.ts';

function signupFixture(t, {
  invitationStates = [true],
  initialized = true,
  acquired = false,
  released = true,
  sharedPoolSaturated = false,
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
  const query = t.mock.method(Pool.prototype, 'query', async ({ text }) => {
    if (text.includes('from "workspaces"')) {
      return { rows: initialized ? [[workspaceId, 'Test workspace', 'TT', timestamp]] : [] };
    }
    if (text.includes('from "invitations"')) {
      const valid = invitationStates[invitationChecks++];
      return { rows: valid ? [[invitationId, workspaceId, email, 'Member', '', expiresAt, timestamp, null, null]] : [] };
    }
    assert.fail('Unexpected signup query');
  });
  const release = t.mock.fn();
  const acquire = t.mock.fn(async (sql) => {
    assert.match(sql, /\bpg_try_advisory_lock\(/);
    return { rows: [{ acquired }] };
  });
  const unlock = t.mock.fn(async (sql) => {
    assert.match(sql, /\bpg_advisory_unlock\(/);
    return { rows: [{ released }] };
  });
  const connect = t.mock.method(Pool.prototype, 'connect', async function () {
    if (sharedPoolSaturated && this === getDb().$client) return new Promise(() => {});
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
  return { request, query, connect, acquire, unlock, release };
}

test('signup releases its connection within one second when the lock is held and the shared pool is full', { timeout: 1000 }, async (t) => {
  const { request, connect, acquire, release } = signupFixture(t, { sharedPoolSaturated: true });
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(acquire.mock.callCount(), 1);
  assert.equal(release.mock.callCount(), 1);
  assert.deepEqual(release.mock.calls[0].arguments, [false]);
});

test('signup rejects an invalid invitation before acquiring the workspace lock', { timeout: 1000 }, async (t) => {
  const { request, connect } = signupFixture(t, { invitationStates: [false] });
  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(connect.mock.callCount(), 0);
});

test('signup without a committed workspace defers the user count until it holds the lock', { timeout: 1000 }, async (t) => {
  const { request, query, acquire } = signupFixture(t, { initialized: false });
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(query.mock.callCount(), 1);
  assert.equal(acquire.mock.callCount(), 1);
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
