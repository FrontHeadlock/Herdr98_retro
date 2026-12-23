// What the System tab calls a problem. node --test mods/herdr-desk/system/levels.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { diagnose, heat, levels } from "./levels.js";

const fine = { ramTotal: 16 * 2 ** 30, memFree: 55, pressure: 1, cpu: 5, diskUsed: 40, diskTotal: 100, procs: { cpu: [{ n: "a", v: 2 }], mem: [{ n: "b", v: 300 }] },
  router: { loss: 0, avg: 2, max: 3 }, inet: { loss: 0, avg: 9, max: 20 }, dns: { loss: 0, avg: 5, max: 6 }, cpuTemp: 45, thermPressure: 0 };
const said = (d) => Object.values(levels({ ...fine, ...d })).map((box) => [box.level, ...box.why]);
const lost = { loss: 100, avg: null, max: null };

test("a Mac at rest has no problem, and nothing read yet is none either", () => {
  for (const boxes of [said({}), Object.values(levels(null)).map((box) => [box.level, ...box.why])]) assert.deepEqual(boxes, [[0], [0], [0], [0]]);
});

test("each box says how bad it is and why", () => {
  assert.deepEqual(said({ cpu: 86, pressure: 4, diskUsed: 91 })[0], [2, "CPU 86%", "Memory pressure critical", "Disk 91% full"]);
  assert.deepEqual(said({ memFree: 30 })[0], [1, "Memory 70% used"]);
  assert.deepEqual(said({ procs: { cpu: [{ n: "node", v: 50 }], mem: [{ n: "Chrome", v: 4096 }] } })[1], [1, "node 50% CPU", "Chrome 4.0 GB"]);
  assert.deepEqual(said({ cpuTemp: 75 })[3], [1, "CPU 75°C"]);
  assert.deepEqual(said({ cpuTemp: undefined, thermPressure: 2 })[3], [2, "Thermal pressure"]);
});

test("a router that only refuses ping is no network problem", () => {
  assert.deepEqual(said({ router: lost })[2], [0]);
  assert.deepEqual(diagnose({ ...fine, router: lost }), ["Router does not answer ping, internet is fine (ICMP may be blocked)", false]);
});

test("where a network problem likely is", () => {
  assert.match(diagnose({ ...fine, router: lost, inet: lost })[0], /^Local side/);
  assert.match(diagnose({ ...fine, inet: lost })[0], /the line or the ISP$/);
  assert.match(diagnose({ ...fine, router: { blocked: true }, inet: lost })[0], /router not measured/);
  assert.match(diagnose({ ...fine, dns: { loss: 0, avg: 101, max: 120 } })[0], /DNS is slow/);
  assert.deepEqual(diagnose(fine), ["Network looks normal", false]);
});

test("heat goes by the die's temperature and by macOS's thermal pressure, whichever is worse", () => {
  assert.deepEqual([heat(74, 0), heat(75, 0), heat(90, 0), heat(40, 1), heat(40, 2), heat(null, undefined)], [0, 1, 2, 1, 2, 0]);
});
