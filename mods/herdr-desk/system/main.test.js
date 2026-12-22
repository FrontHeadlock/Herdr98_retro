// The System tab on the test host: what it runs and shows, and that turning the network probes off sends nothing.
// Runs the real mod part. tools/test.sh mods/herdr-desk/system/main.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, jsonResult, layoutWith } from "../../../tools/test-support/host-harness.js";

const systemMain = fileURLToPath(new URL("./main.js", import.meta.url));
const host = new Host();
const GB = 2 ** 30;
const MAIN = {
  ticks: [100, 50, 1000, 0], ramTotal: 16 * GB, pressure: 1, ramApp: 4 * GB, ramWired: 2 * GB, ramComp: GB, ramUsed: 7 * GB, memFree: 55,
  swapTotal: 0, swapUsed: 0, gpuUse: GB, gpuAlloc: 2 * GB, gpuBusy: 3, diskTotal: 500 * GB, diskUsed: 200 * GB, diskFree: 300 * GB,
  procs: { cpu: [{ n: "Terminal", v: 1.5, c: 1 }], mem: [{ n: "Finder", v: 300, c: 1 }] },
  therm: 100, thermPressure: 0, cpuTemp: 45, model: "Mac16,8", chip: "Apple M4 Pro", vol: "Macintosh HD", time: "10:00:00", ms: 108,
};
const PING = {
  gateway: "192.168.0.1", dnsServer: "192.168.0.53", router: { loss: 0, avg: 2, max: 3 },
  inet: { loss: 100, avg: null, max: null }, dns: { loss: 0, avg: 5, max: 6 }, time: "10:00:01", ms: 1100,
};

let System;

before(async () => {
  host.installGlobals();
  System = await loadDefault(systemMain, host);
});

beforeEach(() => {
  host.reset();
  host.installGlobals();
  host.layout = layoutWith({ active: "desk" }); // the System tab is the block "desk" of the panel's stack
});

afterEach(() => host.restoreGlobals());

function texts(tree) {
  if (typeof tree === "string") return [tree];
  return tree?.elements?.flatMap(texts) ?? [];
}
function node(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.attrs?.id === id) return tree;
  for (const el of tree.elements ?? []) { const found = node(el, id); if (found) return found; }
  return null;
}
const jobs = (c) => c.raw.args.at(-1);
const runs = (kind) => host.calls.filter((c) => c.raw.command === "/usr/bin/python3" && (kind === "ping" ? jobs(c) === "ping" : jobs(c) !== "ping"));
const shown = (view) => texts(view.render(host.cx));
const click = async (view, id) => { node(view.render(host.cx), id).attrs.on_click(null, host.cx); await flush(); };
// The first second: one quick reading and, with the probes on, one probe. Both are answered.
async function start() {
  const view = new System();
  view.init({}, host.cx);
  await host.advance(1000);
  for (const c of runs("main").filter((x) => !x.settled)) c.settle(jsonResult(MAIN));
  for (const c of runs("ping").filter((x) => !x.settled)) c.settle(jsonResult(PING));
  await flush();
  return view;
}

test("it reads this Mac with /usr/bin/python3 only: the quick readings and one probe a minute", async () => {
  const view = await start();
  assert.equal(runs("main").length, 1, host.debug());
  assert.equal(jobs(runs("main")[0]), "fast,temp,static");
  assert.equal(runs("ping").length, 1);
  for (const c of host.calls) {
    assert.equal(c.raw.command, "/usr/bin/python3");
    assert.deepEqual(c.raw.args.slice(0, 2), ["-I", "-c"]);
    assert.equal(c.raw.options.on, null, "it measures this computer, whatever machine the space is on");
  }
  const text = shown(view);
  assert.ok(text.includes("Apple M4 Pro"));
  assert.ok(text.includes("⚠ Network latency"), "the box with the problem is marked");
  assert.ok(text.includes("Internet") && text.includes("no reply") && text.includes("loss 100%"), text.join(" | "));
  assert.ok(text.some((t) => t.startsWith("⚠ Network: ")), "the header line names the problem");
  await host.advance(59000);
  for (const c of runs("ping").filter((x) => !x.settled)) c.settle(jsonResult(PING));
  await host.advance(1000);
  assert.equal(runs("ping").length, 2, "one probe for the next minute");
});

