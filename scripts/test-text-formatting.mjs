// Long texts: one editor that shows the formatting, checklists that can be ticked while reading, and pictures in the text.
import assert from 'node:assert/strict';
import { AxeBuilder } from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';
import { says, write } from './testing/text-editor.mjs';

const { origin, db, run, api, context, person, check, finish } = await openChecks();
const newIssue = (title, fields = {}) => api('/api/issues', 'POST', { title: `${title} ${run}`, ...fields }, 201);
const issue = id => api('/api/issues/' + id);
const description = async id => (await issue(id)).description;
const comments = async id => (await api(`/api/issues/${id}/comments`)).comments;
const files = async id => (await api(`/api/issues/${id}/attachments`)).attachments;
/** A page and an upload may take their time on a busy machine, but both have to arrive. */
const arrived = { timeout: 20_000 };
const open = (page, target) => page.goto(origin + '/issue/' + target.identifier);
const text = page => page.getByRole('textbox', { name: 'Description', exact: true });
const commentBox = page => page.getByRole('textbox', { name: 'Write a comment' });
const tool = (page, name) => page.getByRole('toolbar').getByRole('button', { name, exact: true });
async function edit(page) {
  await page.getByRole('button', { name: 'Edit description' }).click();
  await expect(text(page)).toHaveClass(/\bwriting\b/);
  await expect(text(page)).toBeFocused();
  // For its first tenth of a second the editor holds on to its own caret. No hand is that fast.
  await page.waitForTimeout(250);
}
/** Leaving the text saves it: here by its shortcut. */
const left = async page => { await page.keyboard.press('ControlOrMeta+Enter'); await expect(page.getByRole('button', { name: 'Edit description' })).toBeFocused(); };
const saved = async page => { await text(page).focus(); await Promise.all([page.waitForResponse(response => response.request().method() === 'PATCH' && response.ok()), left(page)]); };
const fits = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The page does not scroll sideways');
const toStart = page => page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home');
const toEnd = page => page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
const phone = { viewport: { width: 375, height: 812 } };

/** A real picture, made by the browser. */
const picture = async (page, name = 'Pier map.png') => ({ name, mimeType: 'image/png', buffer: Buffer.from((await page.evaluate(() => {
  const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 500 });
  const paint = canvas.getContext('2d');
  paint.fillStyle = '#0e7490'; paint.fillRect(0, 0, 900, 500);
  return canvas.toDataURL('image/png').split(',')[1];
})), 'base64') });
/** Pastes or drops the way the browser does. */
const give = (field, how, { data = {}, items = [] }) => field.evaluate((element, { how, data, items }) => {
  const transfer = new DataTransfer();
  for (const [type, value] of Object.entries(data)) transfer.setData(type, value);
  for (const { name, mimeType, base64 } of items) transfer.items.add(new File([Uint8Array.from(atob(base64), sign => sign.charCodeAt(0))], name, { type: mimeType }));
  const place = element.getBoundingClientRect();
  element.dispatchEvent(how === 'paste' ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
    : new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true, clientX: place.left + 30, clientY: place.bottom - 10 }));
}, { how, data, items: items.map(({ name, mimeType, buffer }) => ({ name, mimeType, base64: buffer.toString('base64') })) });

const everything = `## Launch plan

Everything for the **harbour launch**, with *dates*, ~~old ideas~~ and \`status\` codes. See [our site](https://example.test/guide).

- [x] Agree on the date
- [ ] Order the banners
  - [ ] Ask two print shops

1. Set up the stage
2. Test the sound
   - Speakers

> Keep the pier free until noon.

| Area | Who | Ready |
| --- | :-: | --: |
| Stage | Maya | 80 % |

\`\`\`js
const guests = 120;
\`\`\`

---

Last line.`;
// Written by hand over the years: other signs, uneven gaps, and things the editor does not know.
const old = `Heading underlined
==================

* star list
*   wide gap

+ plus list


__bold__ and _italic_ in the old way, 2 * 3 * 4, snake_case_name, C:\\temp

<details><summary>Raw</summary>hidden</details>

Text with a note[^1] and ![outside](https://pictures.example.test/a.png)

    code by four spaces

[^1]: The note.

[ref]: https://example.test/ref`;

