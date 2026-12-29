// Runs the browser part of the hosted certification against the built app, so that it follows every change of the pages.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';
import * as browserChecks from '../.neander/certify-browser.mjs';
import { nativeLogin } from './testing/native-auth.mjs';

const origin = new URL(process.argv[2]).origin;
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname), 'Use a loopback test app');
const run = randomUUID().slice(0, 8);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 1000 }, timezoneId: 'UTC' });
  await nativeLogin(context.request, origin, { email: process.env.CERTIFICATION_EMAIL, password: process.env.CERTIFICATION_PASSWORD });
  const app = async (path, method = 'GET', data, status = method === 'POST' ? 201 : 200) => {
    const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data ? { data } : {}) });
    assert.equal(response.status(), status, `${method} ${path}: ${await response.text()}`);
    return response.json();
  };
  const newIssue = (title, fields = {}) => app('/api/issues', 'POST', { title: `${title} ${run}`, ...fields });
  const newProject = name => app('/api/projects', 'POST', { name: `${name} ${run}` });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  let count = 0;
  const check = (name, passed) => { assert.equal(passed, true, name); count += 1; };

  // The same preparation as in .neander/certify.mjs.
  const primary = await newProject('Primary plan');
  const secondary = await newProject('Secondary plan');
  const customStatus = 'Ready for review';
  const orderedStatuses = ['Backlog', 'Todo', 'In Progress', customStatus, 'In Review', 'Done'];
  await app(`/api/projects/${primary.id}/board-statuses`, 'PATCH', { version: primary.version, statuses: orderedStatuses });
  let issue = await newIssue('Staging issue', { projectId: primary.id });
  issue = await app('/api/issues/' + issue.id, 'PATCH', { version: issue.version, secondaryProjectId: secondary.id, status: 'Done' });
  issue = await app(`/api/issues/${issue.id}/position`, 'PATCH', { projectId: primary.id, status: customStatus, placement: 'bottom', version: issue.version });
  const filters = { status: 'In Progress', priority: 'High', dueFrom: '2040-04-01', dueTo: '2040-04-30' };
  const filterIssues = [];
  for (const dueDate of [filters.dueFrom, filters.dueTo, '2040-03-31', '2040-05-01']) filterIssues.push(await newIssue('Due ' + dueDate, { status: filters.status, priority: filters.priority, dueDate }));
  const savedViews = [];
  for (const layout of ['List', 'Board']) savedViews.push(await app('/api/saved-views', 'POST', { name: `Due range ${layout} ${run}`, filters, layout, shared: false }));
  const fixture = { primary, secondary, issue, title: issue.title, customStatus, orderedStatuses, savedViews, filterIssues, filters };
  await browserChecks.verifyIssuePlanning(page, check, fixture);
  await browserChecks.verifyIssueClosures(page, check, fixture);
  await app('/api/issues/' + issue.id, 'DELETE', { version: (await app('/api/issues/' + issue.id)).version });
  await browserChecks.verifyArchivedIssue(page, check, fixture);

  const cycle = await app('/api/cycles', 'POST', { name: 'Release cycle ' + run });
  const work = estimate => newIssue('Cycle work ' + estimate, { cycleId: cycle.id, estimate });
  const [three, five] = [await work(3), await work(5)];
  await app(`/api/cycles/${cycle.id}/start`, 'POST', { version: cycle.version }, 200);
  await app('/api/issues/' + three.id, 'PATCH', { version: three.version, status: 'Done' });
  const two = await work(2);
  await app('/api/issues/bulk', 'POST', { issues: [five, two].map(({ id, version }) => ({ id, version })), action: { type: 'status', value: 'Done' } }, 200);
  await browserChecks.verifyCycleDetail(page, check, { cycleId: cycle.id, points: (await app('/api/cycles/' + cycle.id)).burndown });

  const lists = await browserChecks.createLists(page, { folder: 'Folder ' + run, source: 'Source ' + run, destination: 'Destination ' + run });
  const me = (await app('/api/me')).user;
  const moved = await newIssue('Move me', { projectId: lists.source.id, assigneeId: me.id });
  await app(`/api/issues/${moved.id}/comments`, 'POST', { body: 'A note ' + run, mentionedUserIds: [] });
  await browserChecks.verifyFolderMove(page, check, { ...lists, issue: moved, assigneeName: me.name, note: 'A note ' + run });

  const [first, second] = [await newIssue('First related', { status: 'Todo' }), await newIssue('Second related', { status: 'In Progress' })];
  await browserChecks.verifyRelatedLinks(page, check, { first, second }, () => app(`/api/issues/${first.id}/relations`, 'POST', { blockerIssueId: first.id, blockedIssueId: second.id }));
  console.log(`Certification in the browser passed: ${count} checks on the built app.`);
} finally { await browser.close(); }
