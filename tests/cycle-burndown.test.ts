import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CycleBurndownChart } from "../components/cycles/cycle-burndown-chart";
import { buildBurndown, inferBurndownStart, type BurndownChange } from "../lib/cycle-burndown";

const start = "2026-02-01T08:30:00.000000Z";
const dayOne = "2026-02-01T15:00:00.000000Z";
const dayTwo = "2026-02-02T15:00:00.000000Z";
const dayThree = "2026-02-03T15:00:00.000000Z";
const close = "2026-02-04T09:30:00.000000Z";
const afterClose = "2026-02-05T12:00:00.000000Z";

test("burndown reads dated changes in order and isolates cycle membership", () => {
  const issues = [
    { id: "a", inCycle: true, status: "Done", estimate: 3 },
    { id: "b", inCycle: true, status: "Done", estimate: 5 },
    { id: "c", inCycle: true, status: "Done", estimate: 2 },
  ];
  const changes: BurndownChange[] = [
    { at: dayThree, issueId: "b", field: "status", before: "Todo" },
    { at: dayOne, issueId: "a", field: "status", before: "Todo" },
    { at: dayTwo, issueId: "c", field: "membership", before: false },
    { at: dayThree, issueId: "c", field: "status", before: "In Progress" },
    { at: dayOne, issueId: "other-cycle", field: "estimate", before: 100 },
  ];
  const points = buildBurndown(start, issues, changes);
  assert.deepEqual(points, [
    { at: start, remainingPoints: 8 },
    { at: dayOne, remainingPoints: 5 },
    { at: dayTwo, remainingPoints: 7 },
    { at: dayThree, remainingPoints: 0 },
  ]);
  assert.deepEqual(buildBurndown(start, [], changes), [{ at: start, remainingPoints: 0 }]);
  const inferred = inferBurndownStart(close, dayTwo);
  assert.equal(inferred, "2026-02-02T14:59:59.999999Z");
  assert.equal(inferBurndownStart(start, dayTwo), start);
  assert.equal(inferBurndownStart(start, null), start);
  assert.deepEqual(buildBurndown(inferred, issues, changes).map(point => point.remainingPoints), [5, 7, 0]);
  const estimated = renderToStaticMarkup(createElement(CycleBurndownChart, { points: [{ ...points[0], inferredStart: true }] }));
  assert.match(estimated, /start time is estimated/);
  const html = renderToStaticMarkup(createElement(CycleBurndownChart, { points }));
  assert.match(html, /<svg[^>]*aria-hidden="true"/);
  assert.match(html, /<caption[^>]*>Cycle burndown history<\/caption>/);
  assert.match(html, /<th[^>]*scope="col"[^>]*>Remaining points<\/th>/);
  assert.deepEqual([...html.matchAll(/<td[^>]*tabular-nums[^>]*>(\d+)<\/td>/g)].map(([, value]) => Number(value)), [8, 5, 7, 0]);
});

test("legacy closed cycles omit carry-over and later edits while retaining earlier estimate changes", () => {
  const issues = [{ id: "a", inCycle: true, status: "Done", estimate: 13 }];
  const changes: BurndownChange[] = [
    { at: dayOne, issueId: "a", field: "estimate", before: 3 },
    { at: dayTwo, issueId: "a", field: "status", before: "In Progress" },
    { at: dayTwo, issueId: "a", field: "estimate", before: 5 },
    { at: close, issueId: "a", field: "membership", before: true },
    { at: afterClose, issueId: "a", field: "estimate", before: 8 },
    { at: afterClose, issueId: "a", field: "status", before: "Todo" },
  ];
  assert.deepEqual(buildBurndown(start, issues, changes, close), [
    { at: start, remainingPoints: 3 },
    { at: dayOne, remainingPoints: 5 },
    { at: dayTwo, remainingPoints: 8 },
  ]);
});
