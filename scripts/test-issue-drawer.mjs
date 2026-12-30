// An issue on one surface: everything is changed where it is read, by mouse, keyboard and touch, and nothing moves meanwhile.
import assert from 'node:assert/strict';
import { AxeBuilder } from '@axe-core/playwright';
import { expect } from '@playwright/test';
import { openChecks } from './testing/browser-checks.mjs';

const { origin, db, run, api, context, person, check, finish } = await openChecks();
const newIssue = (title, fields = {}) => api('/api/issues', 'POST', { title: `${title} ${run}`, ...fields }, 201);
const issue = id => api('/api/issues/' + id);
const files = async id => (await api(`/api/issues/${id}/attachments`)).attachments;
const drawer = page => page.locator('.record-drawer');
const details = page => page.getByRole('complementary', { name: 'Details' });
/** A page and a row of saves may take their time on a busy machine, but have to arrive. */
const arrival = { timeout: 20_000 };
const show = async (page, target) => { await page.goto(`${origin}/list?issue=${target.identifier}`); await expect(drawer(page).getByRole('tab', { name: 'Activity' })).toBeVisible(arrival); };
const text = page => page.getByRole('textbox', { name: 'Description', exact: true });
const name = word => `${word} ${run}`;

const { labels } = await api('/api/labels');
const [bug, launch] = ['Bug', 'Launch'].map(word => labels.find(label => label.name === word));
const { projects } = await api('/api/projects');
const project = projects.find(item => item.name === 'Product Launch');
const second = await api('/api/projects', 'POST', { name: 'Also part of ' + run }, 201);
const { milestones } = await api('/api/milestones');
const milestone = milestones.find(item => item.projectId === project.id);
const cycle = (await api('/api/cycles')).cycles.find(item => item.status !== 'Completed');
const me = (await api('/api/members')).members.find(member => member.name === 'Maya Chen');
const other = await newIssue('Another one to link');
const parent = await newIssue('The larger piece');
const made = [other, parent];

/** Every control of the details, and what it leaves in the record. */
const choices = [
  ['Status', 'In Progress', saved => saved.status, 'In Progress'],
  ['Priority', 'High', saved => saved.priority, 'High'],
  ['Assignee', 'Maya Chen', saved => saved.assigneeId, me.id],
  ['Project', project.name, saved => saved.projectId, project.id],
  ['Milestone', milestone.name, saved => saved.milestoneId, milestone.id],
  ['Cycle', new RegExp('^' + cycle.name), saved => saved.cycleId, cycle.id],
  ['Parent issue', new RegExp(parent.title), saved => saved.parentIssueId, parent.id],
  ['Secondary project', second.name, saved => saved.secondaryProjectId, second.id],
];

