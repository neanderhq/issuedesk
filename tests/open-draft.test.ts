import assert from "node:assert/strict";
import { test } from "node:test";
import { changedByBoth, refreshUntouched } from "../lib/open-draft";

const base = { name: "Launch", goal: "Ship", labels: ["a"] };

test("an open form takes newer values only in fields nobody touched", () => {
  const latest = { name: "Launch 2", goal: "Ship on time", labels: ["a", "b"] };
  const next = refreshUntouched({ ...base, name: "My name" }, base, latest);
  assert.deepEqual(next.draft, { name: "My name", goal: "Ship on time", labels: ["a", "b"] });
  assert.deepEqual(next.base, { name: "Launch", goal: "Ship on time", labels: ["a", "b"] });
  assert.deepEqual(refreshUntouched(next.draft, next.base, { ...latest, goal: "Ship early" }).draft, { name: "My name", goal: "Ship early", labels: ["a", "b"] });
});

test("only the same field with two different values is a conflict", () => {
  assert.deepEqual(changedByBoth({ name: "Mine" }, base, { ...base, goal: "Theirs" }), []);
  assert.deepEqual(changedByBoth({ name: "Mine" }, base, { ...base, name: "Theirs" }), ["name"]);
  assert.deepEqual(changedByBoth({ name: "Same" }, base, { ...base, name: "Same" }), []);
  assert.deepEqual(changedByBoth({ labels: ["a", "b"] }, base, { ...base, labels: ["a"] }), []);
});
