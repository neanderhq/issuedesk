// Self-contained probe for the certifier's bare Node image and fresh project.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const origin = new URL(process.env.NEANDER_CERTIFICATION_ORIGIN);
const email = process.env.NEANDER_CERTIFICATION_INBOX;
const mailToken = process.env.NEANDER_CERTIFICATION_MAIL_TOKEN;
assert.equal(origin.href, `${origin.origin}/`);
assert.equal(origin.protocol, 'https:');
assert.ok(email && mailToken, 'Require the scoped disposable certification inbox');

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
async function mail(path) {
  const response = await fetch(new URL(path, 'https://api.mail.tm'), {
    headers: { Authorization: 'Bearer ' + mailToken }, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.equal(response.status, 200, 'Read the scoped disposable inbox');
  return response.json();
}

const ready = await app('/ready');
assert.equal(await ready.text(), '');
assert.equal(ready.headers.has('set-cookie'), false);
await app('/api/health');
await app('/api/issues', 401);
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
const signup = await native('signUp', { email, password, returnSecureToken: true });
const setup = { name: 'Fictional certification admin', workspaceName: 'IssueDesk certification ' + run, issueKeyPrefix: 'CT' };
await app('/api/auth/managed', 401, 'POST', { idToken: signup.idToken, ...setup });
const sent = await app('/api/auth/account-mail', 200, 'POST', { purpose: 'verify', requestId: randomUUID(), idToken: signup.idToken });
assert.equal((await sent.json()).status, 'accepted', 'Request one app-owned verification email');

let code;
const deadline = Date.now() + 300_000;
while (!code && Date.now() < deadline) {
  const list = await mail('/messages');
  for (const item of list['hydra:member'] || []) {
    if (item.subject !== 'Verify your email for IssueDesk') continue;
    const message = await mail('/messages/' + encodeURIComponent(item.id));
    if (!message.to?.some(recipient => recipient.address === email)) continue;
    assert.ok(message.text && message.html?.length, 'Receive both HTML and plain-text email alternatives');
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
const signedIn = await native('signInWithPassword', { email, password, returnSecureToken: true });
const identity = await native('lookup', { idToken: signedIn.idToken });
assert.ok(identity.users?.some(user => user.localId === signup.localId && user.email === email && user.emailVerified === true),
  'Received code must verify the same native identity');

function rememberSession(response) {
  cookie = response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
  assert.ok(cookie.startsWith('issuedesk.' + config.tenantId + '.session='), 'Native identity must establish the app session');
}
rememberSession(await app('/api/auth/managed', 200, 'POST', { idToken: signedIn.idToken, ...setup }));

async function verifyCycleBurndown(planningFixture, afterCycle) {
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
    const { verifyIssuePlanning, verifyCycleDetail } = await import('/clone-browser.mjs');
    await verifyBrowser({ origin: origin.origin, cookie, scenario: 'issuedesk-issue-planning' }, async (page, check) => {
      await verifyIssuePlanning(page, check, planningFixture);
      await verifyCycleDetail(page, check, { cycleId: cycle.id, points: detail.burndown });
      await afterCycle(page, check);
    });
  } else {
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
let retestedIssue;
let releaseMilestonePath;
let intakeIssue;
const filterIssues = [];
const savedViews = [];
try {
  const profile = await (await app('/api/me')).json();
  assert.equal(profile.role, 'Admin');
  assert.equal(profile.workspace.name, setup.workspaceName);
  assert.equal(profile.workspace.issueKeyPrefix, setup.issueKeyPrefix);
  assert.equal((await (await app('/api/registration-status')).json()).bootstrapAllowed, false);
  assert.deepEqual((await (await app('/api/issues')).json()).issues, [], 'A new company has no fictional seeded issues');
  const primary = await (await app('/api/projects', 201, 'POST', { name: 'Fictional primary plan ' + run })).json();
  const secondary = await (await app('/api/projects', 201, 'POST', { name: 'Fictional secondary plan ' + run })).json();
  const milestone = await (await app('/api/milestones', 201, 'POST', { projectId: primary.id, name: '1.2.1' })).json();
  releaseMilestonePath = '/api/milestones/' + milestone.id;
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
  rememberSession(await app('/api/auth/managed', 200, 'POST', { idToken: signedIn.idToken }));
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
  const previousRelease = await (await app('/api/milestones', 201, 'POST', { projectId: primary.id, name: '1.2.0' })).json();
  const previousPath = '/api/milestones/' + previousRelease.id;
  const earlierNotes = 'Fictional 1.2.0 baseline';
  const latestNotes = 'Fictional 1.2.1 retest complete';
  retestedIssue = await (await app('/api/issues', 201, 'POST', { title: 'Fictional second retest ' + run, projectId: primary.id })).json();
  const linkedIssueIds = [issue.id, retestedIssue.id].sort();
  await app(previousPath, 200, 'PATCH', { version: previousRelease.version, releaseNotes: earlierNotes });
  const savedRelease = await (await app(releaseMilestonePath, 200, 'PATCH', {
    version: milestone.version, releaseNotes: latestNotes, linkedIssueIds,
  })).json();
  await app(releaseMilestonePath, 400, 'PATCH', {
    version: savedRelease.version, releaseNotes: 'Should not save', linkedIssueIds: [filterIssues[0].id],
  });
  const readRelease = async (path) => (await app(path)).json();
  const reopenedRelease = await readRelease(releaseMilestonePath);
  assert.equal(reopenedRelease.releaseNotes, latestNotes, '1.2.1 notes persist after reopening');
  assert.deepEqual(reopenedRelease.linkedIssueIds, linkedIssueIds, 'Both validated issue links persist after reopening');
  const revisedNotes = latestNotes + '\nFollow-up verified.';
  const revised = await (await app(releaseMilestonePath, 200, 'PATCH', {
    version: reopenedRelease.version, releaseNotes: revisedNotes,
  })).json();
  const projectWithNotes = await (await app(`/api/projects/${primary.id}`)).json();
  const currentRelease = projectWithNotes.milestones.find(({ id }) => id === milestone.id);
  assert.ok(currentRelease, 'Project details include the 1.2.1 milestone');
  assert.equal(currentRelease.releaseNotes, revisedNotes, 'Edited 1.2.1 notes persist in project details');
  assert.deepEqual(currentRelease.linkedIssueIds, linkedIssueIds, 'Editing notes preserves the issue links');
  const earlierRelease = await readRelease(previousPath);
  assert.equal(earlierRelease.releaseNotes, earlierNotes, 'Editing 1.2.1 preserves the 1.2.0 notes');
  assert.deepEqual(earlierRelease.linkedIssueIds, [], '1.2.0 does not inherit the 1.2.1 links');

  await verifyCycleBurndown({ primary, secondary, title, orderedStatuses, customStatus, savedViews, filterIssues, filters }, async (page, check) => {
    await app(releaseMilestonePath, 200, 'PATCH', { version: revised.version, linkedIssueIds: [issue.id] });
    const { verifyReleaseNotes } = await import('/clone-browser.mjs');
    await verifyReleaseNotes(page, check, { primary, milestone, previousRelease, earlierNotes, revisedNotes, issue, retestedIssue });
  });
  await patchIssue({ secondaryProjectId: null });
  assert.deepEqual(await projectIssues(secondary.id), [], 'Unlink removes only the secondary membership');
  const retained = (await projectIssues(primary.id)).find(row => row.id === issue.id);
  assert.equal(retained?.id, issue.id);
  assert.equal(retained.milestoneId, milestone.id);
} finally {
  try {
    if (issue?.id) await app(`/api/issues/${issue.id}`, 200, 'DELETE', { version: issue.version });
    if (retestedIssue?.id) await app(`/api/issues/${retestedIssue.id}`, 200, 'DELETE', { version: retestedIssue.version });
    if (intakeIssue?.id) await app(`/api/issues/${intakeIssue.id}`, 200, 'DELETE', { version: intakeIssue.version });
    for (const view of savedViews) await app('/api/saved-views/' + view.id, 200, 'DELETE', { version: view.version });
    for (const row of filterIssues) await app('/api/issues/' + row.id, 200, 'DELETE', { version: row.version });
  } finally {
    await app('/api/auth/managed', 200, 'DELETE', {});
    cookie = undefined;
  }
}
await app('/api/issues', 401);
await app(releaseMilestonePath, 401);
// The trusted runner removes the disposable project/native bindings. Receipts
// never export inbox addresses, links, tokens or passwords.
await writeFile(process.argv[2], JSON.stringify({
  database: { status: 'passed', reference: `issue:${issue.id} shared across two projects with custom column order, move, filtering after reopen, project isolation, comment, history and secondary unlink verified. Saved List and Board pages loaded; their persisted filters returned only the two date-boundary matches through the API. Intake saved one issue with the submitted title and description in the configured project after reopening. Invalid, destination override and stale destination submissions created zero issues. Distinct 1.2.0 and 1.2.1 release notes survived reopening and editing; both validated issue links persisted. Out-of-project links and signed-out access were rejected. Cycle API returned timestamp-ordered 8, 5, 7, 0, preserved the series and totals across reload and close, and isolated an empty cycle.` },

  auth: { status: 'passed', reference: 'native verified identity, empty company and reopened Admin app session' },
  email: { status: 'passed', reference: 'received IssueDesk verification HTML/plain and redeemed native code' },
}));
