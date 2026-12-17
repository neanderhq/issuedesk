import assert from 'node:assert/strict';

export async function verifyIssuePlanning(page, check, fixture) {
  const { primary, secondary, title, customStatus, orderedStatuses, savedViews, filterIssues, filters } = fixture;
  const columns = page.getByRole('region', { name: 'Issue status columns' });
  const card = page.getByText(title, { exact: true });
  const orderedColumns = async () => (await columns.locator('section[aria-label]').evaluateAll(sections =>
    sections.map(section => section.getAttribute('aria-label').replace(/: \d+ issues$/, ''))));
  const requireColumn = (status) => columns.getByRole('region', { name: new RegExp(`^${status}:`) });

  await page.goto(`/board?projectId=${primary.id}`);
  await requireColumn(customStatus).getByText(title, { exact: true }).waitFor();
  check('custom-board-order', (await orderedColumns()).join() === orderedStatuses.join());
  await page.getByLabel('Status', { exact: true }).click();
  await page.getByRole('option', { name: customStatus, exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('status') === customStatus);
  await page.reload();
  await requireColumn(customStatus).getByText(title, { exact: true }).waitFor();
  check('custom-status-filter-after-reload', await card.count() === 1 &&
    (await page.getByLabel('Status', { exact: true }).textContent()).trim() === customStatus);

  await page.goto(`/board?projectId=${secondary.id}`);
  await requireColumn('Done').getByText(title, { exact: true }).waitFor();
  check('second-project-keeps-its-board', (await orderedColumns()).join() === orderedStatuses.filter(status => status !== customStatus).join());

  for (const view of savedViews) {
    const layout = view.layout.toLowerCase();
    await page.goto(`/saved-views/${view.id}`);
    await page.getByText(filterIssues[0].title, { exact: true }).waitFor();
    await page.reload();
    await page.getByText(filterIssues[1].title, { exact: true }).waitFor();
    const matches = await Promise.all(filterIssues.map(issue => page.getByText(issue.title, { exact: true }).count()));
    const expectedDates = await page.getByLabel('Due from', { exact: true }).inputValue() === filters.dueFrom &&
      await page.getByLabel('Due through', { exact: true }).inputValue() === filters.dueTo;
    assert.ok(filterIssues.length > 2, 'The saved view requires both matching and excluded fixtures');
    check(`saved-${layout}-date-filter-after-reload`, expectedDates && matches.every((count, index) => count === (index < 2 ? 1 : 0)));
  }
}

export async function verifyReleaseNotes(page, check, fixture) {
  const { primary, milestone, previousRelease, earlierNotes, revisedNotes, issue, retestedIssue } = fixture;
  const latest = page.locator(`#milestone-${milestone.id}`);
  const earlier = page.locator(`#milestone-${previousRelease.id}`);
  const nextNotes = revisedNotes + '\nBrowser retest complete.';
  const issueLabel = (row) => `${row.identifier} · ${row.title}`;

  await page.goto(`/projects/${primary.id}`);
  await latest.locator('summary').click();
  await latest.getByLabel('Notes', { exact: true }).fill(nextNotes);
  for (const direction of ['later', 'earlier']) {
    const [moved] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/milestones/reorder'
        && response.request().method() === 'POST'),
      latest.getByRole('button', { name: 'Move ' + milestone.name + ' ' + direction, exact: true }).click(),
    ]);
    assert.equal(moved.status(), 200, 'Moving a milestone with unsaved notes');
    assert.equal(await latest.getByLabel('Notes', { exact: true }).inputValue(), nextNotes);
  }
  check('version-notes-survive-two-moves', true);
  await latest.getByRole('combobox', { name: 'Link an issue' }).click();
  await page.getByRole('option', { name: issueLabel(retestedIssue), exact: true }).click();
  const [saved] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === `/api/milestones/${milestone.id}`
      && response.request().method() === 'PATCH'),
    latest.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  check('version-notes-saved', saved.status() === 200);

  await page.reload();
  await latest.locator('summary').click();
  await earlier.locator('summary').click();
  check('version-notes-reopened', await latest.getByLabel('Notes', { exact: true }).inputValue() === nextNotes);
  check('previous-version-notes-unchanged', await earlier.getByLabel('Notes', { exact: true }).inputValue() === earlierNotes
    && await earlier.getByRole('list', { name: 'Linked issues' }).count() === 0);
  const links = latest.getByRole('list', { name: 'Linked issues' }).getByRole('link');
  check('version-issue-links-reopened', await links.count() === 2 && (await Promise.all([issue, retestedIssue].map(async (row) =>
    await latest.getByRole('link', { name: issueLabel(row), exact: true }).getAttribute('href') === `/issue/${encodeURIComponent(row.identifier)}`
  ))).every(Boolean));
}