/** `hand` presses a control and types, each in its own way. */
async function changeEverything(page, hand) {
  const target = await newIssue('Change by ' + hand.name);
  made.push(target);
  await show(page, target);
  const saved = (read, value) => expect.poll(async () => read(await issue(target.id))).toEqual(value);
  const title = page.getByRole('textbox', { name: 'Issue title', exact: true });
  await hand.press(title);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(name('Renamed by ' + hand.name));
  await page.keyboard.press('Enter');
  await saved(row => row.title, name('Renamed by ' + hand.name));
  await hand.press(page.getByRole('button', { name: 'Add a description…' }));
  await expect(text(page)).toHaveClass(/\bwriting\b/);
  await page.waitForTimeout(250);
  await page.keyboard.type('Written in place');
  await hand.leave(page);
  await saved(row => row.description, 'Written in place');
  const panel = details(page);
  await hand.press(panel.getByRole('button', { name: 'More fields' }));
  for (const [label, option, read, value] of choices) {
    await hand.press(panel.getByRole('combobox', { name: label, exact: true }));
    await hand.pick(page, page.getByRole('option', { name: option }));
    await saved(read, value);
    await expect(page.getByRole('listbox')).toHaveCount(0);
  }
  await hand.press(panel.getByRole('button', { name: 'Add labels' }));
  for (const label of [bug, launch]) {
    await page.keyboard.type(label.name.slice(0, 3));
    if (hand.keys) await page.keyboard.press('Enter');
    else await hand.press(page.getByRole('option', { name: label.name, exact: true }));
  }
  await saved(row => row.labels.map(label => label.name).sort(), ['Bug', 'Launch']);
  await hand.press(page.getByRole('button', { name: 'Remove label Bug' }));
  await saved(row => row.labels.map(label => label.name), ['Launch']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await hand.press(panel.getByRole('button', { name: 'Estimate' }));
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  await saved(row => row.estimate, 8);
  await hand.press(panel.getByRole('button', { name: 'Due date' }));
  const date = page.getByRole('dialog', { name: 'Due date' });
  await hand.press(date.getByRole('textbox', { name: 'Due date' }));
  await page.keyboard.type('Jan 20, 2027');
  await hand.press(date.getByRole('button', { name: 'Save date' }));
  await saved(row => row.dueDate, '2027-01-20');
  // It is a part of something now, so it offers no parts of its own.
  await expect(page.getByRole('button', { name: 'Add sub-issue' })).toHaveCount(0);
  const { version } = await issue(target.id);
  await api('/api/issues/' + target.id, 'PATCH', { parentIssueId: null, version });
  await hand.press(page.getByRole('button', { name: 'Add sub-issue' }));
  await page.keyboard.type(name('Part one'));
  await page.keyboard.press('Enter');
  await page.keyboard.type(name('Part two'));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('New sub-issue title')).toHaveCount(0);
  const parts = async () => (await api(`/api/issues/${target.id}/sub-issues`)).issues;
  await expect.poll(async () => (await parts()).map(part => part.title).sort()).toEqual([name('Part one'), name('Part two')]);
  made.push(...await parts());
  const first = (await parts())[0];
  await hand.press(page.getByRole('combobox', { name: `Status for ${first.identifier}` }));
  await hand.pick(page, page.getByRole('option', { name: 'Done', exact: true }));
  await expect.poll(async () => (await issue(first.id)).status).toBe('Done');
  await expect(page.getByRole('region', { name: 'Sub-issues' })).toContainText('1 of 2 done');
  await hand.press(page.getByRole('combobox', { name: `Assignee for ${first.identifier}` }));
  await hand.pick(page, page.getByRole('option', { name: 'Maya Chen' }));
  await expect.poll(async () => (await issue(first.id)).assigneeId).toBe(me.id);
  await expect(page.getByRole('listbox')).toHaveCount(0);
  // Each part has its own menu. What leaves the list goes at once, and the focus stays in the section.
  const menu = async (part, choice) => {
    await hand.press(page.getByRole('button', { name: `More actions for ${part.identifier}` }));
    const item = page.getByRole('menuitem', { name: choice });
    if (hand.keys) { await expect(item).toBeVisible(); await reach(page, item); await page.keyboard.press('Enter'); } else await hand.pick(page, item);
  };
  const [done, second] = [first, (await parts())[1]];
  await menu(second, 'Remove from this issue');
  await expect.poll(async () => (await parts()).length).toBe(1);
  assert.equal((await issue(second.id)).parentIssueId, null);
  await expect(page.getByRole('button', { name: 'Add sub-issue' })).toBeFocused();
  await menu(done, 'Archive');
  await hand.press(page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }));
  await expect(page.getByRole('button', { name: `More actions for ${done.identifier}` })).toBeFocused();
  await menu(done, 'Archive');
  await hand.press(page.getByRole('alertdialog').getByRole('button', { name: 'Archive issue' }));
  await expect.poll(async () => (await parts()).length).toBe(0);
  assert.ok((await issue(done.id)).archivedAt);
  await expect(page.getByRole('button', { name: 'Add sub-issue' })).toBeFocused();
  await hand.press(page.getByRole('button', { name: 'Link an issue' }));
  await hand.press(page.getByRole('combobox', { name: 'Kind of link' }));
  await hand.pick(page, page.getByRole('option', { name: 'Related to' }));
  await expect(page.getByRole('combobox', { name: 'Find an issue to link' })).toBeFocused();
  await page.keyboard.type(other.identifier);
  if (hand.keys) await page.keyboard.press('Enter');
  else await hand.press(page.getByRole('option', { name: new RegExp(other.title) }));
  const links = async () => (await api(`/api/issues/${target.id}/related-links`)).links.map(link => link.identifier);
  await expect.poll(links).toEqual([other.identifier]);
  await expect(page.getByRole('group', { name: 'Related to' })).toContainText(other.title);
  await hand.press(page.getByRole('button', { name: `Remove link to ${other.identifier}` }));
  await expect.poll(links).toEqual([]);
  await expect(page.getByRole('button', { name: 'Link an issue' })).toBeFocused();
}
const reach = async (page, control) => { await control.focus(); await expect(control).toBeFocused(); };
const mouse = { name: 'mouse', press: control => control.click({ delay: 30 }), pick: (page, option) => option.click(), leave: page => details(page).getByRole('heading', { name: 'Details' }).click() };
const finger = { name: 'touch', press: control => control.tap(), pick: (page, option) => option.tap(), leave: page => details(page).getByRole('heading', { name: 'Details' }).tap() };
const keyboard = {
  name: 'keyboard', keys: true,
  press: async control => { const page = control.page(); await reach(page, control); if (!await control.evaluate(element => element.matches('input, textarea'))) await page.keyboard.press('Enter'); },
  pick: async (page, option) => {
    await expect(option).toBeVisible();
    await page.keyboard.press('Home');
    // The list moves the focus a moment after the key.
    await expect(page.getByRole('option').first()).toBeFocused();
    const all = await page.getByRole('option').count();
    for (let step = 1; step < all && !await option.evaluate(element => element === document.activeElement); step += 1) {
      const from = await page.evaluate(() => document.activeElement.textContent);
      await page.keyboard.press('ArrowDown');
      await page.waitForFunction(text => document.activeElement.textContent !== text, from);
    }
    await expect(option).toBeFocused();
    await page.keyboard.press('Enter');
  },
  leave: page => page.keyboard.press('ControlOrMeta+Enter'),
};

