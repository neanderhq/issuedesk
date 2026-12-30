// Who hears about work, in the Inbox and by email: one action is one notice, changes are bundled, and each person chooses.
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';
import { says, write } from './testing/text-editor.mjs';

export async function testNoticeMail(origin, { mail, db, restart }) {
  const { run, api, context, person, check, runJobs, finish } = await openChecks(origin);
  const { rows: [{ name: owner, email: ownerEmail }] } = await db.query(`SELECT name, email FROM "user" WHERE id=(SELECT user_id FROM memberships WHERE role='Admin' ORDER BY created_at LIMIT 1)`);
  const sam = await person('Sam Reed ' + run), samuel = await person('Sam Reed ' + run + ' Junior');
  const title = text => `${text} ${run}`;
  const newIssue = (text, fields = {}) => api('/api/issues', 'POST', { title: title(text), ...fields }, 201);
  const comment = (issue, body, mentionedUserIds = [], as = api) => as(`/api/issues/${issue.id}/comments`, 'POST', { body, mentionedUserIds }, 201);
  const change = async (issue, fields) => api('/api/issues/' + issue.id, 'PATCH', { version: (await api('/api/issues/' + issue.id)).version, ...fields });
  const inbox = async (who, issue) => (await who.api('/api/notifications')).notifications.filter(item => item.issueId === issue.id);
  const lettersTo = who => mail.submissions.filter(item => item.Destination.ToAddresses[0] === who.email);
  const textOf = letter => letter.Content.Simple.Body.Text.Data;
  const subjectOf = letter => letter.Content.Simple.Subject.Data;
  const later = () => db.query("UPDATE notifications SET created_at=created_at-INTERVAL '3 minutes' WHERE mail_state='waiting'");
  /** The next run of the schedule, once the changes are old enough. Answers the new emails to one person. */
  const nextRun = async who => { const before = lettersTo(who).length; await later(); await runJobs(); return lettersTo(who).slice(before); };
  const everyone = { assigned: true, mentioned: true, comments: true };
  await later(); await runJobs();

  try {
    await check('an assigned person gets one email with the issue, and the one who did it gets none', async () => {
      const mine = lettersTo({ email: ownerEmail }).length, before = lettersTo(sam).length;
      const issue = await newIssue('Repair the pier', { assigneeId: sam.id });
      await runJobs();
      assert.equal(lettersTo(sam).length, before, 'It waits a moment for more changes');
      const [letter, ...more] = await nextRun(sam);
      assert.equal(more.length, 0);
      assert.equal(subjectOf(letter), `${owner} assigned you · ${issue.identifier}: ${issue.title}`);
      for (const part of [`${origin}/issue/${issue.identifier}`, `${origin}/account`, sam.email]) assert.ok(textOf(letter).includes(part), part);
      assert.equal((await nextRun(sam)).length, 0, 'The next run sends nothing again');
      assert.equal(lettersTo({ email: ownerEmail }).length, mine);
      const own = await newIssue('My own work', { assigneeId: (await api('/api/me')).user?.id ?? issue.creatorId });
      await comment(own, 'Talking to myself');
      assert.equal((await nextRun({ email: ownerEmail })).length, 0);
      assert.equal((await inbox({ api }, own)).length, 0);
    });

    await check('one action is one notice that says what happened', async page => {
      const issue = await newIssue('Paint the boat', { assigneeId: sam.id, description: `Ask @${sam.name} first.` });
      assert.equal((await inbox(sam, issue)).length, 1);
      // A follower who is assigned, and a status that changes in the same step.
      await comment(issue, 'I am in.', [], samuel.api);
      await change(issue, { assigneeId: samuel.id, status: 'In Progress' });
      assert.equal((await inbox(samuel, issue)).length, 1);
      const text = (await inbox(sam, issue)).length;
      assert.equal(text, 3, 'Assigned, commented, changed');
      await page.goto(origin + '/inbox');
      const open = page.getByRole('table', { name: 'Notifications' }).getByRole('row').filter({ hasText: issue.identifier });
      await expect(open.nth(0)).toContainText(`${owner} changed the status from Backlog to In Progress and assigned ${samuel.name}`);
      await expect(open.nth(1)).toContainText(`${samuel.name} commented`);
      await expect(open.nth(1)).toContainText('I am in.');
      await expect(open.nth(2)).toContainText(`${owner} assigned you and mentioned you in the description`);
      const letters = await nextRun(sam);
      assert.equal(letters.length, 1);
      assert.match(subjectOf(letters[0]), /^2 updates on /, 'A changed status stays in the Inbox');
    }, { as: sam.context });

    await check('a name typed by hand counts, the longer name wins, and a corrected text tells nobody again', async () => {
      const issue = await newIssue('Order the ropes');
      const said = await comment(issue, `@${sam.name}: how many do we need?`);
      const [notice, ...more] = await inbox(sam, issue);
      assert.equal(more.length, 0);
      assert.equal(notice.type, 'mentioned');
      assert.equal(notice.quote, `@${sam.name}: how many do we need?`);
      assert.equal((await inbox(samuel, issue)).length, 0);
      const [letter] = await nextRun(sam);
      assert.equal(subjectOf(letter), `${owner} mentioned you in a comment · ${issue.identifier}: ${issue.title}`);
      assert.ok(textOf(letter).includes('how many do we need?'));
      await api('/api/comments/' + said.id, 'PATCH', { version: said.version, body: `@${sam.name} how many ropes do we need? @${samuel.name}` });
      assert.equal((await inbox(sam, issue)).length, 1);
      assert.equal((await inbox(samuel, issue)).length, 1);
      await change(issue, { description: `For @${sam.name}` });
      await change(issue, { description: `For @${sam.name}, soon.` });
      assert.equal((await inbox(sam, issue)).length, 2);
      await nextRun(sam);
    });

    await check('several changes on several issues arrive in one email', async () => {
      const first = await newIssue('Book the crane', { assigneeId: sam.id }), second = await newIssue('Call the <harbour> & more');
      await comment(second, `@${sam.name} please call them.`);
      await comment(second, 'They answer **after nine**.');
      const letters = await nextRun(sam);
      assert.equal(letters.length, 1);
      assert.match(subjectOf(letters[0]), /^3 updates on 2 issues in /);
      for (const part of [first.identifier, second.identifier, 'assigned you', 'mentioned you in a comment', '“They answer after nine.”']) assert.ok(textOf(letters[0]).includes(part), part);
      const html = letters[0].Content.Simple.Body.Html.Data;
      assert.ok(html.includes('Call the &lt;harbour&gt; &amp; more') && !html.includes('<harbour>'));
    });

    await check('each kind has its own switch, for one person only', async page => {
      await page.goto(origin + '/inbox');
      await page.getByRole('link', { name: 'Email settings' }).click();
      await page.waitForURL('**/account');
      const toggle = name => page.getByRole('switch', { name });
      await expect(page.getByText(sam.email)).toBeVisible();
      await expect(toggle('Someone comments on an issue you follow')).toBeChecked();
      await toggle('Someone comments on an issue you follow').click();
      await expect(toggle('Someone comments on an issue you follow')).toBeEnabled();
      await page.reload();
      await expect(toggle('Someone comments on an issue you follow')).not.toBeChecked();
      await expect(toggle('Someone mentions you')).toBeChecked();
      const issue = await newIssue('Sweep the deck', { assigneeId: sam.id });
      await comment(issue, 'Any time this week.');
      const [letter] = await nextRun(sam);
      assert.ok(subjectOf(letter).includes('assigned you'));
      assert.ok(!textOf(letter).includes('commented'));
      assert.equal((await inbox(sam, issue)).length, 2, 'The Inbox has both');
      assert.deepEqual((await samuel.api('/api/settings/emails')).emails, everyone);
      // Switched off while the email was waiting.
      await comment(issue, `@${sam.name} thank you!`);
      await sam.api('/api/settings/emails', 'PATCH', { mentioned: false });
      assert.equal((await nextRun(sam)).length, 0);
      // A change that cannot be saved goes back and says so.
      await page.route('**/api/settings/emails', route => route.request().method() === 'PATCH' ? route.fulfill({ status: 503, json: { error: 'The server is busy.' } }) : route.continue());
      await toggle('Someone assigns an issue to you').click();
      await expect(page.getByRole('alert').filter({ hasText: 'The server is busy.' })).toBeVisible();
      await expect(toggle('Someone assigns an issue to you')).toBeChecked();
      await sam.api('/api/settings/emails', 'PATCH', { role: 'Admin' }, 400);
      assert.equal((await fetch(origin + '/api/settings/emails')).status, 401);
      await sam.api('/api/settings/emails', 'PATCH', everyone);
    }, { as: sam.context });

    await check('nothing is sent about what was read, taken back or deleted', async () => {
      const read = await newIssue('Read already', { assigneeId: sam.id });
      await sam.api('/api/notifications/read-all', 'POST', {});
      const issue = await newIssue('Taken back');
      const said = await comment(issue, `@${sam.name} never mind`);
      await api('/api/comments/' + said.id, 'DELETE', { version: said.version });
      const gone = await newIssue('Thrown away', { assigneeId: sam.id });
      await api(`/api/issues/${gone.id}/deletion`, 'POST', { version: gone.version });
      assert.equal((await nextRun(sam)).length, 0);
      assert.equal((await inbox(sam, read)).length, 1);
      const former = await person('Kim Former ' + run);
      await newIssue('For a former member', { assigneeId: former.id });
      await db.query('UPDATE memberships SET active=false WHERE user_id=$1', [former.id]);
      assert.equal((await nextRun(former)).length, 0);
    });

    await check('two runs at once send once, a refusal is not repeated, a busy service is asked again', async () => {
      const send = async outcome => { const issue = await newIssue('Delivery ' + (outcome ?? 'twice'), { assigneeId: sam.id }); if (outcome) mail.sesOutcomes.push(outcome); return issue; };
      await send(); await later();
      let before = lettersTo(sam).length;
      await Promise.all([runJobs(), runJobs(), runJobs()]);
      assert.equal(lettersTo(sam).length - before, 1);
      for (const outcome of ['denied', 'lost']) {
        const issue = await send(outcome);
        assert.equal((await nextRun(sam)).length, 1);
        assert.equal((await nextRun(sam)).length, 0, outcome);
        assert.equal((await inbox(sam, issue)).length, 1);
      }
      await send('throttle');
      assert.equal((await nextRun(sam)).length, 1);
      await new Promise(resolve => setTimeout(resolve, 2500));
      before = lettersTo(sam).length;
      await runJobs(); await runJobs();
      assert.equal(lettersTo(sam).length - before, 1);
    });

    await check('the first waiting email sets up the schedule', async () => {
      assert.ok(mail.schedules.length >= 1);
      assert.equal(mail.schedules.at(-1).ScheduleExpression, 'rate(5 minutes)');
      await runJobs(200, JSON.parse(mail.schedules.at(-1).Target.Input).credential);
      await runJobs(404, '0'.repeat(64));
    });

    await check('people are mentioned and comments posted by keyboard, and the box keeps the focus', async page => {
      const issue = await newIssue('Write by keyboard');
      await page.goto(origin + '/issue/' + issue.identifier);
      const box = page.getByRole('textbox', { name: 'Write a comment' });
      await write(box, 'Hello  and thanks');
      for (let step = 0; step < ' and thanks'.length; step++) await page.keyboard.press('ArrowLeft');
      await page.keyboard.type('@sam');
      const people = page.getByRole('listbox', { name: 'People to mention' }).getByRole('option');
      await expect(people).toHaveCount(2);
      const wanted = await people.nth(1).locator('> span').last().textContent();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await says(box, `Hello @${wanted} and thanks`);
      await expect(page.getByText('Mentioning 1 teammate.')).toBeVisible();
      await page.keyboard.press('ControlOrMeta+Enter');
      await says(box, '');
      await expect(box).toBeFocused();
      await page.keyboard.type('Second @sam');
      await page.keyboard.press('Escape');
      await expect(people).toHaveCount(0);
      // The toolbar is one stop between the text and its button.
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Post comment' })).toBeFocused();
      await page.keyboard.press('Enter');
      await says(box, '');
      await expect(box).toBeFocused();
      const { comments } = await api(`/api/issues/${issue.id}/comments`);
      assert.deepEqual(comments.map(({ body, mentionedUserIds }) => [body, mentionedUserIds.length]), [[`Hello @${wanted} and thanks`, 1], ['Second @sam', 0]]);
    });

    await check('in the drawer Escape closes the list of people first', async page => {
      const issue = await newIssue('Write in the drawer');
      await page.goto(`${origin}/list?issue=${issue.identifier}`);
      const box = page.getByRole('textbox', { name: 'Write a comment' });
      await box.click();
      await page.keyboard.type('Ask @sam');
      const people = page.getByRole('listbox', { name: 'People to mention' });
      await expect(people).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(people).toHaveCount(0);
      await page.waitForTimeout(400);
      await says(box, 'Ask @sam');
      await expect(box).toBeFocused();
    });

    await check('without email the settings say so and the Inbox gets everything', async page => {
      await restart(false);
      await page.goto(origin + '/settings/emails'); // Emails sent before this page moved lead here.
      await page.waitForURL('**/account');
      await expect(page.getByText('Email is not set up here')).toBeVisible();
      for (const toggle of await page.getByRole('switch').all()) await expect(toggle).toBeDisabled();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const issue = await newIssue('While email is off', { assigneeId: sam.id });
      assert.equal((await inbox(sam, issue)).length, 1);
      await restart(true);
      assert.equal((await nextRun(sam)).length, 0, 'Old news is not sent when email starts');
      assert.equal((await sam.api('/api/settings/emails')).ready, true);
    }, { as: sam.context, viewport: { width: 320, height: 700 } });
  } finally {
    await db.query('DELETE FROM issues WHERE title LIKE $1', [`%${run}`]);
    assert.ok(await finish('Notices and emails passed: assigned, mentioned, answered, one per action, bundled, chosen, sent once, and email off.'), 'The checks of notices and emails passed');
  }
}
