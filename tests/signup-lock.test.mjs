import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Client, Pool } from 'pg';
import { POST } from '../app/api/signup/route.ts';

function signupFixture(t, validInvitation) {
  const databaseUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql:///signup_test';
  t.after(() => {
    if (databaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = databaseUrl;
  });

  const workspaceId = randomUUID();
  const email = 'new-member@example.invalid';
  const timestamp = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  t.mock.method(Client.prototype, 'connect', () => assert.fail('Unexpected direct database connection'));
  t.mock.method(Pool.prototype, 'query', async ({ text }) => {
    if (text.includes('from "workspaces"')) return { rows: [[workspaceId, 'Test workspace', 'TT', timestamp]] };
    if (text.includes('from "invitations"')) {
      return { rows: validInvitation ? [[randomUUID(), workspaceId, email, 'Member', '', expiresAt, timestamp, null, null]] : [] };
    }
    assert.fail('Unexpected signup query');
  });
  const release = t.mock.fn();
  const acquire = t.mock.fn(async (sql) => {
    assert.match(sql, /\bpg_try_advisory_lock\(/);
    return { rows: [{ acquired: false }] };
  });
  const connect = t.mock.method(Pool.prototype, 'connect', async () => ({ query: acquire, release }));
  const origin = 'http://localhost:3000';
  const request = new Request(`${origin}/api/signup`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'New Member', email, password: randomUUID(), invitationToken: randomUUID() }),
  });
  return { request, connect, acquire, release };
}

test('signup returns within one second and releases its connection when the workspace is busy', { timeout: 1000 }, async (t) => {
  const { request, connect, acquire, release } = signupFixture(t, true);
  const response = await POST(request);
  assert.equal(response.status, 503);
  assert.equal(connect.mock.callCount(), 1);
  assert.equal(acquire.mock.callCount(), 1);
  assert.equal(release.mock.callCount(), 1);
});

test('signup rejects an invalid invitation before acquiring the workspace lock', { timeout: 1000 }, async (t) => {
  const { request, connect } = signupFixture(t, false);
  const response = await POST(request);
  assert.equal(response.status, 400);
  assert.equal(connect.mock.callCount(), 0);
});