try {
  await check('everything is changed by mouse', page => changeEverything(page, mouse));
  await check('everything is changed by keyboard', page => changeEverything(page, keyboard));
  const touch = await context.browser().newContext({ storageState: await context.storageState(), viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, timezoneId: 'UTC' });
  await check('everything is changed by touch', page => changeEverything(page, finger), { as: touch });
  await touch.close();

  for (const [width, height] of [[1440, 900], [1280, 560]]) await check(`the details stay in one box as tall as the window at ${height}`, async page => {
    const target = await newIssue('One box ' + height, { description: Array.from({ length: 60 }, (_, line) => 'Line ' + line).join('\n\n') });
    made.push(target);
    for (const way of ['drawer', 'page']) {
      if (way === 'drawer') await show(page, target); else await page.goto(origin + '/issue/' + target.identifier);
      await page.getByRole('button', { name: 'More fields' }).click();
      const box = page.locator('.issue-details');
      const measure = () => box.evaluate(element => { const { top, bottom, height } = element.getBoundingClientRect(); return { top: Math.round(top), rest: Math.round((element.closest('.record-drawer')?.getBoundingClientRect().bottom ?? innerHeight) - bottom), height: Math.round(height), inside: element.scrollHeight > element.clientHeight, flat: element.scrollWidth <= element.clientWidth }; });
      // On a busy computer a repeated click may have scrolled the page.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      const before = await measure();
      assert.ok(before.rest >= 12 && before.rest <= 28 && before.flat, `${way}: ${JSON.stringify(before)}`);
      if (height < 600) assert.equal(before.inside, true, 'Long details scroll inside the box');
      if (!before.inside) {
        const text = page.locator('.issue-main'), start = (await text.boundingBox()).y;
        await box.hover();
        await page.mouse.wheel(0, 200);
        await expect.poll(async () => (await text.boundingBox()).y, 'The wheel over short details scrolls the text').toBeLessThan(start - 100);
      }
      await page.locator('.issue-tabs').scrollIntoViewIfNeeded();
      const after = await measure();
      assert.ok(after.top >= 0 && after.rest >= 12 && after.height === before.height, `${way}: ${JSON.stringify(after)}`);
      await expect(box.getByRole('heading', { name: 'Details' })).toBeInViewport();
      await box.locator('.detail-value').last().scrollIntoViewIfNeeded();
      await expect(box.locator('.detail-value').last()).toBeInViewport({ ratio: 1 });
    }
  }, { viewport: { width, height } });

  for (const [width, height] of [[1440, 900], [390, 844], [320, 700]]) await check(`nothing moves between reading, pointing and changing at ${width}`, async page => {
    const target = await newIssue('Hold still ' + width, { description: 'One line of text', labelIds: [bug.id], projectId: project.id, estimate: 3, dueDate: '2027-01-20' });
    made.push(target);
    await show(page, target);
    await page.getByRole('button', { name: 'More fields' }).click();
    // Where the parts of the page and the words of every value start.
    const places = () => drawer(page).evaluate(panel => {
      // On a wide window the details stay in their own box, which scrolls by itself.
      const box = panel.querySelector('.issue-details'), alone = getComputedStyle(box).position === 'sticky';
      const scrolled = part => part.closest('.issue-title') || (alone && part === box) ? 0 : alone && box.contains(part) ? box.scrollTop : panel.querySelector('.drawer-body').scrollTop;
      const words = element => { const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); while (walker.nextNode()) { const range = document.createRange(); range.selectNodeContents(walker.currentNode); const box = range.getBoundingClientRect(); if (box.width > 1) return Math.round(box.left); } const field = element.matches('input') ? element : element.querySelector('input'); return field && Math.round(field.getBoundingClientRect().left + parseFloat(getComputedStyle(field).paddingLeft)); };
      const rows = [...panel.querySelectorAll('.detail-row')].map(row => { const box = row.getBoundingClientRect(); return [row.querySelector('.detail-label').textContent, Math.round(box.top + scrolled(row)), Math.round(box.height), words(row.querySelector('.detail-value'))]; });
      const parts = [...panel.querySelectorAll('.issue-title, .flat-section, .issue-tabs, .issue-details')].map(part => { const box = part.getBoundingClientRect(); return [part.className, Math.round(box.left), Math.round(box.top + scrolled(part))]; });
      return JSON.stringify([...parts, ...rows]);
    });
    const before = await places();
    const starts = new Set(JSON.parse(before).filter(row => row.length === 4 && !['Status', 'Priority', 'Labels', 'Assignee'].includes(row[0])).map(row => row[3]));
    assert.equal(starts.size, 1, `Values start at one edge: ${before}`);
    const panel = details(page);
    for (const control of [page.getByRole('textbox', { name: 'Issue title', exact: true }), page.getByText('One line of text'), ...await panel.locator('.detail-value').all()]) { await control.scrollIntoViewIfNeeded(); await control.hover(); assert.equal(await places(), before, 'Pointing moves nothing'); }
    await page.getByRole('textbox', { name: 'Issue title', exact: true }).click();
    assert.equal(await places(), before, 'The title is written where it stood');
    await page.keyboard.press('Escape');
    await page.getByText('One line of text').click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await expect(page.getByRole('toolbar')).toBeVisible();
    const line = async field => Math.round(await field.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element.querySelector('p')); return range.getBoundingClientRect().left; }));
    // The toolbar is the head of the box, so only what stands below moves, all of it by the same way.
    await page.waitForTimeout(300);
    const [was, open] = [before, await places()].map(all => JSON.parse(all)), wide = width > 900;
    const ways = open.map((part, index) => { const at = part.length === 3 ? 2 : 1; return [part[0], part[at] - was[index][at]]; });
    const below = name => /flat-section|issue-tabs/.test(name) || (!wide && name !== 'issue-title');
    assert.deepEqual(ways.filter(([name, way]) => !below(name) && way), [], 'The title and the details stay where they stood');
    assert.equal(new Set(ways.filter(([name]) => below(name)).map(([, way]) => way)).size, 1, 'Everything below moves together: ' + JSON.stringify(ways));
    const alone = all => all.map(part => part.filter((value, index) => index !== (part.length === 3 ? 2 : 1)));
    assert.deepEqual(alone(open), alone(was), 'Nothing moves sideways or changes its size');
    const at = await line(text(page));
    await page.keyboard.press('Escape');
    assert.equal(await line(page.locator('.issue-description .formatted')), at);
    await expect(page.getByRole('button', { name: 'Edit description' })).toBeFocused();
    await expect.poll(places, 'Everything is back where it stood').toBe(before);
    for (const label of ['Labels: Bug', 'Estimate']) {
      await panel.getByRole('button', { name: label }).click();
      assert.equal(await places(), before, `${label} is changed where it stood`);
      await page.keyboard.press('Escape');
      if (label !== 'Estimate') await page.keyboard.press('Escape');
    }
    for (const label of ['Status', 'Assignee', 'Project']) {
      await panel.getByRole('combobox', { name: label, exact: true }).click({ delay: 30 });
      await expect(page.getByRole('listbox')).toBeVisible();
      assert.equal(await places(), before, `${label} opens over the page`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
    }
    await expect(drawer(page)).toBeVisible();
  }, { viewport: { width, height } });

  await check('the description is a surface when empty, flat with a text and a box while writing', async page => {
    const target = await newIssue('Three looks');
    made.push(target);
    await show(page, target);
    const part = page.getByRole('region', { name: 'Description', exact: true });
    const look = field => field.evaluate(element => { const style = getComputedStyle(element); return { bare: /, 0\)$|^transparent$/.test(style.backgroundColor), line: style.borderTopWidth !== '0px' && !/, 0\)$/.test(style.borderTopColor) }; });
    const add = part.getByRole('button', { name: 'Add a description…' });
    await page.mouse.move(2, 2);
    await expect.poll(() => look(add)).toEqual({ bare: false, line: false });
    const gap = (await drawer(page).getByRole('heading', { name: 'Sub-issues', exact: true }).boundingBox()).y - (await add.boundingBox()).y - (await add.boundingBox()).height;
    assert.ok(gap >= 20 && gap <= 40, 'The next part follows closely: ' + gap);
    await add.click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await expect.poll(() => look(part.locator('.text-editor'))).toEqual({ bare: false, line: true });
    await page.waitForTimeout(300);
    const [frame, bar, words] = await Promise.all([part.locator('.text-editor'), part.getByRole('toolbar'), part.locator('.writing-area')].map(piece => piece.boundingBox()));
    assert.ok(Math.abs(bar.y - frame.y) <= 1 && Math.abs(bar.width - frame.width) <= 2 && words.y >= bar.y + bar.height - 1, 'The toolbar is the head of the box: ' + JSON.stringify([frame, bar, words]));
    await page.keyboard.type('Straight on');
    // The box closes under the pointer, and the press still arrives.
    const next = page.getByRole('button', { name: 'Link an issue' }), at = await next.boundingBox();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.up();
    await expect(page.getByLabel('Find an issue to link')).toBeFocused();
    await expect.poll(async () => (await issue(target.id)).description, arrival).toBe('Straight on');
    await page.mouse.move(2, 2);
    await expect.poll(() => look(part.locator('.inline-text'))).toEqual({ bare: true, line: false });
    // The words move down by the height of the toolbar, and the cursor still lands where they were pressed.
    await page.keyboard.press('Escape');
    // Measured once the words are where they stay.
    await part.locator('.inline-text').evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(one => one.finished.catch(() => {}))));
    const start = await part.locator('.formatted').evaluate(element => { const range = document.createRange(); range.selectNodeContents(element.querySelector('p')); const { left, top, height } = range.getBoundingClientRect(); return { left, middle: top + height / 2 }; });
    await page.mouse.click(start.left + 1, start.middle);
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await page.keyboard.type('Go ');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await issue(target.id)).description, arrival).toBe('Go Straight on');
    // The words slide into place when the box closes. A press on the way counts where the words are at that moment.
    await part.locator('.inline-text').evaluate(element => { element.animate({ paddingTop: ['52px', '52px'] }, 60_000); });
    const moving = await part.locator('.formatted').evaluate(element => { const range = document.createRange(); range.selectNodeContents(element.querySelector('p')); const { left, top, height } = range.getBoundingClientRect(); return { left, middle: top + height / 2 }; });
    assert.ok(moving.middle - start.middle > 30, 'The words are not on their way: ' + JSON.stringify([start, moving]));
    await page.mouse.click(moving.left + 1, moving.middle);
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await page.keyboard.type('Now ');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await issue(target.id)).description, arrival).toBe('Now Go Straight on');
    // And above them it means the first line.
    await part.locator('.inline-text').evaluate(element => { element.animate({ paddingTop: ['52px', '52px'] }, 60_000); });
    await page.mouse.click(start.left + 1, start.middle);
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await page.keyboard.type('Oh ');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await issue(target.id)).description, arrival).toBe('Oh Now Go Straight on');
    // The same while the last text is still being saved: writing starts when that is done, at the place that was pressed.
    const path = '**/api/issues/' + target.id, slow = async route => { if (route.request().method() === 'PATCH') await new Promise(done => setTimeout(done, 1500)); await route.continue(); };
    await page.route(path, slow);
    await part.getByRole('button', { name: 'Edit description' }).click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await page.keyboard.type(' again');
    await page.keyboard.press('Escape');
    await expect(part.locator('.formatted')).toHaveText('Oh Now Go Straight on again');
    await page.mouse.click(start.left + 1, start.middle);
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await page.unroute(path, slow);
    await page.keyboard.type('So ');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await issue(target.id)).description, arrival).toBe('So Oh Now Go Straight on again');
  });

  await check('an empty issue shows what can be added, and no more', async page => {
    const target = await newIssue('Empty');
    made.push(target);
    await show(page, target);
    await expect(drawer(page).getByRole('heading', { level: 2 })).toHaveText([target.identifier + ': ' + target.title, 'Sub-issues', 'Linked issues', 'Details']);
    await expect(drawer(page).getByText(/^No .* yet/)).toHaveCount(0);
    await expect(details(page).getByText(/pull request/i)).toHaveCount((await api(`/api/issues/${target.id}/pull-request`)).connection ? 2 : 0);
    // The button for the next row stands below the row, never beside it.
    for (const [button, field] of [['Add sub-issue', page.getByLabel('New sub-issue title')], ['Link an issue', page.getByLabel('Find an issue to link')]]) {
      await page.getByRole('button', { name: button }).click();
      await expect(field).toBeFocused();
      assert.ok((await field.boundingBox()).y + (await field.boundingBox()).height <= (await page.getByRole('button', { name: button }).boundingBox()).y);
      await page.keyboard.press('Escape');
      if (button === 'Link an issue') await page.keyboard.press('Escape');
      await expect(field).toHaveCount(0);
      await expect(page.getByRole('button', { name: button })).toBeFocused();
    }
    await page.keyboard.press('Escape');
    await expect(drawer(page)).toHaveCount(0);
  });

  await check('a label that arrives while another is chosen is not removed', async page => {
    const target = await newIssue('Labels at the same moment');
    made.push(target);
    await show(page, target);
    await page.route('**/api/changes*', route => route.abort());
    await api('/api/issues/' + target.id, 'PATCH', { version: target.version, labelIds: [bug.id] });
    // The own save hears about the other label. The press comes before the page has drawn it.
    await page.evaluate(() => {
      const send = window.fetch;
      window.fetch = async (...given) => {
        const answer = await send(...given);
        if (answer.status !== 409) return answer;
        window.fetch = send;
        await new Promise(resolve => { const wait = setInterval(() => { if (document.querySelector('.label-editor [role=option]')?.textContent === 'Launch') { clearInterval(wait); resolve(); } }, 20); });
        const read = answer.json.bind(answer);
        answer.json = async () => {
          const body = await read();
          void (async () => { for (let turn = 0; turn < 30; turn += 1) await null; document.querySelector('.label-editor [role=option]').click(); })();
          return body;
        };
        return answer;
      };
    });
    await details(page).getByRole('combobox', { name: 'Status', exact: true }).click();
    await page.getByRole('option', { name: 'In Review' }).click();
    await details(page).getByRole('button', { name: 'Add labels' }).click();
    await page.keyboard.type('launch');
    await expect.poll(async () => { const saved = await issue(target.id); return [saved.status, ...saved.labels.map(label => label.name).sort()]; }, arrival).toEqual(['In Review', 'Bug', 'Launch']);
  });

  await check('a rare value that is emptied stays in sight', async page => {
    const target = await newIssue('Emptied', { projectId: project.id });
    made.push(target);
    await api('/api/issues/' + target.id, 'PATCH', { version: target.version, secondaryProjectId: second.id });
    await show(page, target);
    await keyboard.press(details(page).getByRole('combobox', { name: 'Secondary project', exact: true }));
    await keyboard.pick(page, page.getByRole('option', { name: 'None', exact: true }));
    await expect.poll(async () => (await issue(target.id)).secondaryProjectId).toBeNull();
    await expect(details(page).getByRole('combobox', { name: 'Secondary project', exact: true })).toBeFocused();
  });

  await check('a sub-issue that is refused stays and can be sent again', async page => {
    const target = await newIssue('Refused part');
    made.push(target);
    await show(page, target);
    let refuse = true;
    await page.route('**/sub-issues', route => refuse && route.request().method() === 'POST' ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Not available right now"}' }) : route.continue());
    await page.getByRole('button', { name: 'Add sub-issue' }).click();
    await page.keyboard.type(name('Try me twice'));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'Not added. Not available right now' })).toBeVisible();
    refuse = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('link', { name: new RegExp(name('Try me twice')) })).toBeVisible();
    made.push(...(await api(`/api/issues/${target.id}/sub-issues`)).issues);
  });

  await check('files are attached from everywhere, at once', async page => {
    const target = await newIssue('With files');
    made.push(target);
    await show(page, target);
    await expect(page.getByRole('region', { name: 'Attachments' })).toHaveCount(0);
    const note = title => ({ name: title, mimeType: 'text/plain', buffer: Buffer.from('A fictional note') });
    const count = value => expect.poll(async () => (await files(target.id)).length).toBe(value);
    const give = (field, kind, title) => field.evaluate((element, [type, file]) => {
      const data = new DataTransfer();
      data.items.add(new File(['A fictional note'], file, { type: 'text/plain' }));
      element.dispatchEvent(type === 'paste' ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, [kind, title]);
    const [chosen] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Attach files' }).click()]);
    await chosen.setFiles([note('header.txt')]);
    await count(1);
    await expect(page.getByRole('region', { name: 'Attachments' })).toContainText('header.txt');
    await give(page.getByRole('heading', { name: 'Details' }), 'drop', 'dropped.txt');
    await count(2);
    await give(page.getByRole('heading', { name: 'Details' }), 'paste', 'pasted.txt');
    await count(3);
    await page.getByRole('button', { name: 'Add a description…' }).click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await give(text(page), 'paste', 'into the text.txt');
    await count(4);
    const [again] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('toolbar').getByRole('button', { name: 'Attach file' }).click()]);
    await again.setFiles([note('toolbar.txt')]);
    await count(5);
    // One that is refused says why, and nothing else is lost.
    const [large] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Attach files' }).click()]);
    await large.setFiles([{ name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 'a') }]);
    await expect(page.getByRole('alert').filter({ hasText: 'This file is larger than 5 MB.' })).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss large.txt' }).click();
    await page.route('**/attachments', route => route.request().method() === 'POST' ? route.abort() : route.continue());
    const [lost] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Attach files' }).click()]);
    await lost.setFiles([note('later.txt')]);
    await expect(page.getByRole('alert').filter({ hasText: 'Not uploaded.' })).toBeVisible();
    await page.unroute('**/attachments');
    await page.getByRole('button', { name: 'Try again' }).click();
    await count(6);
    await expect(page.getByText(/most files/)).toHaveCount(0);
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download header.txt' }).click()]);
    assert.equal(file.suggestedFilename(), 'header.txt');
    for (const at of [1, 2, 3, 4]) await give(page.getByRole('heading', { name: 'Details' }), 'drop', `more ${at}.txt`), await count(6 + at);
    await expect(page.getByText('This issue has the most files it can have (10).')).toBeVisible();
    await page.getByRole('button', { name: 'More for header.txt' }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await count(9);
  });

  await check('two people change different values of one issue', async page => {
    const guest = await person('Theo Ruiz');
    const target = await newIssue('Together', { description: 'Start' });
    made.push(target);
    const theirs = await guest.context.newPage();
    await Promise.all([show(page, target), show(theirs, target)]);
    // Neither hears about the other before saving.
    for (const each of [page, theirs]) await each.route('**/api/changes*', route => route.abort());
    const pick = async (each, label, option) => { await details(each).getByRole('combobox', { name: label, exact: true }).click({ delay: 30 }); await each.getByRole('option', { name: option }).click(); };
    await pick(page, 'Status', 'In Review');
    await pick(theirs, 'Priority', 'Urgent');
    await page.getByRole('button', { name: 'Edit description' }).click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await text(page).fill('Mine');
    await details(theirs).getByRole('button', { name: 'Add labels' }).click();
    await theirs.keyboard.type('bug');
    await theirs.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Enter');
    await details(page).getByRole('button', { name: 'Add labels' }).click();
    await page.keyboard.type('launch');
    await page.keyboard.press('Enter');
    // Five saves in two queues, each on top of the other's.
    await expect.poll(async () => { const saved = await issue(target.id); return [saved.status, saved.priority, saved.description, saved.labels.map(label => label.name).sort().join()]; }, arrival).toEqual(['In Review', 'Urgent', 'Mine', 'Bug,Launch']);
    for (const each of [page, theirs]) await expect(each.getByRole('dialog', { name: 'Someone else changed this' })).toHaveCount(0);
    // The same value: the other's shows, and the own text is not lost.
    const { version } = await issue(target.id);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Edit description' }).click();
    await expect(text(page)).toHaveClass(/\bwriting\b/);
    await text(page).fill('Mine again');
    await guest.api('/api/issues/' + target.id, 'PATCH', { description: 'Theirs', version });
    await drawer(page).getByRole('button', { name: 'Close', exact: true }).click();
    const clash = page.getByRole('dialog', { name: 'Someone else changed this' });
    await expect(clash).toContainText('Mine again');
    await expect(clash).toContainText('Theirs');
    await theirs.close();
  });

  await check('an archived issue is plain words', async page => {
    const target = await newIssue('Put away', { description: 'Still readable', labelIds: [bug.id], estimate: 1 });
    await api(`/api/issues/${target.id}/comments`, 'POST', { body: 'Said before', mentionedUserIds: [] }, 201);
    await api('/api/issues/' + target.id, 'DELETE', { version: target.version });
    await show(page, target);
    await expect(details(page).locator('button, a, input, [role=combobox]')).toHaveCount(0);
    await expect(details(page)).toContainText('1 point');
    await expect(drawer(page).getByText('Said before')).toBeVisible();
    await expect(drawer(page).locator('textarea, [role=textbox]')).toHaveCount(0);
    for (const button of ['Edit description', 'Add sub-issue', 'Link an issue', 'Attach files', 'Edit comment']) await expect(page.getByRole('button', { name: button })).toHaveCount(0);
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Restore issue' }).click();
    await expect(details(page).getByRole('combobox', { name: 'Status' })).toBeVisible();
    made.push(await issue(target.id));
  });

  await check('comments and activity stand below the linked issues', async page => {
    const target = await newIssue('Talk');
    made.push(target);
    await api(`/api/issues/${target.id}/comments`, 'POST', { body: 'First words', mentionedUserIds: [] }, 201);
    await api('/api/issues/' + target.id, 'PATCH', { priority: 'Low', version: target.version });
    await show(page, target);
    const tab = word => page.getByRole('tab', { name: word });
    await expect(tab('Comments')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('Comments')).toContainText('1');
    const [links, tabs, panel] = await Promise.all([page.getByRole('region', { name: 'Linked issues' }), page.getByRole('tablist'), details(page)].map(part => part.boundingBox()));
    assert.ok(tabs.y >= links.y + links.height && tabs.x + tabs.width < panel.x, 'In the wide column');
    await tab('Activity').click();
    const lines = page.getByRole('tabpanel', { name: 'Activity' }).getByRole('listitem');
    await expect(lines.first()).toContainText('changed the priority from No priority to Low');
    await expect(lines.last()).toContainText('created this issue');
    assert.equal(await lines.first().locator('span').last().evaluate(element => getComputedStyle(element).fontWeight), '400');
  });

  for (const theme of ['light', 'dark']) for (const [width, height] of [[1440, 900], [390, 844], [320, 700]]) await check(`it fits and can be read at ${width}, ${theme}`, async page => {
    const target = await newIssue(`A name that is long enough to need a second line on a small screen, and a third one there as well, ${width} ${theme}`, { description: 'Text', labelIds: [bug.id, launch.id], projectId: project.id, milestoneId: milestone.id, dueDate: '2027-01-20', estimate: 5 });
    made.push(target);
    await api(`/api/issues/${target.id}/comments`, 'POST', { body: 'Words', mentionedUserIds: [] }, 201);
    await api(`/api/issues/${target.id}/relations`, 'POST', { blockerIssueId: other.id, blockedIssueId: target.id }, 201);
    made.push(await api(`/api/issues/${target.id}/sub-issues`, 'POST', { title: name('A part') }, 201));
    await page.addInitScript(value => localStorage.setItem('team-tracker-theme', value), theme);
    for (const path of [`/list?issue=${target.identifier}`, `/issue/${target.identifier}`, '/list?issue=new']) {
      await page.goto(origin + path);
      const scope = path.startsWith('/issue/') ? '.issue-page' : '.record-drawer';
      await expect(page.locator(scope).getByRole('combobox', { name: 'Status', exact: true })).toBeVisible(arrival);
      if (!path.endsWith('new')) await expect(page.getByRole('tab', { name: 'Activity' })).toBeVisible();
      await page.waitForTimeout(350);
      const found = await page.locator(scope).evaluate((root, phone) => {
        // The soft surface of a row or a button reaches into the edge of the page, its words and pictures do not.
        const surface = '.flat-list, .flat-row, .inline-text, .row-person, .row-remove, .row-more';
        const edge = root.getBoundingClientRect().right;
        const seen = [...root.querySelectorAll('*')].filter(element => element.checkVisibility({ opacityProperty: true }) && element.getBoundingClientRect().width > 1);
        const clear = color => color === 'transparent' || /,\s*0\)$|\/\s*0\)$/.test(color);
        const box = root.getBoundingClientRect(), panel = root.matches('.record-drawer') && !phone;
        return {
          // What has a tint is seen without a line around it.
          lined: seen.filter(element => { const style = getComputedStyle(element); return parseFloat(style.borderRadius) >= element.offsetHeight / 2 && element.offsetHeight < 34 && element.textContent.trim() && !clear(style.backgroundColor) && parseFloat(style.borderTopWidth) > 0 && !clear(style.borderTopColor); }).map(element => element.outerHTML.slice(0, 90)),
          margins: panel ? [box.top, innerWidth - box.right, innerHeight - box.bottom].filter(space => Math.abs(space - 12) > 1) : [box.left, box.right - innerWidth].filter(space => Math.abs(space) > 1 && phone && root.matches('.record-drawer')),
          outside: seen.filter(element => element.getBoundingClientRect().right > edge + (element.matches(surface) ? 9 : 1)).map(element => element.outerHTML.slice(0, 90)),
          cut: seen.filter(element => element.matches('.detail-value, .detail-value *, .row-main span, .issue-id *') && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).display !== 'inline').map(element => element.outerHTML.slice(0, 90)),
          small: phone ? seen.filter(element => element.matches('button, a, input, [role=combobox]') && element.getBoundingClientRect().height < 43.5 && !element.closest('.formatted')).map(element => element.outerHTML.slice(0, 90)) : [],
        };
      }, width < 768);
      assert.deepEqual(found, { lined: [], margins: [], outside: [], cut: [], small: [] }, `${path}: ${JSON.stringify(found)}`);
      const { violations } = await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa']).analyze();
      assert.deepEqual(violations.map(({ id, nodes }) => [id, nodes[0].html.slice(0, 200)]), [], path);
      if (path.endsWith('new')) await expect(page.locator('.drawer-foot').getByRole('button')).toHaveCount(1);
    }
  }, { viewport: { width, height } });
} finally {
  await db.query('DELETE FROM projects WHERE id=$1', [second.id]);
  for (const { id } of made) { const saved = await issue(id).catch(() => null); if (saved && !saved.archivedAt) await api('/api/issues/' + id, 'DELETE', { version: saved.version }).catch(() => {}); }
  await finish('Issue drawer passed: mouse, keyboard and touch, nothing moves, files, sub-issues, links, two people, archived, tabs, sizes and themes.');
}
