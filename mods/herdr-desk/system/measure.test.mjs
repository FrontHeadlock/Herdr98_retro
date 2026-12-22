import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { SCRIPT, cpuPercent, due, EVERY, SOON, MAX_GAP } from "./measure.js";

test("cpuPercent: the busy share between two readings", () => {
  const a = { ticks: [100, 50, 1000, 0], at: 1000 }, b = { ticks: [130, 60, 1160, 0], at: 16000 };
  assert.equal(cpuPercent(a, b), 20);
  assert.equal(cpuPercent(null, b), null);
  assert.equal(cpuPercent(a, a), null);
  assert.equal(cpuPercent(a, { ...b, at: 1000 + MAX_GAP + 1 }), null, "too far apart");
  assert.equal(cpuPercent(a, { ticks: [100, 50, 1000, 0], at: 2000 }), null, "no tick passed");
});

test("cpuPercent: a counter that wrapped", () => {
  const a = { ticks: [2 ** 32 - 10, 0, 0, 0], at: 0 }, b = { ticks: [10, 0, 60, 0], at: 1000 };
  assert.equal(cpuPercent(a, b), 25);
});

test("due: with the panel closed, only the temperature once a minute, and the pings still run", () => {
  const now = 600000 * 3 + 10000;
  assert.deepEqual(due({ closed: true, shown: true, names: true, lastTemp: now - 20000 }, now), { main: ["temp"], ping: true });
  assert.deepEqual(due({ closed: true, shown: true, names: true, lastTemp: now - 2000, lastPing: now - 2000 }, now), { main: null, ping: false });
});

test("due: the shown tab reads every 15 s, the names once, pings once a minute", () => {
  const now = 600000 * 5 + 20000;
  assert.deepEqual(due({ shown: true }, now), { main: ["fast", "temp", "static"], ping: true });
  assert.deepEqual(due({ shown: true, names: true, last: now - EVERY + 1, lastPing: now - 1000 }, now), { main: null, ping: false });
  assert.deepEqual(due({ shown: true, names: true, last: now - EVERY, lastPing: now - 1000 }, now).main, ["fast", "temp"]);
  assert.equal(due({ shown: true, names: true, last: now, lastPing: now - 30000 }, now).ping, true, "the minute changed");
  assert.equal(due({ shown: true, names: true, last: now, lastPing: now - 30000, pingBusy: true }, now).ping, false);
});

test("due: the second reading comes soon when the first had nothing to compare", () => {
  const now = 1e9;
  assert.equal(due({ shown: true, names: true, soon: true, last: now - SOON + 1, lastPing: now }, now).main, null);
  assert.deepEqual(due({ shown: true, names: true, soon: true, last: now - SOON, lastPing: now }, now).main, ["fast", "temp"]);
});

test("due: on another tab only the temperature once a minute, and the ping as usual", () => {
  const now = 600000 * 7 + 5000;
  assert.deepEqual(due({ shown: false, names: true, lastTemp: now - 2000, lastPing: now - 2000 }, now), { main: null, ping: false });
  assert.deepEqual(due({ shown: false, names: true, lastTemp: now - 6000, lastPing: 0 }, now), { main: ["temp"], ping: true });
  assert.deepEqual(due({ shown: false, names: false, lastTemp: 0, lastPing: now }, now).main, ["temp"], "the names wait for the tab too");
  assert.equal(due({ shown: false, lastTemp: 0, mainBusy: true }, now).main, null);
});

test("cpuPercent: a wider gap can be allowed", () => {
  const a = { ticks: [0, 0, 0, 0], at: 0 }, b = { ticks: [30, 0, 90, 0], at: 60000 };
  assert.equal(cpuPercent(a, b), null);
  assert.equal(cpuPercent(a, b, 150000), 25);
});

test("the script: each job gives its own fields, on this Mac", { skip: process.platform !== "darwin" }, () => {
  const run = (jobs) => JSON.parse(execFileSync("/usr/bin/python3", ["-I", "-c", SCRIPT, jobs], { encoding: "utf8", timeout: 15000 }));
  const fast = run("fast");
  assert.equal(fast.ticks.length, 4);
  assert.ok(fast.ramTotal > 2 ** 30 && fast.ramUsed > 0 && fast.diskTotal > 0);
  assert.equal(fast.router, undefined);
  assert.equal(fast.model, undefined);
  const temp = run("temp");
  assert.equal(temp.ticks, undefined);
  assert.equal(typeof temp.therm, "number");
  const names = run("static");
  assert.ok(names.model && names.vol);
  assert.match(run("fast,temp,static").time, /^\d\d:\d\d:\d\d$/);
});

test("due: a clock set back does not stop the readings", () => {
  const now = 1_700_000_000_000;
  assert.deepEqual(due({ shown: true, names: true, last: now + 3_600_000, lastPing: now, lastTemp: now }, now).main, ["fast", "temp"]);
});

test("due: with the probes turned off no ping is due, whatever is shown; the quick readings go on", () => {
  const now = 1_700_000_045_000;
  assert.deepEqual(due({ shown: true, names: true, net: false }, now), { main: ["fast", "temp"], ping: false });
  assert.deepEqual(due({ closed: true, shown: true, names: true, net: false, lastTemp: now - 90000, lastPing: 0 }, now), { main: ["temp"], ping: false });
  assert.equal(due({ shown: false, names: true, net: false, lastPing: now - 3600000 }, now).ping, false);
  assert.equal(due({ shown: true, names: true, net: true, lastPing: 0 }, now).ping, true, "on again: due at once");
});
