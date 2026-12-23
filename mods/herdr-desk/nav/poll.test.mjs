import test from "node:test";
import assert from "node:assert/strict";
import { pollDue, QUIET_MS } from "./poll.js";

const now = 1_700_000_000_000;

test("pollDue: with an agent open every tick asks", () => {
  assert.equal(pollDue({ agents: 1, last: now - 15000, missingAt: 0 }, now), true);
  assert.equal(pollDue({ agents: 3, last: 0, missingAt: 0 }, now), true);
});

test("pollDue: with no agent it asks the first time, then after 5 minutes", () => {
  assert.equal(pollDue({ agents: 0, last: 0, missingAt: 0 }, now), true);
  assert.equal(pollDue({ agents: 0, last: now - QUIET_MS + 1, missingAt: 0 }, now), false);
  assert.equal(pollDue({ agents: 0, last: now - QUIET_MS, missingAt: 0 }, now), true);
});

test("pollDue: a collector that did not start is left alone for 5 minutes, agents or not", () => {
  assert.equal(pollDue({ agents: 2, last: now - 15000, missingAt: now - 60000 }, now), false);
  assert.equal(pollDue({ agents: 2, last: now - 15000, missingAt: now - QUIET_MS }, now), true);
});

test("pollDue: turned off, it never asks", () => {
  assert.equal(pollDue({ alerts: false, agents: 5, last: 0, missingAt: 0 }, now), false);
});