test("turning the probes off: nothing more is sent, the old readings go, and it is remembered", async () => {
  const view = await start();
  assert.ok(shown(view).includes("Turn off"));
  await click(view, "sys-net~btn");
  assert.equal(host.shared.get("desk98.probes"), "off");
  const text = shown(view);
  assert.ok(text.includes("Probes are off: no ping or DNS query is sent."));
  assert.ok(text.includes("Turn on"));
  assert.ok(!text.some((t) => t === "Internet" || t.includes("Network: ")), text.join(" | "));
  const before = runs("ping").length;
  for (let i = 0; i < 180; i++) {
    await host.advance(1000);
    for (const c of runs("main").filter((x) => !x.settled)) c.settle(jsonResult(MAIN));
  }
  assert.equal(runs("ping").length, before, "a probe ran while they were off");
  assert.ok(runs("main").length > 5, "the quick readings went on");
});

test("probes that were turned off stay off after a restart, until Turn on", async () => {
  host.shared.set("desk98.probes", "off");
  const view = await start();
  for (let i = 0; i < 120; i++) await host.advance(1000);
  assert.equal(runs("ping").length, 0, host.debug());
  await click(view, "sys-net~btn");
  assert.equal(host.shared.get("desk98.probes"), "on");
  await host.advance(1000);
  assert.equal(runs("ping").length, 1, "the first probe is due at once");
});

test("turning the probes off in one window turns them off in the others", async () => {
  const [view, other] = [await start(), await start()];
  await click(view, "sys-net~btn");
  const before = runs("ping").length;
  for (let i = 0; i < 120; i++) await host.advance(1000);
  assert.equal(runs("ping").length, before);
  assert.ok(shown(other).includes("Probes are off: no ping or DNS query is sent."));
});

test("a probe under way when they are turned off is not shown", async () => {
  const view = new System();
  view.init({}, host.cx);
  await host.advance(1000);
  for (const c of runs("main")) c.settle(jsonResult(MAIN));
  await flush();
  await click(view, "sys-net~btn");
  for (const c of runs("ping")) c.settle(jsonResult(PING));
  await flush();
  assert.ok(!shown(view).some((t) => t === "Internet" || t.includes("Network: ")));
});

test("while another tab is shown it reads only the temperature, once a minute", async () => {
  host.layout = layoutWith({ active: "usage" });
  const view = new System();
  view.init({}, host.cx);
  for (let i = 0; i < 180; i++) {
    await host.advance(1000);
    for (const c of host.calls.filter((x) => !x.settled)) c.settle(jsonResult(jobs(c) === "ping" ? PING : { therm: 100, thermPressure: 0, cpuTemp: 44, time: "10:00:00", ms: 30 }));
  }
  assert.deepEqual([...new Set(runs("main").map(jobs))], ["temp"], "the CPU, memory and program readings ran out of sight");
  assert.ok(runs("main").length <= 4, `${runs("main").length} readings in 3 minutes`);
  // Shown again: the full reading comes at the next tick.
  host.layout = layoutWith({ active: "desk" });
  await host.advance(1000);
  assert.equal(jobs(runs("main").at(-1)), "fast,temp,static");
});

// ---- how a problem is shown: flagged in two places, said once

