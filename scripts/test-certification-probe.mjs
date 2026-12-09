import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://fictional-certification.example.test';
const inbox = 'fictional-certification@example.test';
const subject = 'Verify your email for IssueDesk';
const json = (body, status = 200, headers) => new Response(JSON.stringify(body), { status, headers });

async function exercise(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'issuedesk-probe-test-'));
  const output = join(directory, 'receipt.json');
  const entry = join(directory, 'certify.mjs');
  // Copy to an empty directory: the real entry must not depend on app packages.
  await writeFile(entry, await readFile(new URL('../.neander/certify.mjs', import.meta.url)));
  const previous = { fetch: globalThis.fetch, argv: process.argv, env: process.env };
  process.env = { ...process.env, NEANDER_CERTIFICATION_ORIGIN: origin,
    NEANDER_CERTIFICATION_INBOX: inbox, NEANDER_CERTIFICATION_MAIL_TOKEN: 'fictional-scoped-token' };
  process.argv = [process.execPath, entry, output];
  t.after(async () => {
    globalThis.fetch = previous.fetch; process.argv = previous.argv; process.env = previous.env;
    await rm(directory, { recursive: true, force: true });
  });
  const calls = [];
  let claimed = false;
  let setup;
  let saved;
  const profile = () => ({ user: { id: 'fictional-profile' }, role: 'Admin',
    workspace: { id: 'fictional-workspace', name: setup.workspaceName, issueKeyPrefix: 'CT' } });
  globalThis.fetch = async (value, init = {}) => {
    const url = new URL(value);
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method, body });
    assert.equal(init.redirect, 'error');
    if (url.origin === 'https://api.mail.tm') {
      assert.equal(init.headers.Authorization, 'Bearer fictional-scoped-token');
      if (url.pathname === '/me') return json({ address: options.wrongInbox ? 'other@example.test' : inbox });
      if (url.pathname === '/messages') return json({ 'hydra:member': [
        { id: 'other-product', subject: 'Other product verification' },
        { id: 'wrong-recipient', subject }, { id: 'other-origin', subject }, { id: 'current', subject },
      ] });
      const foreign = url.pathname.endsWith('/other-origin');
      const link = (foreign ? 'https://other-app.example.test' : origin) + '/verify-email?oobCode=' + (foreign ? 'wrong-code' : 'fictional-code');
      return json({ to: [{ address: url.pathname.endsWith('/wrong-recipient') ? 'other@example.test' : inbox }],
        text: 'Verify email address: ' + link, html: options.missingHtml ? [] : ['<a href="' + link + '">Verify</a>'] });
    }
    if (url.origin === 'https://identitytoolkit.googleapis.com') {
      assert.equal(url.searchParams.get('key'), 'fictional-public-key');
      assert.equal(body.tenantId, 'fictional-tenant');
      if (url.pathname.endsWith(':signUp')) {
        assert.equal(body.email, inbox); assert.ok(body.password.length >= 40);
        assert.equal(body.returnSecureToken, true);
        return json({ idToken: 'fictional-unverified-token', localId: 'fictional-native-user' }, options.signupFailure ? 400 : 200);
      }
      if (url.pathname.endsWith(':update')) { assert.equal(body.oobCode, 'fictional-code'); return json({ emailVerified: true }); }
      if (url.pathname.endsWith(':signInWithPassword')) return json({ idToken: 'fictional-verified-token' });
      if (url.pathname.endsWith(':lookup')) return json({ users: [{ localId: 'fictional-native-user', email: inbox, emailVerified: !options.unverified }] });
      assert.fail('Unexpected native operation');
    }
    assert.equal(url.origin, origin);
    assert.equal(init.headers.Origin, origin);
    const authenticated = Boolean(init.headers.Cookie);
    if (url.pathname === '/ready') return new Response('');
    if (url.pathname === '/api/health') return json({ ok: true });
    if (url.pathname === '/api/registration-status') return json({ bootstrapAllowed: !claimed });
    if (url.pathname === '/api/auth/managed') {
      if (method === 'GET') return json({ apiKey: 'fictional-public-key', tenantId: 'fictional-tenant',
        ...(options.emulator ? { emulatorUrl: 'http://127.0.0.1:9099' } : {}) });
      if (method === 'DELETE') return json({ ok: true });
      if (body.idToken === 'fictional-unverified-token') { assert.equal(claimed, false); return json({}, 401); }
      assert.equal(body.idToken, 'fictional-verified-token');
      if (!claimed) {
        assert.ok(body.workspaceName && body.name); assert.equal(body.issueKeyPrefix, 'CT');
        setup = body; claimed = true;
      } else assert.deepEqual(Object.keys(body), ['idToken'], 'Reopen without claiming a second company');
      return json({ user: { id: 'fictional-profile' } }, 200, { 'Set-Cookie': 'issuedesk.fictional-tenant.session=fictional-session; HttpOnly; Secure' });
    }
    if (url.pathname === '/api/auth/account-mail') {
      assert.equal(body.purpose, 'verify'); assert.match(body.requestId, /^[0-9a-f-]{36}$/);
      assert.equal(body.idToken, 'fictional-unverified-token');
      return json({ status: 'accepted' }, options.mailFailure ? 503 : 200);
    }
    if (!authenticated) return json({}, 401);
    if (url.pathname === '/api/me') return json(profile());
    if (url.pathname === '/api/issues') {
      if (method === 'GET') return json({ issues: [] });
      saved = { id: 'fictional-issue', version: 1, title: body.title, status: 'Backlog' };
      return json(saved, 201);
    }
    assert.equal(url.pathname, '/api/issues/fictional-issue');
    if (method === 'DELETE') { assert.equal(body.version, 1); return json({ ok: true }); }
    return json(saved, options.readbackFailure ? 503 : 200);
  };
  const result = import(pathToFileURL(entry).href);
  return { result, calls, output };
}

