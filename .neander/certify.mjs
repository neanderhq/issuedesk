// Self-contained probe for the certifier's bare Node image and fresh project.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const email = process.env.NEANDER_CERTIFICATION_INBOX;
const mailToken = process.env.NEANDER_CERTIFICATION_MAIL_TOKEN;
const teammateEmail = process.env.NEANDER_CERTIFICATION_TEAMMATE_INBOX;
const teammateMailToken = process.env.NEANDER_CERTIFICATION_TEAMMATE_MAIL_TOKEN;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(email && mailToken, 'Require the scoped disposable certification inbox');
assert.ok(teammateEmail && teammateMailToken, 'Require the scoped disposable teammate inbox');
assert.notEqual(teammateEmail.toLowerCase(), email.toLowerCase(), 'Require a teammate address distinct from the publisher');

let cookie;
async function app(path, expected = 200, method = 'GET', body) {
  const headers = { Origin: origin.origin };
  if (cookie) headers.Cookie = cookie;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(new URL(path, origin), {
    headers, method, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.equal(response.status, expected, `${method} ${new URL(path, origin).pathname}`);
  return response;
}
async function mail(path, token = mailToken) {
  const response = await fetch(new URL(path, 'https://api.mail.tm'), {
    headers: { Authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.equal(response.status, 200, 'Read the scoped disposable inbox');
  return response.json();
}

// With a second inbox the certifier shows an email as its links and its two readable parts.
const plainText = message => message.parts ? message.parts.plain?.text : message.text;
const hasHtml = message => Boolean(message.parts ? message.parts.html?.text : message.html?.length);

const ready = await app('/ready');
assert.equal(await ready.text(), '');
assert.equal(ready.headers.has('set-cookie'), false);
await app('/api/health');
await app('/api/issues', 401);
await app('/api/project-folders', 401);
assert.equal((await (await app('/api/registration-status')).json()).bootstrapAllowed, true,
  'Certification must start with an unclaimed empty company');
const config = await (await app('/api/auth/managed')).json();
assert.ok(config.apiKey && config.tenantId && !config.emulatorUrl, 'Use native hosted identity');
assert.equal((await mail('/me')).address, email, 'The inbox token must belong to the intended recipient');

// Official Identity Toolkit REST operations use only the public app config.
// No Admin API, provider-settings permission, SDK install or seeded identity.
async function native(operation, values) {
  const response = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + operation + '?key=' + encodeURIComponent(config.apiKey), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...values, tenantId: config.tenantId }),
    redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.equal(response.status, 200, 'Native account operation must succeed');
  return response.json();
}
const run = randomUUID();
const password = randomUUID() + 'aA1!';
const setup = { name: 'Fictional certification admin', workspaceName: 'IssueDesk certification ' + run, issueKeyPrefix: 'CT' };

// A new native account whose address is verified through the app's own email.
async function verifiedToken(address, token, beforeVerifying) {
  const signup = await native('signUp', { email: address, password, returnSecureToken: true });
  await beforeVerifying?.(signup.idToken);
  const sent = await app('/api/auth/account-mail', 200, 'POST', { purpose: 'verify', requestId: randomUUID(), idToken: signup.idToken });
  assert.equal((await sent.json()).status, 'accepted', 'Request one app-owned verification email');
  let code;
  const deadline = Date.now() + 300_000;
  while (!code && Date.now() < deadline) {
    const list = await mail('/messages', token);
    for (const item of list['hydra:member'] || []) {
      if (item.subject !== 'Verify your email for Neander Project & Issue Tracking') continue;
      const message = await mail('/messages/' + encodeURIComponent(item.id), token);
      if (!message.to?.some(recipient => recipient.address === address)) continue;
      assert.ok(plainText(message) && hasHtml(message), 'Receive both HTML and plain-text email alternatives');
      for (const raw of message.text.match(/https?:\/\/[^\s]+/g) || []) {
        const action = new URL(raw);
        if (action.origin === origin.origin && action.pathname === '/verify-email') code = action.searchParams.get('oobCode');
      }
      if (code) break;
    }
    if (!code) await new Promise(resolve => setTimeout(resolve, 5000));
  }
  assert.ok(code, 'Receive the native verification link at this exact app origin');
  await native('update', { oobCode: code });
  const signedIn = await native('signInWithPassword', { email: address, password, returnSecureToken: true });
  const identity = await native('lookup', { idToken: signedIn.idToken });
  assert.ok(identity.users?.some(user => user.localId === signup.localId && user.email === address && user.emailVerified === true),
    'Received code must verify the same native identity');
  return signedIn.idToken;
}
const adminToken = await verifiedToken(email, mailToken, idToken => app('/api/auth/managed', 401, 'POST', { idToken, ...setup }));

function rememberSession(response) {
  cookie = response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  assert.ok(cookie.startsWith('issuedesk.' + config.tenantId + '.session='), 'Native identity must establish the app session');
}
rememberSession(await app('/api/auth/managed', 200, 'POST', { idToken: adminToken, ...setup }));

// Emails about work leave only when the schedule calls the function, never with the request that causes them.
let noticeIssue;
async function verifyScheduledNotice() {
  await app('/api/settings/invitations', 201, 'POST', { email: teammateEmail, role: 'Member' });
  const teammateToken = await verifiedToken(teammateEmail, teammateMailToken);
  const adminCookie = cookie;
  let teammate;
  try {
    rememberSession(await app('/api/auth/managed', 200, 'POST', { idToken: teammateToken, name: 'Fictional teammate', joinInvitation: true }));
    teammate = (await (await app('/api/me')).json()).user;
    assert.equal((await (await app('/api/settings/emails')).json()).ready, true, 'Emails about work are ready on this deployment');
  } finally { cookie = adminCookie; }
  noticeIssue = await (await app('/api/issues', 201, 'POST', { title: 'Fictional scheduled notice ' + run, assigneeId: teammate.id })).json();
  const inspected = new Set();
  // Changes wait two minutes for company, and the schedule runs every five.
  const deadline = Date.now() + 720_000;
  while (Date.now() < deadline) {
    for (const item of (await mail('/messages', teammateMailToken))['hydra:member'] || []) {
      if (inspected.has(item.id)) continue;
      const message = await mail('/messages/' + encodeURIComponent(item.id), teammateMailToken);
      inspected.add(item.id);
      if (message.to?.some(recipient => recipient.address === teammateEmail) && plainText(message)?.includes(noticeIssue.title)
        && message.text?.includes(`${origin.origin}/issue/${noticeIssue.identifier}`)) return;
    }
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  assert.fail('The schedule sends the teammate an email about the assigned issue');
}

async function verifyCycleBurndown(planningFixture, verifyReadOnlyIssue, afterCycle) {
  const createCycle = async name => (await app('/api/cycles', 201, 'POST', { name })).json();
  const cycle = await createCycle('Fictional release cycle');
  const empty = await createCycle('Fictional empty cycle');
  const path = '/api/cycles/' + cycle.id;
  const emptyPath = '/api/cycles/' + empty.id;
  const load = async cyclePath => (await app(cyclePath)).json();
  const createIssue = async estimate => (await app('/api/issues', 201, 'POST', {
    title: 'Fictional cycle work ' + estimate, cycleId: cycle.id, estimate,
  })).json();
  const record = ({ id, version }) => ({ id, version });
  const start = async (cyclePath, version) => (await app(cyclePath + '/start', 200, 'POST', { version })).json();
  const close = async (cyclePath, version) => app(cyclePath + '/close', 200, 'POST', { version, unfinishedAction: 'backlog' });

  const three = await createIssue(3);
  const five = await createIssue(5);
  const active = await start(path, cycle.version);
  await app('/api/issues/' + three.id, 200, 'PATCH', { version: three.version, status: 'Done' });
  const two = await createIssue(2);
  await app('/api/issues/bulk', 200, 'POST', { issues: [record(five), record(two)], action: { type: 'status', value: 'Done' } });

  const detail = await load(path);
  assert.deepEqual(detail.burndown.map(point => point.remainingPoints), [8, 5, 7, 0], 'Cycle burndown records all four balances');
  assert.ok(detail.burndown.every(({ at }, index, points) => Number.isFinite(Date.parse(at)) && (!index || at > points[index - 1].at)),
    'Cycle burndown records its changes in timestamp order');
  assert.equal(detail.stats.remaining.estimatePoints, 0);
  assert.equal(detail.stats.completed.estimatePoints, 10);
  assert.deepEqual((await load(path)).burndown, detail.burndown, 'Cycle burndown survives reload');
  if (process.env.NEANDER_CERTIFICATION_BROWSER_PROFILE) {
    const { verifyBrowser } = await import('/certification-browser/probe.mjs');
    const { verifyIssuePlanning, verifyIssueClosures, verifyArchivedIssue, verifyCycleDetail } = await import('/clone-browser.mjs');
    await verifyBrowser({ origin: origin.origin, cookie, scenario: 'issuedesk-issue-planning' }, async (page, check) => {
      await verifyIssuePlanning(page, check, planningFixture);
      await verifyIssueClosures(page, check, planningFixture);
      await verifyReadOnlyIssue(() => verifyArchivedIssue(page, check, planningFixture));
      await verifyCycleDetail(page, check, { cycleId: cycle.id, points: detail.burndown });
      await afterCycle(page, check);
    });
  } else {
    await verifyReadOnlyIssue();
    await close(path, active.version);
  }
  const closed = await load(path);
  assert.equal(closed.cycle.status, 'Completed');
  assert.deepEqual(closed.burndown, detail.burndown, 'Closing preserves the burndown');
  assert.deepEqual(closed.stats, detail.stats, 'Closing preserves the cycle totals');
  const activeEmpty = await start(emptyPath, empty.version);
  const emptyDetail = await load(emptyPath);
  assert.deepEqual(emptyDetail.burndown.map(point => point.remainingPoints), [0], 'Empty cycle has its own zero baseline');
  await close(emptyPath, activeEmpty.version);
  assert.deepEqual((await load(emptyPath)).burndown, emptyDetail.burndown, 'Empty history survives closing');
  assert.deepEqual((await load(path)).burndown, closed.burndown, 'Closing a second cycle cannot change the first history');
}

let issue;
let folderIssue;
let intakeIssue;
const filterIssues = [];
const savedViews = [];
const relatedIssues = [];
const relatedPath = issue => `/api/issues/${issue.id}/related-links`;

async function exerciseRelatedLinks(browser) {
  for (const [label, status] of [['first', 'Todo'], ['second', 'In Progress']]) {
    relatedIssues.push(await (await app('/api/issues', 201, 'POST', {
      title: `Fictional ${label} related issue ${run}`, status,
    })).json());
  }
  const [first, second] = relatedIssues;
  const links = async issue => (await (await app(relatedPath(issue))).json()).links;
  const add = (issue, targetId, status) => app(relatedPath(issue), status, 'POST', { relatedIssueId: targetId });
  const dependencyPath = issue => `/api/issues/${issue.id}/relations`;
  const states = async () => {
    const { issues } = await (await app('/api/issues')).json();
    return relatedIssues.map(({ id }) => {
      const row = issues.find(candidate => candidate.id === id);
      return [row.status, row.isBlocked];
    });
  };
  await add(first, first.id, 400);
  const missing = await add(first, randomUUID(), 404);
  assert.deepEqual(await missing.json(), { error: 'Issue not found' });
  let link;
  let blocker;
  async function addBlocker() {
    const forward = await links(first);
    const reverse = await links(second);
    assert.deepEqual(forward.map(row => row.issueId), [second.id], 'The first issue lists its peer once');
    assert.deepEqual(reverse.map(row => [row.id, row.issueId]), [[forward[0].id, first.id]], 'The second issue lists the same link once');
    link = forward[0];
    await add(second, first.id, 409);
    assert.deepEqual(await states(), [['Todo', false], ['In Progress', false]], 'Related issues keep their status and stay unblocked');
    blocker = await (await app(dependencyPath(first), 201, 'POST', { blockerIssueId: first.id, blockedIssueId: second.id })).json();
    assert.deepEqual(await states(), [['Todo', false], ['In Progress', true]], 'A blocking dependency still blocks its target');
  }
  try {
    if (browser) {
      await browser.verifyRelatedLinks(browser.page, browser.check, { first, second }, addBlocker);
    } else {
      await add(first, second.id, 201);
      await addBlocker();
      await app(`${relatedPath(second)}/${link.id}`, 200, 'DELETE', {});
    }
    assert.deepEqual(await links(first), []);
    assert.deepEqual(await links(second), []);
    const { relations } = await (await app(dependencyPath(second))).json();
    assert.deepEqual(relations.map(({ id }) => id), [blocker.id], 'Removing the related link preserves the blocker');
    assert.deepEqual(await states(), [['Todo', false], ['In Progress', true]]);
  } finally {
    if (blocker) await app(`${dependencyPath(first)}/${blocker.id}`, 200, 'DELETE', {});
  }
}

try {
  const profile = await (await app('/api/me')).json();
  assert.equal(profile.role, 'Admin');
  assert.equal(profile.workspace.name, setup.workspaceName);
  assert.equal(profile.workspace.issueKeyPrefix, setup.issueKeyPrefix);
  assert.equal((await (await app('/api/registration-status')).json()).bootstrapAllowed, false);
  assert.deepEqual((await (await app('/api/issues')).json()).issues, [], 'A new company has no fictional seeded issues');
  const primary = await (await app('/api/projects', 201, 'POST', { name: 'Fictional primary plan ' + run })).json();
  const secondary = await (await app('/api/projects', 201, 'POST', { name: 'Fictional secondary plan ' + run })).json();
  const milestone = await (await app('/api/milestones', 201, 'POST', { projectId: primary.id, name: 'First release' })).json();
  const projectIssues = async (id) => (await (await app(`/api/issues?projectId=${id}`)).json()).issues;
  const intakeProject = await (await app('/api/projects', 201, 'POST', { name: 'Fictional intake project ' + run })).json();
  const intakePath = '/api/issue-intake';
  const request = { title: 'Fictional intake request ' + run, description: 'A fictional request saved through intake.\nFollow-up details.' };
  const submission = { ...request, expectedProjectId: intakeProject.id };
  assert.equal((await (await app(intakePath)).json()).project, null, 'A new workspace has no intake destination');
  await app(intakePath, 409, 'POST', submission);
  await app(intakePath, 400, 'PATCH', { projectId: randomUUID() });
  await app(intakePath, 200, 'PATCH', { projectId: secondary.id });
  const destination = { id: intakeProject.id, name: intakeProject.name };
  assert.deepEqual((await (await app(intakePath, 200, 'PATCH', { projectId: intakeProject.id })).json()).project, destination);
  await app(intakePath, 400, 'POST', { ...submission, title: ' ' });
  await app(intakePath, 400, 'POST', { ...submission, projectId: secondary.id });
  await app(intakePath, 409, 'POST', { ...submission, expectedProjectId: secondary.id });
  assert.deepEqual((await (await app('/api/issues')).json()).issues, [], 'Rejected intake submissions create no issues');
  intakeIssue = await (await app(intakePath, 201, 'POST', submission)).json();
  assert.ok(intakeIssue.id && Number.isInteger(intakeIssue.version));
  assert.equal(intakeIssue.projectId, intakeProject.id, 'Intake uses the configured project');
  const title = 'Fictional staging issue ' + run;
  issue = await (await app('/api/issues', 201, 'POST', { title, projectId: primary.id, milestoneId: milestone.id })).json();
  assert.ok(issue.id && Number.isInteger(issue.version));
  const loaded = await (await app(`/api/issues/${issue.id}`)).json();
  assert.equal(loaded.id, issue.id);
  assert.equal(loaded.title, title);
  assert.equal(loaded.status, 'Backlog');
  const issuePath = `/api/issues/${issue.id}`;
  const patchIssue = async (changes) => {
    issue = await (await app(issuePath, 200, 'PATCH', { version: issue.version, ...changes })).json();
  };
  await patchIssue({ secondaryProjectId: secondary.id });
  const [shared] = await projectIssues(secondary.id);
  assert.equal(shared?.id, issue.id, 'Secondary project opens the same issue');
  assert.equal(shared.projectId, primary.id);
  assert.equal(shared.milestoneId, milestone.id);
  await patchIssue({ status: 'Done' });
  const note = 'Fictional shared planning note';
  const comment = await (await app(issuePath + '/comments', 201, 'POST', { body: note, mentionedUserIds: [] })).json();
  const customStatus = 'Ready for review';
  const defaultStatuses = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'];
  const added = await (await app(`/api/projects/${primary.id}/board-statuses`, 200, 'PATCH', {
    version: primary.version, statuses: [...defaultStatuses, customStatus],
  })).json();
  const orderedStatuses = ['Backlog', 'Todo', 'In Progress', customStatus, 'In Review', 'Done'];
  await app(`/api/projects/${primary.id}/board-statuses`, 200, 'PATCH', {
    version: added.version, statuses: orderedStatuses,
  });
  issue = await (await app(issuePath + '/position', 200, 'PATCH', {
    projectId: primary.id, status: customStatus, placement: 'bottom', version: issue.version,
  })).json();
  const boardIssues = async (id, status) => {
    const search = new URLSearchParams({ projectId: id, projectBoard: 'true', ...(status ? { status } : {}) });
    return (await (await app('/api/issues?' + search)).json()).issues;
  };

  const filters = { status: 'In Progress', priority: 'High', dueFrom: '2040-04-01', dueTo: '2040-04-30' };
  for (const [label, fields] of [
    ['first day', { dueDate: filters.dueFrom }],
    ['last day', { dueDate: filters.dueTo }],
    ['before range', { dueDate: '2040-03-31' }],
    ['after range', { dueDate: '2040-05-01' }],
    ['undated', { dueDate: null }],
    ['wrong status', { dueDate: '2040-04-15', status: 'Todo' }],
    ['wrong priority', { dueDate: '2040-04-15', priority: 'Low' }],
  ]) {
    const created = await (await app('/api/issues', 201, 'POST', {
      title: 'Fictional due-date filter ' + label + ' ' + run,
      status: filters.status, priority: filters.priority, ...fields,
    })).json();
    filterIssues.push(created);
  }
  for (const layout of ['List', 'Board']) {
    const view = await (await app('/api/saved-views', 201, 'POST', {
      name: 'Fictional due-date range ' + layout + ' ' + run, filters, layout, shared: false,
    })).json();
    savedViews.push(view);
    assert.equal(view.layout, layout);
  }
  await app('/api/auth/managed', 200, 'DELETE', {});
  cookie = undefined;
  await app('/api/issues', 401);
  await app(issuePath, 401, 'PATCH', { version: issue.version, status: 'Duplicate' });
  rememberSession(await app('/api/auth/managed', 200, 'POST', { idToken: adminToken }));
  const reopened = await (await app('/api/me')).json();
  assert.equal(reopened.user.id, profile.user.id);
  assert.equal(reopened.workspace.id, profile.workspace.id);
  assert.equal(reopened.role, 'Admin');
  assert.deepEqual((await (await app(intakePath)).json()).project, destination, 'The configured intake project survives reopening');
  const reopenedIntake = await projectIssues(intakeProject.id);
  assert.deepEqual(reopenedIntake.map(({ id, projectId, title, description }) => ({ id, projectId, title, description })), [
    { id: intakeIssue.id, projectId: intakeProject.id, ...request },
  ], 'One issue with the submitted title and description persists in the intake project after reopening');
  const reopenedProject = await (await app(`/api/projects/${primary.id}`)).json();
  assert.deepEqual(reopenedProject.boardStatuses, orderedStatuses, 'Project column order survives reopening');
  const filtered = await boardIssues(primary.id, customStatus);
  assert.deepEqual(filtered.map(({ id, boardStatus }) => [id, boardStatus]), [[issue.id, customStatus]], 'Custom status move and filter survive reopening');
  const isolatedProject = await (await app(`/api/projects/${secondary.id}`)).json();
  assert.equal(isolatedProject.boardStatuses, null, 'The other project keeps its default column order');
  assert.deepEqual((await boardIssues(secondary.id)).map(({ id, boardStatus }) => [id, boardStatus]), [[issue.id, 'Done']], 'The secondary board keeps the shared issue in Done');

  const matchingIds = filterIssues.slice(0, 2).map(({ id }) => id).sort();
  for (const view of savedViews) {
    const saved = await (await app('/api/saved-views/' + view.id)).json();
    assert.equal(saved.layout, view.layout);
    assert.deepEqual(saved.filters, filters, `${view.layout} saved filters survive reopening`);
    const results = await (await app('/api/issues?' + new URLSearchParams(saved.filters))).json();
    assert.deepEqual(results.issues.map(({ id }) => id).sort(), matchingIds, `${view.layout} saved due-date range returns only the matching issues`);
    const page = await app('/saved-views/' + view.id);
    assert.match(page.headers.get('content-type') ?? '', /text\/html/);
    await page.text();
  }
  async function exerciseFolderMove(browser) {
    const names = { folder: 'Fictional folder ' + run, source: 'Fictional source list ' + run, destination: 'Fictional destination list ' + run };
    async function createViaApi() {
      const folder = await (await app('/api/project-folders', 201, 'POST', { name: names.folder })).json();
      const create = async (name) => (await app('/api/projects', 201, 'POST', { name, folderId: folder.id })).json();
      return { folder, source: await create(names.source), destination: await create(names.destination) };
    }
    const { folder, source, destination } = browser ? await browser.createLists(browser.page, names) : await createViaApi();
    const folderMilestone = await (await app('/api/milestones', 201, 'POST', { projectId: source.id, name: 'Fictional milestone' })).json();
    folderIssue = await (await app('/api/issues', 201, 'POST', {
      title: 'Fictional issue to move ' + run, projectId: source.id, milestoneId: folderMilestone.id, assigneeId: profile.user.id,
    })).json();
    const folderIssuePath = '/api/issues/' + folderIssue.id;
    const folderNote = 'Fictional note kept through the move';
    const folderComment = await (await app(folderIssuePath + '/comments', 201, 'POST', { body: folderNote, mentionedUserIds: [] })).json();
    folderIssue = await (await app(folderIssuePath)).json();
    const priorActivity = (await (await app(folderIssuePath + '/activity')).json()).activity;
    assert.ok(priorActivity.some((entry) => entry.action === 'commented' && entry.nextValue?.commentId === folderComment.id));
    assert.deepEqual((await projectIssues(source.id)).map(({ id }) => id), [folderIssue.id]);
    assert.deepEqual(await projectIssues(destination.id), []);

    if (browser) {
      await browser.verifyFolderMove(browser.page, browser.check, { folder, source, destination, issue: folderIssue, assigneeName: profile.user.name, note: folderNote });
    } else {
      await app(folderIssuePath, 200, 'PATCH', { version: folderIssue.version, projectId: destination.id, milestoneId: null });
    }
    const beforeMove = folderIssue;
    folderIssue = await (await app(folderIssuePath)).json();
    assert.equal(folderIssue.version, beforeMove.version + 1, 'Moving a project and clearing its milestone is one update');
    assert.equal(folderIssue.id, beforeMove.id);
    assert.equal(folderIssue.identifier, beforeMove.identifier);
    assert.equal(folderIssue.assigneeId, profile.user.id);
    assert.equal(folderIssue.projectId, destination.id);
    assert.equal(folderIssue.milestoneId, null);
    const reloadedProjects = (await (await app('/api/projects')).json()).projects;
    assert.deepEqual(reloadedProjects.filter((project) => project.folderId === folder.id).map(({ id }) => id).sort(), [source.id, destination.id].sort());
    assert.deepEqual(await projectIssues(source.id), []);
    assert.deepEqual((await projectIssues(destination.id)).map(({ id }) => id), [beforeMove.id]);
    const movedActivity = (await (await app(folderIssuePath + '/activity')).json()).activity;
    const movedComments = (await (await app(folderIssuePath + '/comments')).json()).comments;
    assert.ok(priorActivity.every(({ id }) => movedActivity.some((entry) => entry.id === id)), 'Existing activity survives the move');
    assert.ok(movedActivity.some((entry) => entry.field === 'projectId' && entry.previousValue === source.id && entry.nextValue === destination.id), 'Activity records the project change');
    assert.ok(movedComments.some((entry) => entry.id === folderComment.id && entry.body === folderNote));
  }

  async function verifyReadOnlyIssue(inspectBrowser) {
    issue = await (await app(issuePath)).json();
    issue = await (await app(issuePath, 200, 'DELETE', { version: issue.version })).json();
    try {
      const archived = await (await app(issuePath)).json();
      assert.ok(archived.archivedAt, 'The signed-in session can read the archived issue');
      assert.equal(archived.title, title);
      const historyPath = issuePath + '/activity';
      const before = await (await app(historyPath)).json();
      for (const status of ['Duplicate', 'Canceled']) {
        const rejected = await app(issuePath, 400, 'PATCH', { version: archived.version, status });
        assert.equal((await rejected.json()).error, 'Archived issues are read-only');
      }
      const current = await (await app(issuePath)).json();
      assert.equal(current.status, archived.status, 'Rejected closure preserves the archived status');
      assert.equal(current.version, archived.version, 'Rejected closure preserves the archived version');
      assert.deepEqual(await (await app(historyPath)).json(), before, 'Rejected closure adds no activity');
      await inspectBrowser?.();
    } finally {
      const current = await (await app(issuePath)).json();
      issue = await (await app(issuePath + '/restore', 200, 'POST', { version: current.version })).json();
    }
  }

  await verifyCycleBurndown({ primary, secondary, issue, title, orderedStatuses, customStatus, savedViews, filterIssues, filters }, verifyReadOnlyIssue, async (page, check) => {
    const { createLists, verifyFolderMove, verifyRelatedLinks } = await import('/clone-browser.mjs');
    await exerciseFolderMove({ page, check, createLists, verifyFolderMove });
    await exerciseRelatedLinks({ page, check, verifyRelatedLinks });
  });
  if (!process.env.NEANDER_CERTIFICATION_BROWSER_PROFILE) {
    await exerciseFolderMove();
    await exerciseRelatedLinks();
  }
  issue = await (await app(issuePath)).json();
  for (const outcome of ['Duplicate', 'Canceled']) {
    await patchIssue({ status: outcome });
    assert.equal((await (await app(issuePath)).json()).status, outcome, 'Detail retains the shared closure');
    for (const project of [primary, secondary]) {
      assert.deepEqual((await boardIssues(project.id)).map(({ id, boardStatus }) => [id, boardStatus]), [[issue.id, outcome]], 'Shared closure takes precedence over local board placement');
      assert.deepEqual((await boardIssues(project.id, outcome)).map(({ id }) => id), [issue.id]);
      for (const other of ['Done', 'Duplicate', 'Canceled'].filter((status) => status !== outcome)) {
        assert.deepEqual(await boardIssues(project.id, other), [], 'Other outcomes exclude the closed issue');
      }
      const result = await (await app('/api/issues?' + new URLSearchParams({ projectId: project.id, status: outcome }))).json();
      assert.deepEqual(result.issues.map(({ id }) => id), [issue.id], 'Shared list filter returns the closed issue');
    }
    assert.deepEqual(await boardIssues(primary.id, customStatus), [], 'Closed issue is absent from the custom active column');
    await patchIssue({ status: 'In Progress' });
    assert.deepEqual((await boardIssues(primary.id, customStatus)).map(({ id }) => id), [issue.id], 'Reopening restores local placement');
    assert.deepEqual((await boardIssues(secondary.id, 'In Progress')).map(({ id }) => id), [issue.id], 'Reopening restores shared active status');
    const { activity } = await (await app(issuePath + '/activity')).json();
    assert.ok(activity.some(({ field, previousValue, nextValue }) => field === 'status' && previousValue === 'Done' && nextValue === outcome), 'Closure is recorded in activity');
    assert.ok(activity.some(({ field, previousValue, nextValue }) => field === 'status' && previousValue === outcome && nextValue === 'In Progress'), 'Reopening is recorded in activity');
    await patchIssue({ status: 'Done' });
  }
  assert.deepEqual((await (await app(`/api/projects/${primary.id}`)).json()).boardStatuses, orderedStatuses);
  assert.equal((await (await app(`/api/projects/${secondary.id}`)).json()).boardStatuses, null);
  for (const plan of [primary, secondary]) {
    const [row, ...duplicates] = await projectIssues(plan.id);
    assert.equal(duplicates.length, 0);
    assert.equal(row?.id, issue.id, 'Reloaded project lists the same issue exactly once');
    assert.equal(row.title, title);
    assert.equal(row.status, 'Done');
    const rowPath = `/api/issues/${row.id}`;
    const { comments } = await (await app(rowPath + '/comments')).json();
    assert.ok(comments.some((entry) => entry.id === comment.id && entry.body === note), 'Shared comment persists');
    const { activity } = await (await app(rowPath + '/activity')).json();
    assert.ok(activity.some((entry) => entry.field === 'status' && entry.nextValue === 'Done'), 'Shared status history persists');
    assert.ok(activity.some((entry) => entry.action === 'commented' && entry.nextValue?.commentId === comment.id), 'Shared comment history persists');
  }
  await patchIssue({ secondaryProjectId: null });
  assert.deepEqual(await projectIssues(secondary.id), [], 'Unlink removes only the secondary membership');
  const [retained] = await projectIssues(primary.id);
  assert.equal(retained?.id, issue.id);
  assert.equal(retained.milestoneId, milestone.id);
  await verifyScheduledNotice();
} finally {
  try {
    if (noticeIssue?.id) await app('/api/issues/' + noticeIssue.id, 200, 'DELETE', { version: noticeIssue.version });
    if (folderIssue?.id) {
      const currentFolderIssue = await (await app('/api/issues/' + folderIssue.id)).json();
      await app('/api/issues/' + folderIssue.id, 200, 'DELETE', { version: currentFolderIssue.version });
    }
    if (issue?.id) await app(`/api/issues/${issue.id}`, 200, 'DELETE', { version: issue.version });
    if (intakeIssue?.id) await app(`/api/issues/${intakeIssue.id}`, 200, 'DELETE', { version: intakeIssue.version });
    for (const view of savedViews) await app('/api/saved-views/' + view.id, 200, 'DELETE', { version: view.version });
    for (const row of filterIssues) await app('/api/issues/' + row.id, 200, 'DELETE', { version: row.version });
    for (const row of relatedIssues) {
      const path = '/api/issues/' + row.id;
      const current = await (await app(path)).json();
      await app(path, 200, 'DELETE', { version: current.version });
    }
  } finally {
    await app('/api/auth/managed', 200, 'DELETE', {});
    cookie = undefined;
  }
}
await app('/api/issues', 401);
await app('/api/project-folders', 401);
await app(relatedPath(relatedIssues[0]), 401);
// The trusted runner removes the disposable project/native bindings. Receipts
// never export inbox addresses, links, tokens or passwords.
await writeFile(process.argv[2], JSON.stringify({
  database: { status: 'passed', reference: `issue:${issue.id} shared across two projects with custom column order, move, filtering after reopen, project isolation, comment, history and secondary unlink verified. Saved List and Board pages loaded; their persisted filters returned only the two date-boundary matches through the API. Intake saved one issue with the submitted title and description in the configured project after reopening. Invalid, destination override and stale destination submissions created zero issues. An assigned issue moved between two lists in one folder with ID, assignee and history intact. Cycle API returned timestamp-ordered 8, 5, 7, 0, preserved the series and totals across reload and close, and isolated an empty cycle. Related links persisted from both issues without blocking, rejected self-links and duplicates, and were removed without affecting a blocker. Both fictional related issues were archived during cleanup.` },

  auth: { status: 'passed', reference: 'native verified identity, empty company and reopened Admin app session' },
  email: { status: 'passed', reference: 'received Neander Project & Issue Tracking verification HTML/plain and redeemed native code' },
  scheduling: { status: 'passed', reference: `scheduled-notice:${noticeIssue.id}` },
  functions: { status: 'passed', reference: `issuedesk-jobs-delivery:${noticeIssue.id}` },
}));