const RED = "#c00000", OLIVE = "#808000", RED_TEXT = "#800000";
const all = (tree, out = []) => {
  if (tree && typeof tree === "object") { out.push(tree); for (const el of tree.elements ?? []) all(el, out); }
  return out;
};
const words = (n) => texts(n).join(" ");
const flagged = (tree) => all(tree).filter((n) => [RED, OLIVE].includes(n.attrs.bg) && words(n).trim());
const startWith = async (ping) => {
  const view = new System();
  view.init({}, host.cx);
  await host.advance(1000);
  for (const c of runs("main").filter((x) => !x.settled)) c.settle(jsonResult(MAIN));
  for (const c of runs("ping").filter((x) => !x.settled)) c.settle(jsonResult(ping));
  await flush();
  return view;
};

test("a network problem is flagged in two places: the header line says where it is, the box's title marks it", async () => {
  const tree = (await start()).render(host.cx);
  const marks = flagged(tree);
  assert.deepEqual(marks.map(words), ["⚠ Network: Router is fine, internet is bad: the line or the ISP", "⚠ Network latency Loss"]);
  for (const m of marks) assert.deepEqual([m.attrs.bg, m.attrs.text_color], [RED, "#ffffff"]);
  // Said once: the box below does not repeat the sentence, and nothing in it is red.
  assert.equal(texts(tree).filter((t) => t.includes("internet is bad")).length, 1);
  assert.deepEqual(all(tree).filter((n) => n.attrs.text_color === RED_TEXT && words(n).trim()).map(words), []);
  // The header line can be cut short in a narrow panel: the whole of it is in its tooltip.
  assert.equal(marks[0].attrs.tooltip ?? all(marks[0]).map((n) => n.attrs.tooltip).find(Boolean), "Network: Router is fine, internet is bad: the line or the ISP");
});

test("in the box the readings stay black and only the values that are wrong are bold", async () => {
  const tree = (await start()).render(host.cx);
  const bold = all(tree).filter((n) => n.attrs.font_weight === 700).map(words);
  assert.ok(bold.includes("no reply") && bold.includes("loss 100%"), bold.join(" | "));
  assert.ok(!bold.includes("loss 0%"), "the router's loss is fine and was drawn bold");
  const router = all(tree).find((n) => n.attrs.id === "sys-net-router");
  assert.equal(router.attrs.tooltip, "Router 192.168.0.1  2.0 ms (max 3.0 ms) · loss 0%");
  assert.deepEqual(all(router).filter((n) => n.attrs.font_weight === 700).map(words), []);
});

test("a slow network is a warning: olive with black letters, and the slow value is the bold one", async () => {
  const slow = { ...PING, inet: { loss: 0, avg: 40, max: 250 } };
  const tree = (await startWith(slow)).render(host.cx);
  const marks = flagged(tree);
  assert.deepEqual(marks.map(words), ["! Network: Router is fine, internet is bad: the line or the ISP", "! Network latency Slow"]);
  for (const m of marks) assert.deepEqual([m.attrs.bg, m.attrs.text_color], [OLIVE, "#000000"], "white on olive is 4.2:1");
  const bold = all(tree).filter((n) => n.attrs.font_weight === 700).map(words);
  assert.ok(bold.includes("(max 250 ms)") && !bold.includes("loss 0%"), bold.join(" | "));
});

test("with nothing wrong the box says so in one quiet line and nothing is flagged", async () => {
  const fine = { ...PING, inet: { loss: 0, avg: 12, max: 20 } };
  const tree = (await startWith(fine)).render(host.cx);
  assert.deepEqual(flagged(tree).map(words), []);
  assert.ok(texts(tree).includes("Network looks normal"));
  assert.ok(texts(tree).includes("✓ All normal"));
});

// ---- the three probes are told apart without color

const NAVY = "#000080", BLUE = "#1084d0";
test("the probes differ by line style as well as color, in the chart and beside their readings", async () => {
  const fine = { ...PING, inet: { loss: 0, avg: 12, max: 20 } };
  const tree = (await startWith(fine)).render(host.cx);
  const strokes = all(tree).map((n) => n.attrs.paint).filter((p) => p && [NAVY, BLUE, OLIVE].includes(p.color));
  assert.deepEqual(strokes.map((p) => [p.color, p.dash]), [[NAVY, null], [BLUE, [6, 3]], [OLIVE, [2, 3]]]);
  // Beside each reading a short sample of its line: one piece, two dashes, four dots.
  const pieces = (id, color) => all(node(tree, id)).filter((n) => n.attrs.bg === color).length;
  assert.deepEqual([pieces("sys-net-router", NAVY), pieces("sys-net-inet", BLUE), pieces("sys-net-dns", OLIVE)], [1, 2, 4]);
});

