// The layout left on, all its blocks open, on the test host's clock: how much it starts and redraws in an idle hour,
// and whether its memory settles over three days. About 15 s, so not one of the tests that tools/test.sh runs by itself:
//   tools/test.sh tools/soak.js
// Counted, not measured: CPU, and the memory Herdr holds for the mods, can only be seen on a Mac.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Host, flush, jsonResult } from "./test-support/host-harness.js";
import { heapKB } from "./test-support/heap.js";
import { layoutBlocks, loadMods, newSession, openPanel } from "./test-support/panels.js";

const GB = 2 ** 30, HOUR = 3600;
const host = new Host();
let mods;
before(async () => { mods = await loadMods(host); });
after(() => host.restoreGlobals());

const QUICK = {
  ramTotal: 16 * GB, memFree: 55, pressure: 1, ramApp: GB, ramWired: GB, ramComp: GB, diskTotal: 5 * GB, diskUsed: GB, diskFree: GB,
  cpuTemp: 45, thermPressure: 0, therm: 100, model: "Mac", chip: "M", procs: { cpu: [], mem: [] }, time: "10:00:00", ms: 1,
};
const PING = { gateway: "1", dnsServer: "2", router: { loss: 0, avg: 2, max: 3 }, inet: { loss: 0, avg: 9, max: 12 }, dns: { loss: 0, avg: 5, max: 6 }, time: "10:00:00", ms: 1 };
const REPORT = {
  version: 1, generatedAtMs: 1, filter: "open-panes", limitPercent: "remaining", emptyMessage: "", watchDirs: [], watchFiles: [], lowCachePanes: [], apiUsage: [],
  providers: [{ providerId: "claude", family: "claude", label: "Claude", status: "ok", source: "s", fetchedAtMs: 0, windows: [{ tag: "5h", band: "high", barFill: 0.5, displayPercent: 50, resetIn: "1h" }] }],
};

// What a healthy Mac would say.
function answer({ sub, raw: { command, args } }) {
  if (sub === "collect") return jsonResult(REPORT);
  if (sub === "notify") return jsonResult({ version: 1, toasts: [] });
  if (command === "git") return { code: 128, stdout: "", stderr: "fatal: not a git repository" };
  if (command === "/usr/bin/python3" && args.at(-1) === "ping") return jsonResult(PING);
  // CPU ticks that go on with the clock.
  if (command === "/usr/bin/python3" && /^(fast|temp|static)\b/.test(args.at(-1))) return jsonResult({ ...QUICK, ticks: [host.now / 100, 50, host.now / 50, 0] });
  return { code: 0, stdout: "", stderr: "" };
}

async function pass(seconds, step = 1) {
  for (let i = 0; i < seconds; i += step) {
    await host.advance(step * 1000);
    for (const call of host.calls.filter((c) => !c.settled)) call.settle(answer(call));
    await flush();
  }
}

async function openLayout(session) {
  newSession(host, session);
  const views = [];
  for (const block of layoutBlocks()) views.push([await openPanel(host, mods, block), block.props]);
  return views;
}

// More than this needs a reason. Fewer is better: lower the number then.
for (const { name, session, most } of [
  { name: "Explorer in front, no agent", session: { tab: "explorer" }, most: { programs: 192, redraws: 192, saves: 12 } },
  { name: "Explorer in front, an agent open", session: { tab: "explorer", agent: true }, most: { programs: 420, redraws: 192, saves: 12 } },
  { name: "System in front, no agent", session: { tab: "desk" }, most: { programs: 372, redraws: 732, saves: 12 } },
  { name: "Usage in front, an agent open", session: { tab: "usage", agent: true }, most: { programs: 600, redraws: 552, saves: 12 } },
]) {
  test(`an idle hour, ${name}`, async () => {
    await openLayout(session);
    await pass(120); // what opening starts is not part of it
    const calls = host.calls.length, redraws = host.uiNotifies, saves = host.writes.length;
    await pass(HOUR);
    const counted = { programs: host.calls.length - calls, redraws: host.uiNotifies - redraws, saves: host.writes.length - saves };
    if (process.env.HERDR98_NUMBERS) console.log(name, JSON.stringify(counted));
    for (const what of Object.keys(most)) assert.ok(counted[what] <= most[what], `${what} in an hour: ${counted[what]}, and it was ${most[what]}`);
  });
}

test("three days: the memory settles", async () => {
  const views = await openLayout({ tab: "desk", agent: true });
  const hourly = [];
  for (let hour = 0; hour < 72; hour++) {
    for (let part = 0; part < 12; part++) {
      await pass(HOUR / 12, 3);
      for (const [view, props] of views) {
        host.props = props;
        view.render(host.cx);
      }
      // The host's own notes of what was asked are not the mods' memory.
      host.calls = host.calls.filter((c) => !c.settled);
      for (const notes of [host.reads, host.writes, host.runs, host.watchLog, host.cancelled, host.spawns]) notes.length = 0;
    }
    hourly.push(await heapKB());
  }
  const grown = (hourly.at(-1) - hourly[59]) / 12;
  if (process.env.HERDR98_NUMBERS) console.log("KB by the hour:", hourly.map(Math.round).join(" "));
  // The usage history keeps every sample of 48 hours and then thins them out: it grows until then, about 25 KB an hour.
  assert.ok(grown < 10, `${grown.toFixed(0)} KB more every hour in the last twelve`);
});
