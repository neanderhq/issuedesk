// Deleting an issue: what the question says, where it stays hidden, how it comes back, and when it is gone for good.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';
import { says, write } from './testing/text-editor.mjs';

const { origin, db, run, api, context, person, check, runJobs, finish } = await openChecks();
const name = text => `${text} ${run}`;
const newIssue = (title, fields = {}, as = api) => as('/api/issues', 'POST', { title: name(title), ...fields }, 201);
const read = id => api('/api/issues/' + id);
const remove = async (issue, as = api, status = 200) => as(`/api/issues/${issue.id}/deletion`, 'POST', { version: (await db.query('SELECT version FROM issues WHERE id=$1', [issue.id])).rows[0].version }, status);
const restore = (issue, as = api, status = 200) => as(`/api/deleted-issues/${issue.id}/restore`, 'POST', {}, status);
const ids = async (path, key = 'issues') => (await api(path))[key].map(item => item.id);
const count = async (table, issue) => Number((await db.query(`SELECT count(*) n FROM ${table} WHERE issue_id=$1`, [issue.id])).rows[0].n);
const row = (page, issue) => page.getByRole('table', { name: 'Deleted issues' }).getByRole('row').filter({ hasText: issue.identifier });

try {
  const member = await person('Robin Deletes');
  const other = await person('Kit Watches');

  await check('the question says what goes along, and restoring brings all of it back', async page => {
    const project = await api('/api/projects', 'POST', { name: name('Harbor') }, 201);
    const cycle = (await api('/api/cycles')).cycles.find(item => item.status === 'Upcoming');
    const label = await api('/api/labels', 'POST', { name: name('Kept'), color: '#60a5fa' }, 201);
    const issue = await newIssue('Wrong ticket', { projectId: project.id, cycleId: cycle.id, labelIds: [label.id], dueDate: '2027-02-03', estimate: 5, status: 'In Progress', description: 'All of this comes back' });
    const waiting = await newIssue('Waits for it');
    const related = await newIssue('Related to it');
    const child = await api(`/api/issues/${issue.id}/sub-issues`, 'POST', { title: name('Small part') }, 201);
    await api(`/api/issues/${issue.id}/relations`, 'POST', { blockerIssueId: issue.id, blockedIssueId: waiting.id }, 201);
    await api(`/api/issues/${issue.id}/related-links`, 'POST', { relatedIssueId: related.id }, 201);
    await api(`/api/issues/${issue.id}/comments`, 'POST', { body: 'First', mentionedUserIds: [] }, 201);
    await api(`/api/issues/${issue.id}/comments`, 'POST', { body: 'Second', mentionedUserIds: [] }, 201);
    const file = await context.request.post(`${origin}/api/issues/${issue.id}/attachments`, { headers: { origin }, multipart: { file: { name: 'plan.txt', mimeType: 'text/plain', buffer: Buffer.from('A fictional plan') } } });
    assert.equal(file.status(), 201, await file.text());
    const [attachment] = (await api(`/api/issues/${issue.id}/attachments`)).attachments;
    const before = await read(issue.id);
    const beforeProgress = (await api('/api/projects/' + project.id)).progress.totalIssues;

    await page.goto(origin + '/issue/' + issue.identifier);
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete issue' }).click();
    const question = page.getByRole('alertdialog', { name: `Delete ${issue.identifier}?` });
    await expect(question).toContainText('It moves to Deleted issues with 2 comments, 1 attachment and its history. It can be restored for 30 days, then it is removed for good.');
    await expect(question).toContainText('Its sub-issue stays and stands on its own. 1 issue no longer waits for it.');
    await question.getByRole('button', { name: 'Cancel' }).click();
    assert.equal((await read(issue.id)).version, before.version);
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete issue' }).click();
    await question.getByRole('button', { name: 'Delete issue' }).click();
    await expect(page.getByRole('heading', { name: `${issue.identifier} was deleted` })).toBeVisible();

    // Nothing else shows it any more.
    for (const path of ['/api/issues', '/api/issues?archived=true', '/api/issues?q=' + encodeURIComponent(name('Wrong ticket')), `/api/issues?projectId=${project.id}`, `/api/issues?labelId=${label.id}`]) assert.ok(!(await ids(path)).includes(issue.id), path);
    assert.equal((await api('/api/projects/' + project.id)).progress.totalIssues, beforeProgress - 1);
    assert.ok(!JSON.stringify(await api('/api/cycles/' + cycle.id)).includes(issue.id), 'The cycle does not show it');
    assert.equal((await api('/api/issues')).issues.find(item => item.id === waiting.id).isBlocked, false);
    assert.deepEqual((await api(`/api/issues/${waiting.id}/relations`)).relations, []);
    assert.deepEqual((await api(`/api/issues/${related.id}/related-links`)).links, []);
    assert.equal((await read(child.id)).parentIssueId, null);
    assert.equal((await api('/api/labels')).labels.find(item => item.id === label.id).archivedIssueCount, 0);
    const csv = await context.request.get(origin + '/api/issues/csv/export');
    assert.ok(!(await csv.text()).includes(name('Wrong ticket')), 'The export leaves it out');
    await api('/api/issues/' + issue.id, 'GET', undefined, 410);
    await api(`/api/issues/${issue.id}/comments`, 'GET', undefined, 410);
    await api('/api/attachments/' + attachment.id, 'GET', undefined, 404);
    await api('/api/issues/' + issue.id, 'PATCH', { title: 'Still here?', version: before.version + 1 }, 410);

    // The way back, through the archive.
    await page.goto(origin + '/archive');
    await page.getByRole('main').getByRole('link', { name: 'Deleted issues' }).click();
    await expect(row(page, issue)).toContainText('Deleted by Maya Chen');
    await row(page, issue).getByRole('button', { name: `Restore ${issue.identifier}` }).click();
    await expect(page.getByRole('status')).toContainText(`${issue.identifier} is back, with everything on it.`);
    await expect(row(page, issue)).toHaveCount(0);
    const after = await read(issue.id);
    for (const field of ['title', 'description', 'status', 'priority', 'projectId', 'cycleId', 'dueDate', 'estimate', 'position', 'archivedAt', 'createdAt', 'labels']) assert.deepEqual(after[field], before[field], field);
    assert.deepEqual((await api(`/api/issues/${issue.id}/comments`)).comments.map(item => item.body), ['First', 'Second']);
    assert.equal((await context.request.get(`${origin}/api/attachments/${attachment.id}`)).status(), 200);
    assert.equal((await api(`/api/issues/${waiting.id}/relations`)).relations.length, 1);
    assert.equal((await api(`/api/issues/${related.id}/related-links`)).links.length, 1);
    assert.equal((await read(child.id)).parentIssueId, issue.id);
    const actions = (await api(`/api/issues/${issue.id}/activity`)).activity.map(item => item.action);
    assert.ok(actions.includes('deleted') && actions.includes('undeleted') && actions.includes('created'));
  });

  await check('an open page and an old link say that the issue was deleted', async page => {
    const issue = await newIssue('Open elsewhere');
    await page.goto(origin + '/issue/' + issue.identifier);
    await write(page.getByRole('textbox', { name: 'Write a comment' }), 'Typed before it went away');
    await remove(issue);
    await expect(page.getByRole('heading', { name: `${issue.identifier} was deleted` })).toBeVisible({ timeout: 12000 });
    await page.getByRole('button', { name: 'Restore issue' }).click();
    await says(page.getByRole('textbox', { name: 'Write a comment' }), 'Typed before it went away');
    assert.equal((await read(issue.id)).archivedAt, null);
  });

  await check('deleting in the drawer leaves the way back open, and the list behind it follows', async page => {
    const issue = await newIssue('From the drawer');
    await page.goto(`${origin}/list?issue=${issue.identifier}`);
    const drawer = page.locator('.record-drawer');
    await drawer.getByRole('button', { name: 'More actions', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Open as a page' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Delete issue' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete issue' }).click();
    await expect(drawer.getByRole('heading', { name: `${issue.identifier} was deleted` })).toBeVisible();
    await expect(drawer.getByRole('button')).toHaveCount(2);
    const behind = page.locator(`[data-app-content] a[href="/issue/${issue.identifier}"]`);
    await expect(behind).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Restore issue' }).click();
    await expect(drawer.getByRole('textbox', { name: 'Issue title', exact: true })).toHaveValue(name('From the drawer'));
    await expect(behind).toHaveCount(1);
  }, { viewport: { width: 390, height: 800 } });

  await check('an archived issue comes back to the archive', async page => {
    const issue = await newIssue('Put away first');
    const { archivedAt } = await api('/api/issues/' + issue.id, 'DELETE', { version: issue.version });
    await page.goto(origin + '/issue/' + issue.identifier);
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete issue' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete issue' }).click();
    await expect(page.getByRole('heading', { name: `${issue.identifier} was deleted` })).toBeVisible();
    assert.ok(!(await ids('/api/issues?archived=true')).includes(issue.id));
    await page.goto(origin + '/archive/deleted');
    await row(page, issue).getByRole('button').click();
    await expect(page.getByRole('status')).toContainText('is back in the archive');
    assert.equal((await read(issue.id)).archivedAt, archivedAt);
  });

  await check('only its creator and Admins delete an issue, and the server says so too', async page => {
    const mine = await newIssue('By the member', {}, member.api);
    const theirs = await newIssue('By the Admin');
    await page.goto(origin + '/issue/' + theirs.identifier);
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Delete issue' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await remove(theirs, member.api, 403);
    await page.goto(origin + '/issue/' + mine.identifier);
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete issue' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete issue' }).click();
    await expect(page.getByRole('button', { name: 'Restore issue' })).toBeVisible();
    await restore(mine, other.api, 403);
    const listed = (await other.api('/api/deleted-issues')).issues.find(item => item.id === mine.id);
    assert.equal(listed.canRestore, false);
    await restore(mine, member.api);
    await remove(theirs);
    await page.goto(origin + '/archive/deleted');
    await expect(row(page, theirs)).toBeVisible();
    await expect(page.getByRole('main')).toContainText('The person who created or deleted it or an Admin can restore it.');
    await expect(row(page, theirs).getByRole('button')).toHaveCount(0);
  }, { as: member.context });

  await check('a change made in the meantime is shown before anything is deleted', async page => {
    const issue = await newIssue('Changed meanwhile');
    await page.goto(origin + '/issue/' + issue.identifier);
    await page.route('**/api/changes*', route => route.abort());
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete issue' }).click();
    await api('/api/issues/' + issue.id, 'PATCH', { title: name('Now it matters'), version: issue.version });
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete issue' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Someone else changed this issue' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Issue title', exact: true })).toHaveValue(name('Now it matters'));
    assert.equal((await read(issue.id)).archivedAt, null);
  });

  await check('notices of a deleted issue wait too', async () => {
    const issue = await newIssue('With a notice', { assigneeId: member.id });
    const unread = async () => (await member.api('/api/notifications/unread-count')).unreadCount;
    const before = await unread();
    await remove(issue);
    assert.equal(await unread(), before - 1);
    assert.ok(!(await member.api('/api/notifications')).notifications.some(item => item.issueId === issue.id));
    await restore(issue);
    assert.equal(await unread(), before);
  });

  await check('after 30 days the job removes it for good, and only then', async () => {
    const old = await newIssue('Long gone');
    const recent = await newIssue('Still restorable');
    const kept = await newIssue('Only archived');
    await api(`/api/issues/${old.id}/comments`, 'POST', { body: 'Goes too', mentionedUserIds: [] }, 201);
    const comment = await api(`/api/issues/${kept.id}/comments`, 'POST', { body: 'A wrong comment', mentionedUserIds: [] }, 201);
    await api('/api/comments/' + comment.id, 'DELETE', { version: comment.version });
    await api('/api/issues/' + kept.id, 'DELETE', { version: kept.version });
    await remove(old); await remove(recent);
    await db.query("UPDATE issues SET archived_at=now()-interval '31 days', deleted_at=now()-interval '31 days' WHERE id=$1", [old.id]);
    await db.query("UPDATE issues SET archived_at=now()-interval '29 days', deleted_at=now()-interval '29 days' WHERE id=$1", [recent.id]);
    await db.query("UPDATE issues SET archived_at=now()-interval '400 days' WHERE id=$1", [kept.id]);
    await db.query("UPDATE comments SET deleted_at=now()-interval '31 days' WHERE id=$1", [comment.id]);
    // Also before the job ran, 30 days are 30 days.
    assert.ok(!(await ids('/api/deleted-issues')).includes(old.id));
    await restore(old, api, 404);
    await runJobs(404, 'f'.repeat(64));
    assert.equal(await count('comments', old), 1);
    const { removed } = await runJobs();
    assert.deepEqual([removed.issues >= 1, removed.comments >= 1], [true, true]);
    assert.equal((await db.query('SELECT 1 FROM issues WHERE id=$1', [old.id])).rowCount, 0);
    for (const table of ['comments', 'activity', 'issue_followers']) assert.equal(await count(table, old), 0, table);
    assert.equal(await count('comments', kept), 0);
    assert.ok((await ids('/api/deleted-issues')).includes(recent.id));
    assert.ok((await ids('/api/issues?archived=true')).includes(kept.id));
    assert.deepEqual((await runJobs()).removed, { issues: 0, comments: 0 });
    // Its number is not given to another issue.
    assert.ok((await newIssue('After it')).issueNumber > old.issueNumber);
  });

  await check('a blocker in the archive stays visible, and a refused dependency says why', async page => {
    const blocker = await newIssue('Archived blocker'), blocked = await newIssue('Blocked by it'), third = await newIssue('Would be a circle');
    await api(`/api/issues/${blocked.id}/relations`, 'POST', { blockerIssueId: blocker.id, blockedIssueId: blocked.id }, 201);
    await api(`/api/issues/${third.id}/relations`, 'POST', { blockerIssueId: blocked.id, blockedIssueId: third.id }, 201);
    await api('/api/issues/' + blocker.id, 'DELETE', { version: (await read(blocker.id)).version });
    await page.goto(origin + '/issue/' + blocked.identifier);
    const section = page.getByRole('region', { name: 'Linked issues' });
    await expect(section.getByRole('group', { name: 'Blocked by' })).toContainText(blocker.identifier);
    await expect(section).toContainText(blocker.title);
    await expect(section.getByText('Archived', { exact: true })).toBeVisible();
    await section.getByRole('button', { name: 'Link an issue' }).click();
    await expect(section.getByRole('combobox', { name: 'Kind of link' })).toHaveText('Blocked by');
    await section.getByRole('combobox', { name: 'Find an issue to link' }).fill(third.title);
    await page.getByRole('option', { name: new RegExp(third.title) }).click();
    await expect(section.getByRole('alert')).toContainText('circular dependency');
    await page.waitForTimeout(3500);
    await expect(section.getByRole('alert')).toContainText('circular dependency');
  });

  await check('an archived issue does not change behind the screen, and stays in its cycle', async () => {
    const issue = await newIssue('Read only');
    const comment = await api(`/api/issues/${issue.id}/comments`, 'POST', { body: 'Before', mentionedUserIds: [] }, 201);
    const archived = await api('/api/issues/' + issue.id, 'DELETE', { version: issue.version });
    await api('/api/issues/' + issue.id, 'PATCH', { title: name('Changed anyway'), version: archived.version }, 400);
    await api(`/api/issues/${issue.id}/comments`, 'POST', { body: 'After', mentionedUserIds: [] }, 409);
    await api('/api/comments/' + comment.id, 'PATCH', { body: 'After', version: comment.version }, 409);
    await api(`/api/issues/${issue.id}/sub-issues`, 'POST', { title: name('After') }, 409);
    assert.equal((await read(issue.id)).title, issue.title);
  });

  await check('a comment is deleted on screen after a question', async page => {
    const issue = await newIssue('With comments');
    await api(`/api/issues/${issue.id}/comments`, 'POST', { body: 'This one stays', mentionedUserIds: [] }, 201);
    await member.api(`/api/issues/${issue.id}/comments`, 'POST', { body: 'This one goes', mentionedUserIds: [] }, 201);
    await page.goto(origin + '/issue/' + issue.identifier);
    await page.getByRole('listitem').filter({ hasText: 'This one goes' }).getByRole('button', { name: 'Delete comment' }).click();
    await page.getByRole('alertdialog', { name: 'Delete this comment?' }).getByRole('button', { name: 'Delete comment' }).click();
    await expect(page.getByText('This one goes')).toHaveCount(0);
    await expect(page.getByText('This one stays')).toBeVisible();
    assert.deepEqual((await api(`/api/issues/${issue.id}/comments`)).comments.map(item => item.body), ['This one stays']);
  });

  await check('an empty list and a failed one look different, also on a small phone', async page => {
    await page.route('**/api/deleted-issues', route => route.fulfill({ status: 503, json: { error: 'The server is busy.' } }));
    await page.goto(origin + '/archive/deleted');
    await expect(page.getByRole('alert').filter({ hasText: 'The server is busy.' })).toBeVisible();
    await expect(page.getByText('No deleted issues')).toHaveCount(0);
    await page.unroute('**/api/deleted-issues');
    await page.route('**/api/deleted-issues', route => route.fulfill({ json: { issues: [] } }));
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'No deleted issues' })).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }, { viewport: { width: 320, height: 700 } });
} finally {
  await db.query('DELETE FROM issues WHERE title LIKE $1', [`%${run}`]);
  await db.query('DELETE FROM labels WHERE name LIKE $1', [`%${run}`]);
  await db.query('DELETE FROM projects WHERE name LIKE $1', [`%${run}`]);
  await finish('Deleted issues passed: question, hidden everywhere, restore, roles, 30 days, job, archive and comments.');
}
