import assert from 'node:assert/strict';

// The filter above a list takes several values. Its name also says what it shows.
const statusFilter = page => page.getByRole('button', { name: /^Status: / });
const openActivity = page => page.getByRole('tab', { name: 'Activity', exact: true }).click();

export async function verifyIssuePlanning(page, check, fixture) {
  const { primary, secondary, title, customStatus, orderedStatuses, savedViews, filterIssues, filters } = fixture;
  const columns = page.getByRole('region', { name: 'Issue status columns' });
  const card = page.getByText(title, { exact: true });
  const orderedColumns = async () => (await columns.locator('section[aria-label]').evaluateAll(sections =>
    sections.map(section => section.getAttribute('aria-label').replace(/: \d+ issues$/, ''))));
  const requireColumn = (status) => columns.getByRole('region', { name: new RegExp(`^${status}:`) });

  await page.goto(`/board?projectId=${primary.id}`);
  await requireColumn(customStatus).getByText(title, { exact: true }).waitFor();
  check('custom-board-order', (await orderedColumns()).join() === [...orderedStatuses, 'Duplicate', 'Canceled'].join());
  await statusFilter(page).click();
  await page.getByRole('menuitemcheckbox', { name: customStatus, exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForURL(url => url.searchParams.get('status') === customStatus);
  await page.reload();
  await requireColumn(customStatus).getByText(title, { exact: true }).waitFor();
  check('custom-status-filter-after-reload', await card.count() === 1 &&
    (await statusFilter(page).textContent()).trim() === customStatus);

  await page.goto(`/board?projectId=${secondary.id}`);
  await requireColumn('Done').getByText(title, { exact: true }).waitFor();
  check('second-project-keeps-its-board', (await orderedColumns()).join() === [...orderedStatuses.filter(status => status !== customStatus), 'Duplicate', 'Canceled'].join());

  const words = day => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  for (const view of savedViews) {
    const layout = view.layout.toLowerCase();
    await page.goto(`/saved-views/${view.id}`);
    await page.getByText(filterIssues[0].title, { exact: true }).waitFor();
    await page.reload();
    await page.getByText(filterIssues[1].title, { exact: true }).waitFor();
    const matches = await Promise.all(filterIssues.map(issue => page.getByText(issue.title, { exact: true }).count()));
    await page.getByRole('button', { name: /^Filters/ }).click();
    const expectedDates = await page.getByLabel('Due from', { exact: true }).inputValue() === words(filters.dueFrom) &&
      await page.getByLabel('Due through', { exact: true }).inputValue() === words(filters.dueTo);
    assert.ok(filterIssues.length > 2, 'The saved view requires both matching and excluded fixtures');
    check(`saved-${layout}-date-filter-after-reload`, expectedDates && matches.every((count, index) => count === (index < 2 ? 1 : 0)));
  }
}

export async function verifyIssueClosures(page, check, { primary, secondary, issue, title, customStatus }) {
  const issuePath = `/issue/${encodeURIComponent(issue.identifier)}`;
  const detailStatus = page.getByRole('combobox', { name: 'Status', exact: true });
  const columns = page.getByRole('region', { name: 'Issue status columns' });
  const column = status => columns.getByRole('region', { name: new RegExp(`^${status}:`) });
  const issueApiPath = `/api/issues/${issue.id}`;
  const isPositionWrite = request => new URL(request.url()).pathname === issueApiPath + '/position' && request.method() === 'PATCH';
  async function changeStatus(status) {
    await page.goto(issuePath);
    await detailStatus.click();
    const saved = page.waitForResponse(response => new URL(response.url()).pathname === issueApiPath && response.request().method() === 'PATCH');
    await page.getByRole('option', { name: status, exact: true }).click();
    assert.equal((await saved).status(), 200);
    await page.reload();
    await detailStatus.getByText(status, { exact: true }).waitFor();
  }

  async function dragFrom(outcome, target, verifyTarget) {
    const card = column(outcome).locator('article').filter({ hasText: title });
    await card.hover({ position: { x: 15, y: 12 } });
    const box = await card.boundingBox();
    assert.ok(box);
    await page.mouse.down();
    try {
      await page.mouse.move(box.x + 30, box.y + 20, { steps: 3 });
      await column(outcome).locator('[data-drop-slot="ready"]').first().waitFor({ state: 'attached' });
      await target.scrollIntoViewIfNeeded();
      const destination = await target.boundingBox();
      assert.ok(destination);
      await page.mouse.move(destination.x + 35, destination.y + 70, { steps: 8 });
      await page.mouse.move(destination.x + 40, destination.y + 75);
      await verifyTarget(target);
    } finally {
      await page.mouse.up();
    }
  }

  for (const outcome of ['Duplicate', 'Canceled']) {
    const name = outcome.toLowerCase();
    await changeStatus(outcome);
    await openActivity(page);
    await page.getByText(`updated status from Done to ${outcome}`, { exact: false }).waitFor();
    check(`${name}-detail-and-activity-after-reload`, await detailStatus.getByText(outcome, { exact: true }).isVisible());
    for (const [board, project] of [['primary', primary], ['secondary', secondary]]) {
      await page.goto(`/board?projectId=${project.id}`);
      await page.reload();
      await column(outcome).getByRole('link', { name: title, exact: true }).waitFor();
      check(`${name}-${board}-board-after-reload`, await columns.getByRole('link', { name: title, exact: true }).count() === 1);

      await page.goto(`/list?projectId=${project.id}&status=${outcome}`);
      await page.reload();
      const listIssue = page.getByRole('rowgroup', { name: new RegExp(`^${outcome}:`) }).getByText(title, { exact: true });
      await listIssue.waitFor();
      check(`${name}-${board}-filtered-list-after-reload`,
        await listIssue.count() === 1 && (await statusFilter(page).textContent()).trim() === outcome);
    }
    await page.goto(`/board?projectId=${primary.id}`);
    const writes = [];
    const observeMove = request => { if (isPositionWrite(request)) writes.push(request); };
    page.on('request', observeMove);
    try {
      await dragFrom(outcome, column(customStatus), async target => {
        check(`${name}-custom-column-is-not-a-drop-target`,
          await target.locator('[data-drop-slot="ready"], [data-target="true"]').count() === 0);
      });
      await column(outcome).getByRole('link', { name: title, exact: true }).waitFor();
      const saved = await (await page.request.get(issueApiPath)).json();
      check(`${name}-custom-drop-sends-no-move`, saved.status === outcome && writes.length === 0);
    } finally {
      page.off('request', observeMove);
    }

    await page.goto(`/board?projectId=${secondary.id}`);
    const [moved] = await Promise.all([
      page.waitForResponse(response => isPositionWrite(response.request())),
      dragFrom(outcome, column('In Progress'), async target => {
        await target.locator('[data-target="true"]').waitFor({ state: 'attached' });
      }),
    ]);
    assert.equal(moved.status(), 200, 'Dragging reopens into a shared status');
    await page.goto(issuePath);
    await openActivity(page);
    await page.getByText(`updated status from ${outcome} to In Progress`, { exact: false }).waitFor();
    await page.goto(`/board?projectId=${primary.id}`);
    await column(customStatus).getByRole('link', { name: title, exact: true }).waitFor();
    await page.goto(`/board?projectId=${secondary.id}`);
    await column('In Progress').getByRole('link', { name: title, exact: true }).waitFor();
    check(`${name}-reopens-with-local-placement`, await columns.getByRole('link', { name: title, exact: true }).count() === 1);
    await changeStatus('Done');
  }
}

export async function verifyArchivedIssue(page, check, { issue, title }) {
  await page.goto(`/issue/${encodeURIComponent(issue.identifier)}`);
  await page.reload();
  const details = page.getByRole('complementary', { name: 'Details', exact: true });
  await details.getByText('Done', { exact: true }).waitFor();
  // An archived issue shows plain words: nothing of it can be changed.
  check('archived-issue-is-readable-with-status-disabled',
    await page.getByRole('main').getByText(title, { exact: true }).first().isVisible() &&
    await details.getByRole('combobox').count() === 0 &&
    await page.getByRole('main').getByRole('textbox').count() === 0);
}

export async function createLists(page, names) {
  await page.goto('/projects');
  async function submit(label, path) {
    const response = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'POST');
    await page.getByRole('button', { name: label, exact: true }).click();
    const saved = await response;
    assert.equal(saved.status(), 201, label);
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    return saved.json();
  }
  await page.getByRole('button', { name: 'New folder', exact: true }).click();
  await page.getByLabel('Folder name', { exact: true }).fill(names.folder);
  const folder = await submit('Create folder', '/api/project-folders');
  async function createProject(name) {
    await page.getByRole('button', { name: 'New project', exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByRole('combobox', { name: 'Folder', exact: true }).click();
    await page.getByRole('option', { name: names.folder, exact: true }).click();
    const project = await submit('Create project', '/api/projects');
    assert.equal(project.folderId, folder.id);
    return project;
  }
  const source = await createProject(names.source);
  const destination = await createProject(names.destination);
  return { folder, source, destination };
}

export async function verifyFolderMove(page, check, { folder, source, destination, issue, assigneeName, note }) {
  await page.reload();
  const folderSection = page.getByRole('rowgroup', { name: folder.name, exact: true });
  const projectLink = project => folderSection.locator(`a[href="/projects/${project.id}"]`).filter({ hasText: project.name });
  const [sourceLink, destinationLink] = [projectLink(source), projectLink(destination)];
  await sourceLink.waitFor();
  await destinationLink.waitFor();
  check('folder-contains-both-project-lists', await sourceLink.count() === 1 && await destinationLink.count() === 1);

  const issuePath = '/issue/' + encodeURIComponent(issue.identifier);
  const issueLink = page.locator(`a[href="${issuePath}"]`);
  await sourceLink.click();
  await issueLink.click();
  const projectPicker = page.getByRole('combobox', { name: 'Project', exact: true });
  await projectPicker.click();
  const moved = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/issues/' + issue.id && response.request().method() === 'PATCH');
  await page.getByRole('option', { name: destination.name, exact: true }).click();
  assert.equal((await moved).status(), 200, 'Move the existing issue in one update');
  await page.reload();
  await projectPicker.getByText(destination.name, { exact: true }).waitFor();
  await page.getByText(note, { exact: true }).waitFor();
  check('moved-issue-retains-key-assignee-and-comment',
    // An issue opens beside the list it was chosen from.
    new URL(page.url()).searchParams.get('issue') === issue.identifier &&
    (await page.getByRole('combobox', { name: 'Assignee', exact: true }).textContent()).includes(assigneeName));

  await page.goto(`/projects/${destination.id}`);
  await page.reload();
  await issueLink.waitFor();
  check('destination-shows-moved-issue-once', await issueLink.count() === 1);
  await page.goto(`/projects/${source.id}`);
  await page.reload();
  await page.getByText('No issues in this project', { exact: true }).waitFor();
  check('source-omits-moved-issue-after-reload', await issueLink.count() === 0);
}

export async function verifyRelatedLinks(page, check, { first, second }, addBlocker) {
  const linked = page.getByRole('region', { name: 'Linked issues', exact: true });
  const related = linked.getByRole('group', { name: 'Related to', exact: true });
  const issuePath = issue => '/issue/' + encodeURIComponent(issue.identifier);
  const linkTo = (issue, kind = related) => kind.locator(`a[href="${issuePath(issue)}"]`);
  const blocked = page.getByText('Blocked', { exact: true });
  await page.goto(issuePath(first));
  await linked.getByRole('button', { name: 'Link an issue', exact: true }).click();
  await linked.getByRole('combobox', { name: 'Kind of link', exact: true }).click();
  await page.getByRole('option', { name: 'Related to', exact: true }).click();
  await linked.getByRole('combobox', { name: 'Find an issue to link', exact: true }).fill(second.identifier);
  await page.getByRole('option').filter({ hasText: second.title }).click();
  await linkTo(second).waitFor();

  async function verifySide(issue, peer, side) {
    await page.reload();
    const link = linkTo(peer);
    await link.waitFor();
    check(`related-link-${side}-after-reload`, await link.count() === 1 && (await link.textContent()).includes(peer.title));
    check(`related-link-${side}-stays-unblocked`, await blocked.count() === 0 &&
      (await page.getByRole('combobox', { name: 'Status', exact: true }).textContent()).trim() === issue.status);
  }
  await verifySide(first, second, 'first');
  await linkTo(second).click();
  await page.waitForURL(url => url.pathname === issuePath(second));
  await verifySide(second, first, 'second');

  await addBlocker();
  await page.reload();
  await blocked.waitFor();
  const blockers = linked.getByRole('group', { name: 'Blocked by', exact: true });
  await linkTo(first, blockers).waitFor();
  await related.getByRole('button', { name: `Remove link to ${first.identifier}`, exact: true }).click();
  await related.waitFor({ state: 'detached' });
  await page.reload();
  await linkTo(first, blockers).waitFor();
  check('related-link-removal-preserves-blocker', await blocked.isVisible() && await related.count() === 0 &&
    await linkTo(first, blockers).count() === 1);
  await page.goto(issuePath(first));
  await linkTo(second, linked.getByRole('group', { name: 'Blocks', exact: true })).waitFor();
  check('related-link-removed-from-both-issues', await related.count() === 0);
}

export async function verifyCycleDetail(page, check, { cycleId, points }) {
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit', hour12: true });
  const expectedRows = points.map(({ at, remainingPoints }, index) => [
    at, `${date.format(Date.parse(at))}, ${time.format(Date.parse(at))} UTC${index === 0 ? ' (starting balance)' : ''}`,
    String(remainingPoints),
  ]);
  const section = title => page.locator('section').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const burndown = section('Burndown');
  const table = burndown.getByRole('table', { name: 'Cycle burndown history' });
  const chart = burndown.locator('svg');
  async function read(phase) {
    // The chart is read first; its numbers open below it.
    await page.getByRole('tab', { name: 'Progress', exact: true }).click();
    await chart.waitFor();
    if (!await table.isVisible()) await burndown.getByText('Show the numbers', { exact: true }).click();
    await table.waitFor();
    const rows = await table.locator('tbody tr').evaluateAll(elements => elements.map(row => [
      row.querySelector('time')?.dateTime, row.cells[0]?.textContent.trim(), row.cells[1]?.textContent.trim(),
    ]));
    check(`burndown-dated-table-${phase}`, JSON.stringify(rows) === JSON.stringify(expectedRows));
    await chart.waitFor();
    const coordinates = await chart.locator('circle').evaluateAll(elements => elements.map(circle => [
      circle.cx.baseVal.value, circle.cy.baseVal.value,
    ]));
    const [firstX, firstY] = coordinates[0] ?? [];
    const [lastX, lastY] = coordinates.at(-1) ?? [];
    const firstTime = Date.parse(points[0].at);
    const duration = Date.parse(points.at(-1).at) - firstTime;
    const plotted = coordinates.length === points.length && firstX < lastX && firstY < lastY && coordinates.every(([x, y], index) => {
      const dateRatio = duration ? (Date.parse(points[index].at) - firstTime) / duration : index / (points.length - 1);
      return Math.abs((x - firstX) / (lastX - firstX) - dateRatio) < 0.001 &&
        Math.abs((lastY - y) / (lastY - firstY) - points[index].remainingPoints / points[0].remainingPoints) < 0.001;
    });
    const labels = [...new Set([points[0], points.at(-1)].map(({ at }) => date.format(Date.parse(at))))];
    const line = chart.locator('path.stroke-primary');
    check(`burndown-chart-${phase}`, plotted && await line.isVisible() &&
      await line.evaluate(path => path.getTotalLength() > 0) &&
      JSON.stringify((await chart.locator('text').allTextContents()).slice(2)) === JSON.stringify(labels));
    const facts = await page.locator('.record-facts > div').evaluateAll(elements => elements.map(fact =>
      [...fact.children].map(field => field.textContent.trim())));
    check(`burndown-totals-${phase}`, JSON.stringify(facts.slice(0, 3)) === JSON.stringify([
      ['Progress', '3 of 3 issues done'], ['Points left', '0'], ['Blocked', 'None'],
    ]));
  }

  await page.goto(`/cycles/${cycleId}`);
  await read('active');
  await page.reload();
  await read('reloaded');
  await page.getByRole('button', { name: 'Close cycle', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close cycle', exact: true }).click();
  await page.getByText('Completed cycles are read-only', { exact: true }).waitFor();
  await read('closed');
  await page.reload();
  await page.getByText('Completed cycles are read-only', { exact: true }).waitFor();
  await read('closed-and-reloaded');
}