test("the network chart's gridlines are as far apart as the line under it says", async () => {
  const drawn = async (max) => {
    host.reset(); host.installGlobals(); host.layout = layoutWith({ active: "desk" });
    const tree = (await startWith({ ...PING, inet: { loss: 0, avg: 12, max } })).render(host.cx);
    return [all(tree).filter((n) => n.attrs.paint?.color === "#d8d8d8").length, texts(tree).find((t) => t.includes("grid"))];
  };
  assert.deepEqual(await drawn(20), [2, "0-30 ms · grid 10 ms"]);
  assert.deepEqual(await drawn(900), [3, "0-1000 ms · grid 250 ms"]);
});

// ---- what a narrow panel cuts short is whole in a tooltip

test("text that a narrow panel cuts short has its whole text as a tooltip", async () => {
  const tree = (await start()).render(host.cx);
  const tip = (id) => node(tree, id)?.attrs.tooltip;
  assert.equal(tip("sb-0"), "300.0 GB free on Macintosh HD", "the status bar's first cell");
  assert.equal(tip("sys-strip-network-latency"), "Loss", "what is wrong, at the right of a box's title");
  assert.equal(tip("sys-proc-cpu-0"), "Terminal", "a program's name");
  assert.equal(tip("sys-proc-mem-0"), "Finder");
  assert.equal(tip("sys-chip"), "Apple M4 Pro");
});

// ---- a Mac without Apple's Command Line Tools

const NO_TOOLS = { code: 1, stdout: "", stderr: "xcode-select: note: No developer tools were found, requesting install.\nSee `man xcode-select` for more details.\n" };
test("without python3 it says what to install and stops asking: each run makes macOS offer the install again", async () => {
  const view = new System();
  view.init({}, host.cx);
  await host.advance(1000);
  for (const c of host.calls.filter((x) => !x.settled)) c.settle(NO_TOOLS);
  await flush();
  const text = shown(view);
  assert.ok(text.includes("Python 3 is not installed"), text.join(" | "));
  assert.ok(text.includes("Install them with: xcode-select --install"));
  assert.ok(!text.some((t) => t.includes("man xcode-select")));
  const before = host.calls.length;
  for (let i = 0; i < 180; i++) { await host.advance(1000); view.render(host.cx); }
  assert.equal(host.calls.length, before, "it ran python3 again without being asked");
  // Refresh asks again, and a reading brings the tab back.
  await click(view, "sys-refresh~btn");
  assert.ok(host.calls.length > before);
  for (const c of runs("main").filter((x) => !x.settled)) c.settle(jsonResult(MAIN));
  for (const c of runs("ping").filter((x) => !x.settled)) c.settle(jsonResult(PING));
  await flush();
  assert.ok(shown(view).includes("Apple M4 Pro"));
  await host.advance(60000);
  assert.ok(runs("main").length > 2, "the readings go on by themselves again");
});

test("python3 that goes away later (a macOS update can break the tools) is said too, not hidden behind old readings", async () => {
  const view = await start();
  assert.ok(shown(view).includes("Apple M4 Pro"));
  await host.advance(15000);
  for (const c of host.calls.filter((x) => !x.settled)) c.settle({ code: 1, stdout: "", stderr: "xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun at: /Library/Developer/CommandLineTools/usr/bin/xcrun\n" });
  await flush();
  const text = shown(view);
  assert.ok(text.includes("Python 3 is not installed"), text.join(" | "));
  assert.ok(!text.includes("✓ All normal"), "it called readings that stopped normal");
});