test('certification uses only runner inbox inputs, with no Compose setup secrets', async () => {
  const inputs = JSON.parse(await readFile(new URL('../.neander/certify-inputs.json', import.meta.url)));
  assert.deepEqual(inputs, []);
});

test('fresh native account, real mail contract, company and reopened data emit all service receipts', async t => {
  const { result, calls, output } = await exercise(t);
  await result;
  const receipt = JSON.parse(await readFile(output));
  assert.deepEqual(Object.keys(receipt).sort(), ['auth', 'database', 'email']);
  for (const check of Object.values(receipt)) assert.equal(check.status, 'passed');
  assert.equal(receipt.database.reference, 'issue:fictional-issue');
  for (const secret of [inbox, 'fictional-code', 'fictional-scoped-token', 'fictional-verified-token'])
    assert.equal(JSON.stringify(receipt).indexOf(secret), -1, 'No private values in the receipt');
  assert.equal(calls.filter(call => call.url.pathname === '/api/auth/account-mail').length, 1);
  assert.equal(calls.filter(call => call.url.pathname.endsWith(':update')).length, 1);
  assert.equal(calls.filter(call => call.url.pathname === '/api/auth/managed' && call.method === 'DELETE').length, 2);
});

for (const [name, options, expected] of [
  ['emulated identity is not hosted evidence', { emulator: true }, /Use native hosted identity/],
  ['inbox token must belong to the exact recipient', { wrongInbox: true }, /intended recipient/],
  ['failed native signup is not a verified account', { signupFailure: true }, /Native account operation/],
  ['uncertain mail submission is not replayed', { mailFailure: true }, /POST \/api\/auth\/account-mail/],
  ['plain-only message is not HTML email evidence', { missingHtml: true }, /HTML and plain-text/],
  ['received code must verify the same native account', { unverified: true }, /same native identity/],
  ['failed persistence still archives the issue and signs out', { readbackFailure: true }, /GET \/api\/issues\/fictional-issue/],
]) test(name, async t => {
  const { result, calls, output } = await exercise(t, options);
  await assert.rejects(result, expected);
  await assert.rejects(access(output), { code: 'ENOENT' }, 'Failure must not write a success receipt');
  if (options.mailFailure) {
    assert.equal(calls.filter(call => call.url.pathname === '/api/auth/account-mail').length, 1);
    assert.equal(calls.filter(call => call.url.pathname === '/messages').length, 0);
  }
  if (options.wrongInbox || options.emulator)
    assert.equal(calls.filter(call => call.url.origin === 'https://identitytoolkit.googleapis.com').length, 0);
  if (options.readbackFailure) {
    assert.equal(calls.filter(call => call.url.pathname === '/api/issues/fictional-issue' && call.method === 'DELETE').length, 1);
    assert.equal(calls.filter(call => call.url.pathname === '/api/auth/managed' && call.method === 'DELETE').length, 1);
  }
});
