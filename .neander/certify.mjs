import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const password = process.env.NEANDER_CERTIFICATION_DEMO_OWNER_PASSWORD;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(password, 'Require the disposable seeded owner credential');

let cookie;
async function app(path, expected = 200, method = 'GET', body) {
  const headers = { Origin: origin.origin };
  if (cookie) headers.Cookie = cookie;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(path, origin), {
    headers, method, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.equal(response.status, expected, `${method} ${path}`);
  return response;
}

const ready = await app('/ready');
assert.equal(await ready.text(), '');
assert.equal(ready.headers.has('set-cookie'), false);
await app('/api/issues', 401);
const login = await app('/api/auth/sign-in/email', 200, 'POST', {
  email: 'maya.chen@example.invalid', password,
});
cookie = login.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
assert.ok(cookie, 'Existing sample owner can sign in');

let issue;
try {
  const title = `Fictional staging issue ${randomUUID()}`;
  issue = await (await app('/api/issues', 201, 'POST', { title })).json();
  assert.ok(issue.id && Number.isInteger(issue.version));
  const loaded = await (await app(`/api/issues/${issue.id}`)).json();
  assert.equal(loaded.id, issue.id);
  assert.equal(loaded.title, title);
  assert.equal(loaded.status, 'Backlog');
} finally {
  try {
    if (issue?.id) await app(`/api/issues/${issue.id}`, 200, 'DELETE', { version: issue.version });
  } finally {
    await app('/api/auth/sign-out', 200, 'POST', {});
  }
}
await app('/api/issues', 401);
await writeFile(process.argv[2], JSON.stringify({
  database: { status: 'passed', reference: `issue:${issue.id}` },
}));
