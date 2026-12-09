import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, setPersistence, signInWithEmailAndPassword, signOut } from 'firebase/auth';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const email = process.env.NEANDER_CERTIFICATION_OWNER_EMAIL;
const password = process.env.NEANDER_CERTIFICATION_OWNER_PASSWORD;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(email && password, 'Require the controlled company owner already verified through normal first use');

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
const config = await (await app('/api/auth/managed')).json();
assert.ok(config.tenantId && !config.emulatorUrl, 'Certification uses native hosted identity');
const identityApp = initializeApp(config, randomUUID());
const auth = getAuth(identityApp); auth.tenantId = config.tenantId;
await setPersistence(auth, inMemoryPersistence);
let idToken;
try {
  const signed = await signInWithEmailAndPassword(auth, email, password);
  assert.equal(signed.user.emailVerified, true, 'Owner verification must complete through the normal email journey');
  idToken = await signed.user.getIdToken(true);
} catch { throw new Error('Controlled native owner sign-in failed'); }
finally { await signOut(auth); await deleteApp(identityApp); }
const login = await app('/api/auth/managed', 200, 'POST', { idToken });
cookie = login.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
assert.ok(cookie, 'Existing verified company owner can sign in');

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
    await app('/api/auth/managed', 200, 'DELETE', {});
  }
}
await app('/api/issues', 401);
await writeFile(process.argv[2], JSON.stringify({
  database: { status: 'passed', reference: `issue:${issue.id}` },
}));