try {
  await check('typing Markdown shows the formatting and keeps Markdown', async page => {
    const target = await newIssue('Typed formats');
    await open(page, target);
    await page.getByRole('button', { name: 'Add a description…' }).click();
    await expect(text(page)).toBeFocused();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    for (const line of ['## Plan', 'A **bold** and *slanted* and ~~old~~ and `code` word', '- one', 'two', '', '1. first', 'second', '', '[] open', 'next', '', '> said', '', '', '---']) { await page.keyboard.type(line); await page.keyboard.press('Enter'); }
    await page.keyboard.type('```');
    await page.keyboard.press('Enter');
    await page.keyboard.type('**plain** <b>');
    for (const [selector, words] of [['h4,h2', 'Plan'], ['strong', 'bold'], ['em', 'slanted'], ['s,del', 'old'], ['p code', 'code'], ['blockquote', 'said'], ['pre', '**plain** <b>']]) await expect(text(page).locator(selector).first()).toHaveText(words);
    await expect(text(page).locator('ol > li')).toHaveCount(2);
    await expect(text(page).getByRole('checkbox')).toHaveCount(2);
    await saved(page);
    assert.equal(await description(target.id), '## Plan\n\nA **bold** and *slanted* and ~~old~~ and `code` word\n\n- one\n- two\n\n1. first\n2. second\n\n- [ ] open\n- [ ] next\n\n> said\n\n---\n\n```\n**plain** <b>\n```');
  });

  await check('the toolbar does the same without any signs', async page => {
    const target = await newIssue('Toolbar formats', { description: 'word' });
    await open(page, target);
    await edit(page);
    for (const [name, tag, markdown] of [['Bold', 'strong', '**word**'], ['Italic', 'em', '*word*'], ['Strikethrough', 's,del', '~~word~~'], ['Code', 'code', '`word`']]) {
      await page.keyboard.press('ControlOrMeta+a');
      const button = tool(page, name);
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await button.click();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(text(page).locator(tag)).toHaveText('word');
      await saved(page);
      assert.equal(await description(target.id), markdown);
      await edit(page);
      await page.keyboard.press('ControlOrMeta+a');
      await tool(page, name).click();
    }
    for (const [name, markdown] of [['Bullet list', '- word'], ['Numbered list', '1. word'], ['Checklist', '- [ ] word']]) {
      await tool(page, name).click();
      await expect(tool(page, name)).toHaveAttribute('aria-pressed', 'true');
      await saved(page);
      assert.equal(await description(target.id), markdown);
      await edit(page);
    }
    await tool(page, 'Checklist').click();
    await tool(page, 'Text style').click();
    await page.getByRole('menuitem', { name: /^Heading 2/ }).click();
    await expect(text(page)).toBeFocused();
    await saved(page);
    assert.equal(await description(target.id), '## word');
  });

  await check('links, tables, undo and redo', async page => {
    const target = await newIssue('Links and tables', { description: 'harbour' });
    await open(page, target);
    await edit(page);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+k');
    const link = page.getByRole('dialog', { name: 'Link' });
    await link.getByLabel('Address').fill('javascript:alert(1)');
    await link.getByRole('button', { name: 'Add link' }).click();
    await expect(link.getByRole('alert')).toContainText('Enter a web address');
    await link.getByLabel('Address').fill('example.test/pier');
    await page.keyboard.press('Enter');
    await expect(text(page).getByRole('link', { name: 'harbour' })).toHaveAttribute('href', 'https://example.test/pier');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(text(page).getByRole('link')).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(text(page).getByRole('link')).toHaveCount(1);
    await toEnd(page);
    await page.keyboard.press('Enter');
    await tool(page, 'Table').click();
    await page.getByRole('menuitem', { name: 'Insert table' }).click();
    for (const words of ['Area', 'Who', 'Ready', 'Stage', 'a|b']) { await page.keyboard.type(words); await page.keyboard.press('Tab'); }
    await tool(page, 'Table').click();
    await page.getByRole('menuitem', { name: 'Delete row' }).click();
    await tool(page, 'Table').click();
    await page.getByRole('menuitem', { name: 'Delete column' }).click();
    await saved(page);
    const kept = await description(target.id);
    assert.match(kept, /^\[harbour\]\(https:\/\/example\.test\/pier\)\n\n\|/);
    await expect(page.getByRole('table').getByRole('columnheader')).toHaveCount(2);
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);
  });

  await check('old texts stay as they were typed', async page => {
    for (const [name, value] of Object.entries({ everything, old })) {
      const target = await newIssue('Old ' + name, { description: value });
      await open(page, target);
      await edit(page);
      await left(page);
      assert.equal(await description(target.id), value, 'Closed unchanged');
      assert.equal((await issue(target.id)).version, target.version, 'Nothing was saved');
      await edit(page);
      await toStart(page);
      await page.keyboard.type('New ');
      await saved(page);
      const now = await description(target.id);
      assert.equal(now.slice(now.indexOf('\n\n')), value.slice(value.indexOf('\n\n')), 'Only the changed part is written again');
    }
  });

  await check('pasting keeps the formatting and leaves the rest behind', async page => {
    const target = await newIssue('Pasted');
    await open(page, target);
    await page.getByRole('button', { name: 'Add a description…' }).click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await give(text(page), 'paste', { data: { 'text/html': `<h2 style="color:red;font-family:Papyrus">From a page</h2><p style="background:yellow"><font color="lime"><b>Bold</b></font> <a href="javascript:alert(1)">bad</a> <a href="https://example.test/x" onclick="alert(1)">good</a><script>window.ran=1</script><img src="https://pictures.example.test/x.png" alt="Outside" onerror="window.ran=1"></p><ul><li>one<li>two</ul><svg onload="window.ran=1"></svg>`, 'text/plain': 'From a page' } });
    await expect(text(page).locator('li')).toHaveCount(2);
    assert.equal(await text(page).locator('[style*=color],[style*=font],font,svg,script,img:not(.ProseMirror-separator),[onclick]').count(), 0);
    await toEnd(page);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await give(text(page), 'paste', { data: { 'text/plain': '### Notes\n\n1. **strong** point\n2. other' } });
    await expect(text(page).locator('ol strong')).toHaveText('strong');
    await saved(page);
    const kept = await description(target.id);
    assert.match(kept, /^## From a page\n\n\*\*Bold\*\* bad \[good\]\(https:\/\/example\.test\/x\)/);
    assert.match(kept, /- one\n- two\n\n### Notes\n\n1\. \*\*strong\*\* point\n2\. other$/);
    assert.ok(!/<|javascript|alert|Papyrus/.test(kept), kept);
    assert.equal(await page.evaluate(() => window.ran), undefined);
  });

  await check('ticking while reading, by two people at once', async page => {
    const sam = await person('Sam Ticks');
    const target = await newIssue('Tick me', { description: 'Before *it*\n\n* [ ] one\n* [ ] two\n* [ ] three\n\n__After__' });
    const other = await sam.context.newPage();
    await other.route('**/api/changes*', route => route.abort());
    await Promise.all([open(page, target), open(other, target)]);
    await expect(other.getByRole('checkbox', { name: 'three' })).toBeVisible();
    await page.getByRole('checkbox', { name: 'one' }).click();
    await expect(page.getByRole('checkbox', { name: 'one' })).toBeChecked();
    await expect.poll(() => description(target.id)).toContain('[x] one');
    // The other page still shows the text from before.
    await expect(other.getByRole('checkbox', { name: 'one' })).not.toBeChecked();
    await other.getByRole('checkbox', { name: 'three' }).focus();
    await other.keyboard.press('Space');
    await expect.poll(() => description(target.id)).toBe('Before *it*\n\n* [x] one\n* [ ] two\n* [x] three\n\n__After__');
    await expect(other.getByRole('checkbox', { name: 'one' })).toBeChecked();
    await expect(other.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.writing')).toHaveCount(0);
    // A comment belongs to its author.
    await api(`/api/issues/${target.id}/comments`, 'POST', { body: '- [ ] mine', mentionedUserIds: [] }, 201);
    await other.reload();
    await expect(other.getByRole('checkbox', { name: 'mine' })).toBeDisabled();
    await page.reload();
    await page.getByRole('checkbox', { name: 'mine' }).click();
    await expect.poll(async () => (await comments(target.id))[0].body).toBe('- [x] mine');
    await other.close();
  });

  await check('reading does not load the editor, and writing works without it', async page => {
    const target = await newIssue('Reading only', { description: everything });
    const scripts = [];
    page.on('response', response => { if (/\.js(\?|$)/.test(response.url())) scripts.push(response.text().catch(() => '')); });
    const loaded = async () => (await Promise.all(scripts)).some(source => source.includes('ProseMirror-separator'));
    await open(page, target);
    await expect(page.getByRole('table')).toBeVisible();
    await page.waitForLoadState('networkidle');
    assert.equal(await loaded(), false);
    await edit(page);
    assert.equal(await loaded(), true);
    const without = await context.newPage();
    let blocked = 0;
    await without.goto(origin + '/issue/' + target.identifier);
    await without.waitForLoadState('networkidle');
    await without.route('**/*.js*', route => { blocked += 1; return route.abort(); });
    await commentBox(without).click();
    await expect(without.getByText('Formatting could not be loaded. You can write without it.')).toBeVisible();
    assert.ok(blocked > 0);
    await commentBox(without).fill('Still **here**');
    await without.getByRole('button', { name: 'Post comment' }).click();
    await expect(without.locator('.formatted:not(.writing) strong').filter({ hasText: 'here' })).toBeVisible();
    await without.close();
  });

  await check('pictures: paste, drop and choose, with progress, large view and access', async page => {
    const target = await newIssue('With pictures', { description: 'Start' });
    await open(page, target);
    await edit(page);
    await page.route('**/attachments', async route => { if (route.request().method() === 'POST') await new Promise(resolve => setTimeout(resolve, 700)); await route.continue(); });
    await toEnd(page);
    await give(text(page), 'paste', { items: [await picture(page)] });
    await expect(text(page).getByRole('img', { name: 'Pier map' })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Uploading Pier map' })).toBeVisible();
    await expect(page.locator('[aria-live]').filter({ hasText: 'Pier map is uploaded.' })).toHaveCount(1, arrived);
    await expect(page.getByRole('progressbar')).toHaveCount(0, arrived);
    await give(text(page), 'drop', { items: [await picture(page, 'Dropped.png')] });
    await page.getByLabel('Choose pictures').setInputFiles([await picture(page, 'Chosen.png')]);
    await expect(text(page).getByRole('img')).toHaveCount(3);
    await page.getByRole('button', { name: 'Describe Chosen' }).click();
    await page.getByLabel('What the picture shows').fill('The pier from above');
    await page.keyboard.press('Enter');
    await expect(page.locator('[role=progressbar]')).toHaveCount(0, arrived);
    // Somebody who goes on while a picture is on its way: the text is saved when it has arrived.
    await text(page).focus();
    await toEnd(page);
    await page.keyboard.press('Enter');
    await page.keyboard.type('Last');
    await give(text(page), 'paste', { items: [await picture(page, 'Late.png')] });
    await expect(page.getByRole('progressbar')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+Enter');
    await expect(text(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit description' })).toBeVisible(arrived);
    await expect.poll(() => description(target.id), arrived).toContain('![Late]');
    const kept = await description(target.id);
    assert.equal((kept.match(/!\[[^\]]+\]\(\/api\/attachments\/[\w-]+\)/g) ?? []).length, 4, kept);
    assert.match(kept, /^Start/);
    assert.match(kept, /!\[The pier from above\]/);
    assert.equal((await files(target.id)).length, 4);
    await page.reload();
    const shown = page.locator('.formatted img').first();
    await expect.poll(() => shown.evaluate(image => image.naturalWidth)).toBe(900);
    assert.ok(await shown.evaluate(image => image.getBoundingClientRect().width <= image.closest('.formatted').getBoundingClientRect().width));
    await page.getByRole('button', { name: 'Open Pier map', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Pier map' }).getByRole('img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open Pier map', exact: true })).toBeFocused();
    const address = kept.match(/\/api\/attachments\/[\w-]+/)[0];
    assert.equal((await fetch(origin + address, { redirect: 'manual' })).status, 401, 'Not without signing in');
    // A file that a text shows: the question says so, and the text says what is missing.
    await page.getByRole('button', { name: 'More for Pier map.png' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('is shown in the description');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete file' }).click();
    await expect(page.getByText('This picture is not available.')).toBeVisible();
    assert.equal(await description(target.id), kept);
  });

  await check('a failed picture says why, and nothing typed is lost', async page => {
    const target = await newIssue('Failing pictures');
    await open(page, target);
    await write(commentBox(page), 'Look at this');
    await page.route('**/attachments', route => route.request().method() === 'POST' ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Files are not available right now"}' }) : route.continue());
    await give(commentBox(page), 'paste', { items: [await picture(page)] });
    await expect(page.getByText('Not uploaded. Files are not available right now.', { exact: true })).toBeVisible();
    await expect(page.locator('[aria-live]').filter({ hasText: 'Pier map is not uploaded.' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Post comment' })).toBeDisabled();
    await expect(commentBox(page)).toContainText('Look at this');
    await page.unroute('**/attachments');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('button', { name: 'Post comment' })).toBeEnabled();
    await page.getByRole('button', { name: 'Post comment' }).click();
    await expect.poll(async () => (await comments(target.id)).length).toBe(1);
    assert.match((await comments(target.id))[0].body, /^Look at this\n\n!\[Pier map\]\(\/api\/attachments\/[\w-]+\)$/);
    await give(commentBox(page), 'paste', { items: [{ name: 'drawing.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>') }] });
    await expect(page.locator('.writing-problem')).toHaveText('“drawing.svg” is not a PNG, JPG, GIF or WEBP picture.');
    assert.equal((await files(target.id)).length, 1);
    // Taken out of the text again: the picture does not stay behind as a file.
    await page.getByRole('button', { name: 'Add a description…' }).click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await give(text(page), 'paste', { items: [await picture(page, 'Not wanted.png')] });
    await expect.poll(async () => (await files(target.id)).length).toBe(2);
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await text(page).focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add a description…' })).toBeFocused();
    await expect.poll(async () => (await files(target.id)).length).toBe(1);
  });

  await check('a new issue keeps its pictures until it exists', async page => {
    const title = `Born with a picture ${run}`;
    await page.goto(origin + '/list?issue=new');
    const form = page.getByRole('dialog', { name: 'New issue' });
    await form.getByLabel('Title', { exact: true }).fill(title);
    await write(text(page), 'See below');
    await toEnd(page);
    await give(text(page), 'paste', { items: [await picture(page)] });
    await expect(text(page).getByRole('img', { name: 'Pier map' })).toBeVisible();
    await form.getByRole('button', { name: 'Create issue' }).click();
    await expect(form).toHaveCount(0);
    const { issues } = await api('/api/issues?q=' + encodeURIComponent(title));
    assert.equal(issues.length, 1);
    assert.match(await description(issues[0].id), /^See below\n\n!\[Pier map\]/);
    assert.equal((await files(issues[0].id)).length, 1);
    // The issue is made, the picture is not: the issue opens and offers it again.
    await page.goto(origin + '/list?issue=new');
    await form.getByLabel('Title', { exact: true }).fill(title + ' again');
    await write(text(page), 'Second');
    await give(text(page), 'paste', { items: [await picture(page)] });
    await page.route('**/attachments', route => route.request().method() === 'POST' ? route.abort() : route.continue());
    await form.getByRole('button', { name: 'Create issue' }).click();
    await expect(page.getByText(/^Not uploaded\./)).toBeVisible(arrived);
    await page.unroute('**/attachments');
    await page.getByRole('button', { name: 'Try again' }).click();
    const second = (await api('/api/issues?q=' + encodeURIComponent(title + ' again'))).issues;
    assert.equal(second.length, 1);
    await expect.poll(async () => (await files(second[0].id)).length).toBe(1);
  });

  await check('a comment is edited right after the page opened', async page => {
    const target = await newIssue('Edit a comment');
    await api(`/api/issues/${target.id}/comments`, 'POST', { body: '* old *style*  ', mentionedUserIds: [] }, 201);
    const [before] = await comments(target.id);
    const field = page.getByRole('textbox', { name: 'Edit comment' });
    for (const typed of ['', ' and more']) {
      await open(page, target);
      await page.getByRole('button', { name: 'Edit comment' }).click();
      await expect(field).toBeFocused();
      if (typed) await page.keyboard.type(typed);
      await page.getByRole('button', { name: 'Save comment' }).click();
      await expect(field).toHaveCount(0);
      const [now] = await comments(target.id);
      if (typed) assert.equal(now.body, '- old *style and more*');
      else assert.deepEqual([now.body, now.version], [before.body, before.version]);
    }
  });

  await check('a table looks the same on a page, in the drawer and while writing', async page => {
    const target = await newIssue('Same table', { description: everything });
    const looks = scope => page.locator(scope + ' table').locator('th, td').evaluateAll(cells => cells.map(cell => { const { height, padding, color, backgroundColor, fontSize, fontWeight, textAlign, borderTopWidth } = getComputedStyle(cell); return { height, padding, color, backgroundColor, fontSize, fontWeight, textAlign, borderTopWidth }; }));
    const seen = [];
    for (const path of [`/issue/${target.identifier}`, `/list?issue=${target.identifier}`]) {
      await page.goto(origin + path);
      await expect(page.locator('.text-table')).toBeVisible();
      seen.push(await looks('.text-table'));
      await edit(page);
      seen.push(await looks('.writing'));
    }
    assert.equal(seen[0].length, 6);
    for (const look of seen.slice(1)) assert.deepEqual(look, seen[0]);
  });

  await check('pictures from other websites are links', async page => {
    const target = await newIssue('Outside picture', { description: '![A map](https://pictures.example.test/map.png)' });
    const asked = [];
    page.on('request', request => { if (!request.url().startsWith(origin)) asked.push(request.url()); });
    await open(page, target);
    await expect(page.getByRole('link', { name: 'A map' })).toHaveAttribute('href', 'https://pictures.example.test/map.png');
    await edit(page);
    await page.waitForTimeout(300);
    assert.equal(asked.filter(url => url.includes('pictures.example.test')).length, 0);
  });

  await check('templates and project updates have the same editor', async page => {
    await page.goto(origin + '/settings/templates');
    await page.getByRole('button', { name: 'New template' }).click();
    await page.getByLabel('Template name').fill('Formatted ' + run);
    const prompts = page.getByRole('textbox', { name: 'Description prompts' });
    await prompts.click();
    await expect(prompts).toHaveClass(/\bwriting\b/);
    await page.keyboard.type('## Steps');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[] check');
    await give(prompts, 'paste', { items: [await picture(page)] });
    await expect(page.getByText('Pictures can be added to issues and comments.').first()).toBeVisible();
    await page.getByRole('button', { name: 'Save template' }).or(page.getByRole('button', { name: 'Create template' })).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const template = (await api('/api/issue-templates')).templates.find(item => item.name === 'Formatted ' + run);
    assert.equal(template.description, '## Steps\n\n- [ ] check');
    await db.query('DELETE FROM issue_templates WHERE id=$1', [template.id]);
    const project = await api('/api/projects', 'POST', { name: 'Formatted ' + run, description: '' }, 201);
    try {
      await page.goto(origin + '/projects/' + project.id + '?tab=updates');
      await page.getByRole('button', { name: 'Post update' }).click();
      const update = page.getByRole('textbox', { name: 'Write an update' });
      await update.click();
      await expect(update).toHaveClass(/\bwriting\b/);
      await page.keyboard.type('**On time**');
      await page.getByRole('dialog').getByRole('button', { name: 'Post update' }).click();
      await expect(page.locator('.formatted:not(.writing) strong').filter({ hasText: 'On time' }).first()).toBeVisible();
      assert.equal((await api(`/api/projects/${project.id}/updates`)).updates[0].body, '**On time**');
    } finally { await db.query('DELETE FROM projects WHERE id=$1', [project.id]); }
  });

  await check('search and the Inbox show clean words', async page => {
    const ana = await person('Ana Words');
    const target = await newIssue('Clean words', { description: `**crane-${run}** and [the plan](https://hidden.example.test/${run})\n\n- [ ] call \`dock-${run}\`\n\n![Pier map](/api/attachments/00000000-0000-4000-8000-000000000000)` });
    await api(`/api/issues/${target.id}/comments`, 'POST', { body: `Hello @${ana.name}, **look** at ~~this~~ [page](https://hidden.example.test)`, mentionedUserIds: [ana.id] }, 201);
    const found = await api('/api/search?q=' + encodeURIComponent('dock-' + run));
    const shown = JSON.stringify(found);
    assert.ok(shown.includes(target.id));
    assert.ok(!/\*\*|\]\(|api\/attachments|hidden\.example|`/.test(shown), shown);
    const nothing = JSON.stringify(await api('/api/search?q=' + encodeURIComponent('00000000-0000-4000')));
    assert.ok(!nothing.includes(target.id), 'The address of a picture is not a word');
    const inbox = await ana.context.newPage();
    await inbox.goto(origin + '/inbox');
    await expect(inbox.getByText(`Hello @${ana.name}, look at this page`).first()).toBeVisible();
    await inbox.close();
  });

  await check('the comment toolbar waits for somebody to write, and works by keyboard', async page => {
    const target = await newIssue('Comment toolbar');
    // Narrow enough that some of the buttons stand under More.
    await page.setViewportSize({ width: 1100, height: 900 });
    await open(page, target);
    await expect(commentBox(page)).toBeVisible();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
    await commentBox(page).click();
    await expect(page.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
    await page.keyboard.type('word');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Tab');
    await expect(tool(page, 'Text style')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(tool(page, 'Bold')).toBeFocused();
    await expect(page.getByRole('tooltip').filter({ hasText: 'Bold' })).toContainText(/Bold(⌘B|Ctrl\+B)/);
    await page.keyboard.press('Enter');
    await expect(tool(page, 'Bold')).toHaveAttribute('aria-pressed', 'true');
    // Back in the text, to go on writing.
    await expect(commentBox(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('End');
    await expect(tool(page, 'More formatting')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: /^Quote/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(tool(page, 'More formatting')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(commentBox(page)).toBeFocused();
    await write(commentBox(page), '');
    await page.getByRole('heading', { name: 'Details' }).click();
    await expect(page.getByRole('toolbar')).toHaveCount(0);
  });

  // Reading and writing, on both sizes and in both themes.
  for (const theme of ['light', 'dark']) for (const width of [1440, 375, 320]) await check(`it fits and can be read at ${width}, ${theme}`, async page => {
    const target = await newIssue(`Looks ${width} ${theme}`, { description: everything });
    await page.addInitScript(value => localStorage.setItem('team-tracker-theme', value), theme);
    await page.goto(`${origin}/list?issue=${target.identifier}`);
    await expect(page.getByRole('table').last()).toBeVisible(arrived);
    await fits(page);
    const wrong = async () => (await new AxeBuilder({ page }).include('.formatted').withTags(['wcag2a', 'wcag2aa']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0].html.slice(0, 160)]);
    assert.deepEqual(await wrong(), []);
    await edit(page);
    await fits(page);
    const bar = page.getByRole('toolbar');
    const buttons = await bar.getByRole('button').evaluateAll(all => all.map(button => { const { left, right, width, height } = button.getBoundingClientRect(); const frame = button.parentElement.getBoundingClientRect(); return { name: button.ariaLabel, width, height, inside: left >= frame.left && right <= frame.right, whole: button.scrollWidth <= button.clientWidth }; }));
    for (const button of buttons) assert.ok(button.inside && button.whole && button.height === (width < 768 ? 44 : 36) && button.width >= button.height, JSON.stringify(button));
    if (width < 768) {
      assert.equal(await text(page).evaluate(element => getComputedStyle(element).fontSize), '16px');
      await tool(page, 'More formatting').click();
      for (const item of await page.getByRole('menuitem').all()) { await item.scrollIntoViewIfNeeded(); await expect(item).toBeInViewport({ ratio: 1 }); }
      await page.getByRole('menuitem', { name: 'Code block' }).click();
      await expect(text(page)).toBeFocused();
    }
    // A wide table scrolls with the caret while writing, so it needs no stop of its own.
    assert.deepEqual((await new AxeBuilder({ page }).include('.text-editor').exclude('.writing .tableWrapper').withTags(['wcag2a', 'wcag2aa']).analyze()).violations.map(({ id, nodes }) => [id, nodes[0].html.slice(0, 160)]), []);
  }, { viewport: { width, height: 812 } });

  await check('a phone ticks, writes and adds a picture', async page => {
    const target = await newIssue('On a phone', { description: '- [ ] one\n- [ ] two' });
    await open(page, target);
    const box = await page.getByRole('checkbox', { name: 'one' }).boundingBox();
    await page.mouse.click(box.x - 6, box.y - 6);
    await expect.poll(() => description(target.id)).toBe('- [x] one\n- [ ] two');
    await commentBox(page).click();
    await expect(commentBox(page)).toHaveClass(/\bwriting\b/);
    await page.keyboard.type('From **here**');
    await page.getByLabel('Choose pictures').setInputFiles([await picture(page)]);
    await expect(page.getByRole('button', { name: 'Post comment' })).toBeEnabled();
    await fits(page);
    await page.getByRole('button', { name: 'Post comment' }).click();
    await expect(page.getByRole('button', { name: 'Open Pier map', exact: true })).toBeVisible();
    await fits(page);
  }, phone);

  await check('nothing in the details is cut off', async page => {
    const target = await newIssue('Whole words');
    for (const width of [1440, 1280, 1024, 375]) for (const path of [`/issue/${target.identifier}`, `/list?issue=${target.identifier}`]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(origin + path);
      const details = page.getByRole('complementary', { name: 'Details' });
      await expect(details.getByRole('combobox').first()).toBeVisible(arrived);
      const cut = await details.locator('[data-slot=select-value], .detail-value, input').evaluateAll(all => all.filter(element => {
        if (element.tagName !== 'INPUT') return element.scrollWidth > element.clientWidth + 1;
        if (!element.placeholder || element.value) return false;
        const style = getComputedStyle(element);
        const paint = document.createElement('canvas').getContext('2d');
        paint.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return paint.measureText(element.placeholder).width > element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      }).map(element => element.placeholder || element.textContent));
      assert.deepEqual(cut, [], `${path} at ${width}`);
    }
  });
} finally {
  await finish('Text formatting passed: writing, toolbar, old texts, pasting, checklists, pictures, clean words, themes and phone.');
}
