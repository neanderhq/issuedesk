// An Admin invites a person by email, sees what happened to it, and can always copy the link.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium, expect } from '@playwright/test';
import { DEMO_EMAIL } from '../.neander/seed.mjs';
import { act } from './testing/choose.mjs';
import { nativeLogin } from './testing/native-auth.mjs';

export async function testInvitationMail(origin, { mail, db, restart, password }) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.181' } });
  const run = randomUUID().slice(0, 8);
  const address = name => `${name}-${run}@example.invalid`;
  const api = async (path, method = 'GET', data, status = 200) => {
    const response = await context.request.fetch(origin + path, { method, headers: { origin }, ...(data === undefined ? {} : { data }) });
    assert.equal(response.status(), status, await response.text());
    return response.json();
  };
  const invite = email => api('/api/settings/invitations', 'POST', { email, role: 'Member' }, 201);
  const waiting = async email => (await api('/api/settings/members')).invitations.find(item => item.email === email);
  const lettersTo = email => mail.submissions.filter(item => item.Destination.ToAddresses[0] === email);
  const linkIn = letter => letter.Content.Simple.Body.Text.Data.match(/https?:\/\/\S+/)[0];
  const opens = async link => (await context.request.get(origin + '/api/invitations/preview' + new URL(link).search)).status();
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const row = email => page.getByRole('table', { name: 'Invitations' }).getByRole('row').filter({ hasText: email });
  const dialog = page.getByRole('dialog', { name: 'Invite a teammate' });
  const invited = async (email, button) => {
    await page.getByRole('button', { name: 'Invite teammate', exact: true }).click();
    await dialog.getByLabel('Email address').fill(email);
    await dialog.getByRole('button', { name: button, exact: true }).click();
  };
  const closeDialog = async () => { await dialog.getByRole('button', { name: 'Close', exact: true }).first().click(); await expect(dialog).toHaveCount(0); };
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  try {
    await nativeLogin(context.request, origin, { email: DEMO_EMAIL, password });
    const { workspace } = await api('/api/settings/workspace');
    const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    assert.equal((await context.request.put(origin + '/api/settings/workspace/logo', { headers: { origin }, multipart: { file: { name: 'logo.png', mimeType: 'image/png', buffer: dot } } })).status(), 200);

    // Create in the page: one email with the working link, and the state in the list.
    const first = address('first');
    await page.goto(origin + '/settings/members');
    await invited(first, 'Send invite');
    await expect(page.getByRole('status').filter({ hasText: `Invitation emailed to ${first}.` })).toBeVisible();
    assert.equal(lettersTo(first).length, 1);
    const letter = lettersTo(first)[0].Content.Simple;
    assert.ok(letter.Subject.Data.includes(`invited you to ${workspace.name}`));
    for (const body of [letter.Body.Text.Data, letter.Body.Html.Data]) for (const text of [workspace.name, first, 'as a Member']) assert.ok(body.includes(text), text);
    const { workspace: { logo } } = await api('/api/me');
    assert.ok(letter.Body.Html.Data.includes(`<img src="${origin}${logo}"`), 'The email shows the logo');
    await api('/api/settings/workspace/logo', 'DELETE', {});
    const link = linkIn(lettersTo(first)[0]);
    assert.equal(await opens(link), 200);
    await closeDialog();
    await expect(row(first)).toContainText('Waiting, email sent');

    // Copy link shows the same link again; sending again keeps it working and sends once.
    await row(first).getByRole('button', { name: /^Copy/ }).click();
    await expect(page.getByRole('status').filter({ hasText: `Link for ${first} copied.` })).toBeVisible();
    assert.equal(new URL(await clipboard()).search, new URL(link).search);
    const { id } = await waiting(first);
    await db.query("UPDATE invitations SET expires_at=NOW()+INTERVAL '1 day' WHERE id=$1", [id]);
    await Promise.all([1, 2].map(() => context.request.post(`${origin}/api/settings/invitations/${id}`, { headers: { origin }, data: { action: 'send' } })));
    assert.equal(lettersTo(first).length, 2);
    assert.equal(linkIn(lettersTo(first)[1]), link);
    assert.ok(new Date((await waiting(first)).expiresAt) > new Date(Date.now() + 6 * 86400000));

    // An expired invitation stays visible and can be sent again.
    await db.query("UPDATE invitations SET expires_at=NOW()-INTERVAL '1 day' WHERE id=$1", [id]);
    assert.notEqual(await opens(link), 200);
    await page.reload();
    await expect(row(first)).toContainText('Expired');
    await row(first).getByRole('button', { name: /^Send/ }).click();
    await expect(row(first)).toContainText('Waiting, email sent');
    assert.equal(lettersTo(first).length, 3);
    assert.equal(await opens(link), 200);

    // A refused or unanswered email is said clearly, and the link still works.
    for (const [outcome, name, said, label] of [['denied', 'refused', 'could not be sent', 'Email not sent'], ['lost', 'unsure', 'may not have arrived', 'Email may not have arrived']]) {
      const email = address(name);
      mail.sesOutcomes.push(outcome);
      await invited(email, 'Send invite');
      await expect(page.getByRole('status').filter({ hasText: said })).toBeVisible();
      assert.equal(await opens(await dialog.getByLabel('Copyable invitation link').inputValue()), 200);
      await closeDialog();
      await expect(row(email)).toContainText(label);
      await act(page, email, 'Send again');
      await expect(row(email)).toContainText('Waiting, email sent');
      assert.equal(lettersTo(email).length, 2);
    }

    // An older invitation, whose link was shown only once, gets a new link.
    const older = await invite(address('older'));
    await db.query("UPDATE invitations SET token_hash='older-'||id WHERE id=$1", [older.invitation.id]);
    const again = await api('/api/settings/invitations/' + older.invitation.id, 'POST', { action: 'link' });
    assert.equal(again.replaced, true);
    assert.equal(await opens(again.inviteUrl), 200);

    // Revoking asks first and ends the link.
    await act(page, first, 'Revoke invitation');
    const box = page.getByRole('alertdialog', { name: 'Revoke this invitation?' });
    await box.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await opens(link), 200);
    await act(page, first, 'Revoke invitation');
    await box.getByRole('button', { name: 'Revoke invitation' }).click();
    await expect(page.getByText(first, { exact: true })).toHaveCount(0);
    assert.notEqual(await opens(link), 200);
    await api('/api/settings/invitations/' + id, 'POST', { action: 'send' }, 404);
    await api('/api/settings/invitations/' + id, 'POST', { action: 'link' }, 404);

    // Only an Admin can read a link or send an email.
    const stranger = await browser.newContext();
    assert.equal((await stranger.request.post(origin + '/api/settings/invitations/' + older.invitation.id, { headers: { origin }, data: { action: 'link' } })).status(), 401);
    await stranger.close();

    // Without an email service the page says so, and the link is there to copy.
    await restart(false);
    await page.goto(origin + '/settings/members');
    const last = address('last');
    await invited(last, 'Create invite');
    await expect(dialog.getByText('Email is not set up here.')).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'copy the link and send it yourself' })).toBeVisible();
    assert.equal(await opens(await page.getByLabel('Copyable invitation link').inputValue()), 200);
    await closeDialog();
    await page.getByRole('button', { name: `More actions for ${last}`, exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Revoke invitation' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Send again' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await row(last).getByRole('button', { name: /^Copy/ }).click();
    await expect(page.getByRole('status').filter({ hasText: `Link for ${last} copied.` })).toBeVisible();
    assert.equal(await opens(await clipboard()), 200);
    assert.equal(lettersTo(last).length, 0);
    await restart(true);
    console.log('Invitation email passed: sent once, copied, sent again, expired, refused, unanswered, revoked and email off.');
  } finally {
    await db.query('DELETE FROM invitations WHERE email LIKE $1', [`%-${run}@example.invalid`]);
    await browser.close();
  }
}
