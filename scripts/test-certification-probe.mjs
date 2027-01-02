import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const origin = 'https://fictional-certification.example.test';
const inbox = 'fictional-certification@example.test';
const teammateInbox = 'fictional-teammate@example.test';
const subject = 'Verify your email for Neander Project & Issue Tracking';
const json = (body, status = 200, headers) => new Response(JSON.stringify(body), { status, headers });

async function exercise(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'issuedesk-probe-test-'));
  const output = join(directory, 'receipt.json');
  const entry = join(directory, 'certify.mjs');
  // Copy to an empty directory: the real entry must not depend on app packages.
  await writeFile(entry, await readFile(new URL('../.neander/certify.mjs', import.meta.url)));
  const previous = { fetch: globalThis.fetch, argv: process.argv, env: process.env };
  process.env = { ...process.env, NEANDER_CERTIFICATION_ORIGIN: origin,
    NEANDER_CERTIFICATION_INBOX: inbox, NEANDER_CERTIFICATION_MAIL_TOKEN: 'fictional-scoped-token',
    NEANDER_CERTIFICATION_TEAMMATE_INBOX: teammateInbox, NEANDER_CERTIFICATION_TEAMMATE_MAIL_TOKEN: 'fictional-teammate-token' };
  process.argv = [process.execPath, entry, output];
  t.after(async () => {
    globalThis.fetch = previous.fetch; process.argv = previous.argv; process.env = previous.env;
    await rm(directory, { recursive: true, force: true });
  });
  const calls = [];
  let claimed = false;
  let invited = false;
  let notice;
  let setup;
  let saved;
  let comment;
  let folder;
  let folderIssue;
  let folderComment;
  let folderSource;
  const folderHistory = [];
  let intakeProject;
  const intakeIssues = [];
  const history = [];
  const projects = [];
  const cycles = [];
  const cycleIssues = new Map();
  const relatedIssues = [];
  let relatedLink;
  let blocker;
  const boardPlacements = new Map();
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
      const teammate = init.headers.Authorization === 'Bearer fictional-teammate-token';
      if (!teammate) assert.equal(init.headers.Authorization, 'Bearer fictional-scoped-token');
      if (url.pathname === '/me') return json({ address: options.wrongInbox ? 'other@example.test' : inbox });
      if (teammate) {
        if (url.pathname === '/messages') return json({ 'hydra:member': [
          { id: 'invitation', subject: 'Fictional invitation' }, { id: 'teammate-verify', subject }, ...(notice ? [{ id: 'notice', subject: 'Fictional notice' }] : []),
        ] });
        const text = { invitation: 'Join: ' + origin + '/invite', 'teammate-verify': 'Verify email address: ' + origin + '/verify-email?oobCode=fictional-teammate-code',
          notice: options.otherNotice ? 'Another issue ' + origin + '/issue/CT-1' : notice?.title + ' ' + origin + '/issue/' + notice?.identifier }[url.pathname.split('/').at(-1)];
        // The certifier's view for more than one inbox: links only, and both readable parts beside them.
        return json({ to: [{ address: teammateInbox }], text: text.match(/https:\S+/g).join('\n'), html: [], parts: { plain: { text }, ...(options.teammatePlainOnly ? {} : { html: { text } }) } });
      }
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
        assert.ok(body.password.length >= 40);
        assert.equal(body.returnSecureToken, true);
        if (body.email === teammateInbox) return json({ idToken: 'fictional-teammate-unverified', localId: 'fictional-native-teammate' });
        assert.equal(body.email, inbox);
        return json({ idToken: 'fictional-unverified-token', localId: 'fictional-native-user' }, options.signupFailure ? 400 : 200);
      }
      if (url.pathname.endsWith(':update')) { assert.ok(['fictional-code', 'fictional-teammate-code'].includes(body.oobCode)); return json({ emailVerified: true }); }
      if (url.pathname.endsWith(':signInWithPassword')) return json({ idToken: body.email === teammateInbox ? 'fictional-teammate-token-id' : 'fictional-verified-token' });
      if (url.pathname.endsWith(':lookup') && body.idToken === 'fictional-teammate-token-id') return json({ users: [{ localId: 'fictional-native-teammate', email: teammateInbox, emailVerified: true }] });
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
      if (body.idToken === 'fictional-teammate-token-id') {
        assert.ok(invited, 'Join only after the invitation');
        assert.equal(body.joinInvitation, true); assert.equal(body.workspaceName, undefined);
        return json({ user: { id: 'fictional-teammate' } }, 200, { 'Set-Cookie': 'issuedesk.fictional-tenant.session=fictional-teammate-session; HttpOnly; Secure' });
      }
      assert.equal(body.idToken, 'fictional-verified-token');
      if (!claimed) {
        assert.ok(body.workspaceName && body.name); assert.equal(body.issueKeyPrefix, 'CT');
        setup = body; claimed = true;
      } else assert.deepEqual(Object.keys(body), ['idToken'], 'Reopen without claiming a second company');
      return json({ user: { id: 'fictional-profile' } }, 200, { 'Set-Cookie': 'issuedesk.fictional-tenant.session=fictional-session; HttpOnly; Secure' });
    }
    if (url.pathname === '/api/auth/account-mail') {
      assert.equal(body.purpose, 'verify'); assert.match(body.requestId, /^[0-9a-f-]{36}$/);
      assert.ok(['fictional-unverified-token', 'fictional-teammate-unverified'].includes(body.idToken));
      return json({ status: 'accepted' }, options.mailFailure ? 503 : 200);
    }
    if (!authenticated) return json({}, 401);
    const asTeammate = init.headers.Cookie.includes('fictional-teammate-session');
    if (asTeammate) assert.ok(['/api/me', '/api/settings/emails'].includes(url.pathname), 'The teammate only joins');
    if (url.pathname === '/api/me') return json(asTeammate ? { user: { id: 'fictional-teammate' }, role: 'Member' } : profile());
    if (url.pathname === '/api/settings/emails') return json({ ready: !options.noSchedule });
    if (url.pathname === '/api/settings/invitations') {
      assert.deepEqual([method, body], ['POST', { email: teammateInbox, role: 'Member' }]);
      invited = true;
      return json({ delivery: 'sent' }, 201);
    }
    if (url.pathname === '/api/issues/fictional-notice' && method === 'DELETE') { assert.equal(body.version, 1); return json({ ok: true }); }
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
    if (url.pathname === '/api/project-folders' && method === 'POST') {
      folder = { id: 'fictional-folder', name: body.name };
      return json(folder, 201);
    }
    if (url.pathname === '/api/projects' && method === 'GET') return json({ projects });
    if (url.pathname === '/api/cycles' && method === 'POST') {
      const cycle = { id: 'fictional-cycle-' + cycles.length, version: 1, status: 'Upcoming' };
      cycles.push(cycle);
      return json(cycle, 201);
    }
    const cycleMatch = /^\/api\/cycles\/([^/]+)(?:\/(start|close))?$/.exec(url.pathname);
    if (cycleMatch) {
      const cycle = cycles.find(({ id }) => id === cycleMatch[1]);
      assert.ok(cycle);
      if (cycleMatch[2]) {
        assert.equal(method, 'POST');
        assert.equal(body.version, cycle.version);
        cycle.version++;
        cycle.status = cycleMatch[2] === 'start' ? 'Active' : 'Completed';
        return json(cycle);
      }
      const balances = cycle === cycles[1] ? [0]
        : options.lostClosedBurndown && cycle.status === 'Completed' ? [0] : [8, 5, 7, 0];
      return json({ cycle, burndown: balances.map((remainingPoints, index) => ({
        remainingPoints, at: new Date(Date.UTC(2026, 1, 1, index)).toISOString(),
      })), stats: { remaining: { estimatePoints: 0 }, completed: { estimatePoints: 10 } } });
    }
    if (url.pathname === '/api/projects' && method === 'POST') {
      const project = { id: 'fictional-project-' + (projects.length + 1), ...body, version: 1, boardStatuses: null };
      if (body.folderId) assert.equal(body.folderId, folder.id);
      projects.push(project);
      return json(project, 201);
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
      assert.ok(projects.some((project) => project.id === body.projectId));
      return json({ id: 'fictional-milestone-' + body.projectId }, 201);
    }
    if (url.pathname === '/api/issue-intake') {
      if (method === 'PATCH') {
        const project = projects.find(({ id }) => id === body.projectId);
        if (!project) return json({}, 400);
        intakeProject = { id: project.id, name: project.name };
      }
      if (method !== 'POST') return json({ project: intakeProject ?? null });
      if (!intakeProject) return json({}, 409);
      if (!body.title.trim() || 'projectId' in body) {
        if (options.invalidIntakeWrites) intakeIssues.push({ ...body });
        return json({}, 400);
      }
      if (body.expectedProjectId !== intakeProject.id && !options.acceptStaleIntake) return json({}, 409);
      const issue = { title: body.title, description: body.description, id: 'fictional-intake-issue', version: 1,
        projectId: options.wrongIntakeProject ? projects[1].id : intakeProject.id };
      intakeIssues.push(issue);
      if (options.duplicateIntakeIssue) intakeIssues.push({ ...issue, id: 'fictional-intake-duplicate' });
      return json(issue, 201);
    }
    if (url.pathname === '/api/issues/fictional-intake-issue' && method === 'DELETE') {
      assert.equal(body.version, 1);
      return json({ ok: true });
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
        if (folderIssue && (folderIssue.projectId === projectId || (options.retainedSource && folderSource === projectId))) {
          return json({ issues: [folderIssue] });
        }
        if (!projectId || projectId === intakeProject?.id) {
          const rows = intakeIssues.filter((issue) => !projectId || issue.projectId === projectId);
          if (!projectId) rows.push(...relatedIssues.map(issue => ({
            ...issue, isBlocked: blocker?.blockedIssueId === issue.id || Boolean(options.relatedBlocks && relatedLink),
          })));
          return json({ issues: rows });
        }
        const linked = saved && (saved.projectId === projectId || (!options.missingSecondary && saved.secondaryProjectId === projectId));
        if (!linked) return json({ issues: [] });
        const status = url.searchParams.get('status');
        if (url.searchParams.get('projectBoard') !== 'true') return json({ issues: !status || status === saved.status ? [saved] : [] });
        const localPlacement = options.leakedBoardStatus ? boardPlacements.values().next().value : boardPlacements.get(projectId);
        const closed = ['Duplicate', 'Canceled'].includes(saved.status);
        const boardStatus = closed && !options.closureHiddenByPlacement ? saved.status : localPlacement ?? saved.status;
        return json({ issues: !status || status === boardStatus ? [{ ...saved, boardStatus }] : [] });
      }
      if (body.cycleId) {
        assert.equal(body.cycleId, cycles[0].id);
        const row = { ...body, id: 'fictional-cycle-issue-' + cycleIssues.size, version: 1 };
        cycleIssues.set(row.id, row);
        return json(row, 201);
      }
      if (body.title.startsWith('Fictional first related issue ') || body.title.startsWith('Fictional second related issue ')) {
        const row = { ...body, id: 'fictional-related-' + relatedIssues.length, identifier: 'CT-' + (20 + relatedIssues.length), version: 1 };
        relatedIssues.push(row);
        return json(row, 201);
      }
      if (body.assigneeId === 'fictional-teammate') {
        notice = { ...body, id: 'fictional-notice', identifier: 'CT-30', version: 1 };
        return json(notice, 201);
      }
      if (!body.projectId) {
        const row = { ...body, id: 'fictional-filter-' + filterIssues.length, version: 1 };
        filterIssues.push(row);
        return json(row, 201);
      }
      if (body.assigneeId) {
        folderSource = body.projectId;
        folderIssue = { ...body, id: 'fictional-folder-issue', identifier: 'CT-12', version: 1 };
        return json(folderIssue, 201);
      }
      saved = { ...body, id: 'fictional-issue', version: 1, status: 'Backlog' };
      return json(saved, 201);
    }
    if (url.pathname === '/api/issues/bulk') {
      assert.equal(method, 'POST');
      assert.deepEqual(body.action, { type: 'status', value: 'Done' });
      assert.deepEqual(body.issues.map(({ id }) => cycleIssues.get(id)?.estimate), [5, 2]);
      return json({ ok: true });
    }
    if (url.pathname.startsWith('/api/issues/fictional-cycle-issue-')) {
      assert.equal(method, 'PATCH');
      const row = cycleIssues.get(url.pathname.split('/').at(-1));
      assert.equal(row?.estimate, 3);
      assert.deepEqual(body, { version: row.version, status: 'Done' });
      return json({ ...row, status: 'Done' });
    }
    if (url.pathname.startsWith('/api/issues/fictional-filter-') && method === 'DELETE') {
      assert.equal(body.version, 1);
      return json({ ok: true });
    }
    const relatedMatch = /^\/api\/issues\/(fictional-related-[01])(?:\/(related-links|relations)(?:\/([^/]+))?)?$/.exec(url.pathname);
    if (relatedMatch) {
      const [, issueId, collection, linkId] = relatedMatch;
      const issue = relatedIssues.find(row => row.id === issueId);
      const peer = relatedIssues.find(row => row.id !== issueId);
      if (!collection) {
        if (method === 'DELETE') assert.equal(body.version, issue.version);
        return json(issue);
      }
      if (collection === 'relations') {
        if (method === 'GET') return json({ relations: blocker ? [blocker] : [] });
        if (method === 'POST') {
          blocker = { id: 'fictional-blocker', ...body };
          return json(blocker, 201);
        }
        assert.equal(linkId, 'fictional-blocker');
        blocker = undefined;
        return json({ deleted: true });
      }
      if (method === 'GET') {
        const visible = relatedLink && !(options.oneWayRelated && issueId === 'fictional-related-1');
        return json({ links: visible ? [{ id: relatedLink.id, issueId: peer.id,
          identifier: peer.identifier, title: peer.title, archivedAt: null }] : [] });
      }
      if (method === 'POST') {
        if (body.relatedIssueId === issueId) return json({}, 400);
        if (body.relatedIssueId !== peer.id) return json({ error: 'Issue not found' }, 404);
        if (relatedLink) return json({}, 409);
        relatedLink = { id: 'fictional-related-link' };
        return json(relatedLink, 201);
      }
      assert.equal(linkId, relatedLink.id);
      assert.equal(issueId, 'fictional-related-1', 'Unlink from the opposite side');
      relatedLink = undefined;
      return json({ deleted: true });
    }
    if (url.pathname === '/api/issues/fictional-folder-issue/comments') {
      if (method === 'GET') return json({ comments: [folderComment] });
      folderComment = { id: 'fictional-folder-comment', body: body.body };
      folderHistory.push({ id: 'commented', action: 'commented', nextValue: { commentId: folderComment.id } });
      return json(folderComment, 201);
    }
    if (url.pathname === '/api/issues/fictional-folder-issue/activity') return json({ activity: folderHistory });
    if (url.pathname === '/api/issues/fictional-folder-issue') {
      if (method === 'GET') return json(folderIssue);
      assert.equal(body.version, folderIssue.version);
      if (method === 'DELETE') return json({ ok: true });
      assert.equal(method, 'PATCH');
      assert.equal(body.milestoneId, null);
      folderHistory.push({ id: 'moved', field: 'projectId', previousValue: folderIssue.projectId, nextValue: body.projectId });
      folderIssue = { ...folderIssue, ...body, version: folderIssue.version + 1 };
      return json(folderIssue);
    }
    if (url.pathname === '/api/issues/fictional-issue/comments') {
      if (method === 'GET') return json({ comments: [comment] });
      comment = { id: 'fictional-comment', body: body.body };
      history.push({ action: 'commented', nextValue: { commentId: comment.id } });
      return json(comment, 201);
    }
    if (url.pathname === '/api/issues/fictional-issue/activity') return json({ activity: history });
    if (url.pathname === '/api/issues/fictional-issue/restore') {
      assert.equal(method, 'POST');
      assert.equal(body.version, saved.version);
      assert.ok(saved.archivedAt);
      saved = { ...saved, archivedAt: null, version: saved.version + 1 };
      history.push({ action: 'restored' });
      return json(saved);
    }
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
    if (method === 'DELETE') {
      assert.equal(body.version, saved.version);
      saved = { ...saved, archivedAt: '2026-12-21T00:00:00.000Z', version: saved.version + 1 };
      history.push({ action: 'archived' });
      return json(saved);
    }
    if (method === 'PATCH') {
      assert.equal(body.version, saved.version);
      if (saved.archivedAt && body.status && !options.allowArchivedClosure) {
        return json({ error: 'Archived issues are read-only' }, 400);
      }
      if (body.status) history.push({ action: 'updated', field: 'status', previousValue: saved.status, nextValue: body.status });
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

test('an email that is not about the assigned issue is no proof of the schedule', async t => {
  // The waiting time passes at once.
  const { setTimeout: timer } = globalThis, now = Date.now; let skipped = 0;
  globalThis.setTimeout = (work, wait, ...rest) => { skipped += wait ?? 0; return timer(work, 0, ...rest); };
  Date.now = () => now() + skipped;
  t.after(() => { globalThis.setTimeout = timer; Date.now = now; });
  const { result, calls, output } = await exercise(t, { otherNotice: true });
  await assert.rejects(result, /The schedule sends the teammate an email about the assigned issue/);
  await assert.rejects(access(output), { code: 'ENOENT' });
  assert.equal(calls.filter(call => call.url.pathname === '/api/issues/fictional-notice' && call.method === 'DELETE').length, 1);
});

test('fresh native account, real mail contract, company and reopened data emit all service receipts', async t => {
  const { result, calls, output } = await exercise(t);
  await result;
  const receipt = JSON.parse(await readFile(output));
  // Staging refuses a release whose receipt leaves out a service the app declares.
  const compose = await readFile(new URL('../.neander/compose.yaml', import.meta.url), 'utf8');
  const declared = /managed_services:\n\s+web: \[([^\]]+)\]/.exec(compose)[1].split(',').map(name => name.trim());
  if (/^  functions:$/m.test(compose)) declared.push('functions');
  assert.deepEqual(Object.keys(receipt).sort(), ['database', ...declared].sort());
  assert.deepEqual(Object.keys(receipt).sort(), ['auth', 'database', 'email', 'functions', 'scheduling']);
  for (const check of Object.values(receipt)) assert.equal(check.status, 'passed');
  assert.match(receipt.database.reference, /^issue:fictional-issue shared across two projects/);
  assert.match(receipt.database.reference, /assigned issue moved between two lists in one folder/);
  assert.match(receipt.database.reference, /Saved List and Board pages loaded/);
  assert.match(receipt.database.reference, /Cycle API returned timestamp-ordered 8, 5, 7, 0/);
  assert.match(receipt.database.reference, /Intake saved one issue with the submitted title and description in the configured project after reopening/);
  assert.match(receipt.database.reference, /Related links persisted from both issues/);
  for (const layout of ['List', 'Board']) {
    assert.equal(calls.filter(call => call.url.pathname === '/saved-views/fictional-view-' + layout).length, 1);
  }
  for (const secret of [inbox, teammateInbox, 'fictional-code', 'fictional-teammate-code', 'fictional-scoped-token', 'fictional-teammate-token', 'fictional-verified-token'])
    assert.equal(JSON.stringify(receipt).indexOf(secret), -1, 'No private values in the receipt');
  assert.equal(calls.filter(call => call.url.pathname === '/api/auth/account-mail').length, 2, 'One verification email per person');
  assert.equal(calls.filter(call => call.url.pathname.endsWith(':update')).length, 2);
  assert.equal(calls.filter(call => call.url.pathname === '/api/issues/fictional-notice' && call.method === 'DELETE').length, 1);
  assert.equal(calls.filter(call => call.url.pathname === '/api/auth/managed' && call.method === 'DELETE').length, 2);
  assert.equal(calls.filter(call => /^\/api\/issues\/fictional-related-[01]$/.test(call.url.pathname) && call.method === 'DELETE').length, 2);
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
  ['custom placement masking a closure fails hosted certification', { closureHiddenByPlacement: true }, /Shared closure takes precedence over local board placement/],
  ['accepting a closure on an archived issue fails hosted certification', { allowArchivedClosure: true }, /PATCH \/api\/issues\/fictional-issue/],
  ['an undated issue in the saved range fails hosted certification', { includeUndated: true }, /saved due-date range returns only the matching issue/],
  ['an issue still listed in its source project fails hosted certification', { retainedSource: true }, /Expected values to be strictly deep-equal/],
  ['losing history on close fails hosted certification', { lostClosedBurndown: true }, /Closing preserves the burndown/],
  ['a one-way related link fails hosted certification', { oneWayRelated: true }, /second issue lists the same link once/],
  ['a related link that blocks work fails hosted certification', { relatedBlocks: true }, /keep their status and stay unblocked/],
  ['a rejected intake submission that creates an issue fails certification', { invalidIntakeWrites: true }, /Rejected intake submissions create no issues/],
  ['accepting a stale intake destination fails certification', { acceptStaleIntake: true }, /POST \/api\/issue-intake/],
  ['an issue created in the wrong intake project fails certification', { wrongIntakeProject: true }, /Intake uses the configured project/],
  ['duplicate intake issues fail certification after reopening', { duplicateIntakeIssue: true }, /One issue with the submitted title and description persists/],
  ['a plain-only message among several inboxes is not HTML email evidence', { teammatePlainOnly: true }, /HTML and plain-text/],
  ['a deployment without the schedule fails hosted certification', { noSchedule: true }, /Emails about work are ready/],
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
