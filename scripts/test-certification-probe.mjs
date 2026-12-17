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
  let fieldIssue;
  let comment;
  const history = [];
  const projects = [];
  const boardPlacements = new Map();
  const projectFields = new Map();
  const issueChoices = new Map();
  const filterIssues = [];
  const savedViews = new Map();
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
    if (url.pathname === '/api/saved-views' && method === 'POST') {
      const view = { ...body, id: 'fictional-view-' + body.layout, version: 1 };
      savedViews.set(view.id, view);
      return json(view, 201);
    }
    if (url.pathname.startsWith('/api/saved-views/')) {
      const id = url.pathname.split('/').at(-1);
      assert.ok(savedViews.has(id));
      if (method === 'DELETE') {
        assert.equal(body.version, savedViews.get(id).version);
        savedViews.delete(id);
        return json({ deleted: true });
      }
      return json(savedViews.get(id));
    }
    if (url.pathname.startsWith('/saved-views/')) {
      assert.ok(savedViews.has(url.pathname.split('/').at(-1)));
      return new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } });
    }
    if (url.pathname === '/api/projects' && method === 'POST') {
      const project = { id: 'fictional-project-' + (projects.length + 1), name: body.name, version: 1, boardStatuses: null };
      projects.push(project);
      return json(project, 201);
    }
    const fieldsMatch = /^\/api\/projects\/([^/]+)\/fields(?:\/([^/]+))?$/.exec(url.pathname);
    if (fieldsMatch) {
      const [, projectId, fieldId] = fieldsMatch;
      if (method === 'POST') {
        const id = 'fictional-field-' + projectFields.size;
        const field = { id, name: body.name, projectId, options: body.options.map((name, index) => ({
          id: id + '-choice-' + index, name, retiredAt: null,
        })) };
        projectFields.set(id, field);
        return json(field, 201);
      }
      if (method === 'PATCH') {
        const field = projectFields.get(fieldId);
        const option = field?.options.find(({ id }) => id === body.optionId);
        assert.equal(field?.projectId, projectId);
        assert.ok(option);
        option.retiredAt = '2040-01-01T00:00:00.000Z';
        if (options.losesRetiredChoice) {
          for (const [id, selected] of issueChoices) if (selected === option.id) issueChoices.delete(id);
        }
        return json(option);
      }
      return json({ fields: [...projectFields.values()].filter((field) => field.projectId === projectId) });
    }
    const projectMatch = /^\/api\/projects\/([^/]+)(\/board-statuses)?$/.exec(url.pathname);
    if (projectMatch) {
      const project = projects.find(({ id }) => id === projectMatch[1]);
      assert.ok(project);
      if (!projectMatch[2]) return json(project);
      assert.equal(method, 'PATCH');
      assert.equal(body.version, project.version);
      project.boardStatuses = body.statuses;
      project.version++;
      return json({ boardStatuses: project.boardStatuses, version: project.version });
    }
    if (url.pathname === '/api/milestones' && method === 'POST') {
      assert.equal(body.projectId, projects[0].id);
      return json({ id: 'fictional-milestone' }, 201);
    }
    if (url.pathname === '/api/issues') {
      if (method === 'GET') {
        if (url.searchParams.has('dueFrom')) {
          const { status, priority, dueFrom, dueTo } = Object.fromEntries(url.searchParams);
          const matches = filterIssues.filter(row => row.status === status && row.priority === priority
            && (row.dueDate === null ? options.includeUndated : row.dueDate >= dueFrom && row.dueDate <= dueTo));
          return json({ issues: matches });
        }
        const projectId = url.searchParams.get('projectId');
        if (url.searchParams.has('fieldOptionId')) {
          const optionId = url.searchParams.get('fieldOptionId');
          const field = [...projectFields.values()].find((entry) => entry.projectId === projectId && entry.options.some(({ id }) => id === optionId));
          if (!field) return json({}, 400);
          const rows = [saved, fieldIssue].filter(row => issueChoices.get(row.id) === optionId);
          return json({ issues: options.unfilteredFieldList ? [saved, fieldIssue] : rows });
        }
        const linked = saved && (saved.projectId === projectId || (!options.missingSecondary && saved.secondaryProjectId === projectId));
        if (!linked) return json({ issues: [] });
        if (url.searchParams.get('projectBoard') !== 'true') return json({ issues: [saved, fieldIssue].filter(row => row && (row === saved || row.projectId === projectId)) });
        const boardStatus = (options.leakedBoardStatus ? boardPlacements.values().next().value : boardPlacements.get(projectId)) ?? saved.status;
        const status = url.searchParams.get('status');
        return json({ issues: !status || status === boardStatus ? [{ ...saved, boardStatus }] : [] });
      }
      if (!body.projectId) {
        const row = { ...body, id: 'fictional-filter-' + filterIssues.length, version: 1 };
        filterIssues.push(row);
        return json(row, 201);
      }
      if (saved) {
        fieldIssue = { ...body, id: 'fictional-second-issue', version: 1, status: 'Backlog' };
        return json(fieldIssue, 201);
      }
      saved = { ...body, id: 'fictional-issue', version: 1, status: 'Backlog' };
      return json(saved, 201);
    }
    const selectionMatch = /^\/api\/issues\/([^/]+)\/fields$/.exec(url.pathname);
    if (selectionMatch) {
      const row = [saved, fieldIssue].find((entry) => entry?.id === selectionMatch[1]);
      assert.ok(row);
      const fields = [...projectFields.values()].filter(field => [row.projectId, row.secondaryProjectId].includes(field.projectId));
      if (method === 'GET') return json({ fields: fields.map((field) => ({ ...field, optionId: issueChoices.get(row.id) })) });
      assert.equal(method, 'PATCH');
      assert.equal(body.version, row.version);
      const field = fields.find(({ id }) => id === body.fieldId);
      const option = field?.options.find(({ id }) => id === body.optionId);
      if (!option || option.retiredAt) return json({}, options.acceptsWrongChoice && !option ? 200 : 400);
      issueChoices.set(row.id, option.id);
      return json({ version: ++row.version });
    }
    if (url.pathname === '/api/issues/fictional-second-issue' && method === 'DELETE') {
      assert.equal(body.version, fieldIssue.version);
      return json({ ok: true });
    }
    if (url.pathname.startsWith('/api/issues/fictional-filter-') && method === 'DELETE') {
      assert.equal(body.version, 1);
      return json({ ok: true });
    }
    if (url.pathname === '/api/issues/fictional-issue/comments') {
      if (method === 'GET') return json({ comments: [comment] });
      comment = { id: 'fictional-comment', body: body.body };
      history.push({ action: 'commented', nextValue: { commentId: comment.id } });
      return json(comment, 201);
    }
    if (url.pathname === '/api/issues/fictional-issue/activity') return json({ activity: history });
    if (url.pathname === '/api/issues/fictional-issue/position') {
      assert.equal(method, 'PATCH');
      assert.equal(body.version, saved.version);
      assert.equal(body.projectId, projects[0].id);
      assert.equal(body.status, 'Ready for review');
      assert.equal(body.placement, 'bottom');
      if (!options.missingBoardStatus) boardPlacements.set(body.projectId, body.status);
      saved.version++;
      return json(saved);
    }
    assert.equal(url.pathname, '/api/issues/fictional-issue');
    if (method === 'DELETE') { assert.equal(body.version, saved.version); return json({ ok: true }); }
    if (method === 'PATCH') {
      assert.equal(body.version, saved.version);
      if (body.status) history.push({ action: 'updated', field: 'status', nextValue: body.status });
      saved = { ...saved, ...body, version: saved.version + 1 };
      return json(saved);
    }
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
  assert.match(receipt.database.reference, /^issue:fictional-issue shared across two projects/);
  assert.match(receipt.database.reference, /Saved List and Board pages loaded/);
  assert.match(receipt.database.reference, /changed selections on two issues, filtering, retirement and invalid option rejection verified/);
  for (const layout of ['List', 'Board']) {
    assert.equal(calls.filter(call => call.url.pathname === '/saved-views/fictional-view-' + layout).length, 1);
  }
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
  ['missing secondary membership fails hosted certification', { missingSecondary: true }, /Secondary project opens the same issue/],
  ['missing custom placement fails hosted certification', { missingBoardStatus: true }, /Custom status move and filter survive reopening/],
  ['custom placement leaking to a second board fails hosted certification', { leakedBoardStatus: true }, /secondary board keeps the shared issue in Done/],
  ['an undated issue in the saved range fails hosted certification', { includeUndated: true }, /saved due-date range returns only the matching issue/],
  ['an unfiltered project field list fails hosted certification', { unfilteredFieldList: true }, /Project field filter returns the first issue/],
  ['losing a retired value fails hosted certification', { losesRetiredChoice: true }, /Retirement keeps an existing selection/],
  ['accepting a choice from a different field fails hosted certification', { acceptsWrongChoice: true }, /PATCH \/api\/issues\/fictional-issue\/fields/],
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
