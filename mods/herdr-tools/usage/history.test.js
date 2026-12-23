// When the usage history file is written: at the first sample, then at most every 5 minutes, and when the panel
// closes. Runs the real panel mod. tools/test.sh mods/herdr-tools/usage/history.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, jsonResult, layoutWith, texts, LOCAL_JSON, VISIBLE_MS } from "../../../tools/test-support/host-harness.js";

const usageMain = fileURLToPath(new URL("./main.js", import.meta.url));
const host = new Host();
const FILE = "/opt/agent-usage/history.json";
const REPORT = {
  version: 1, generatedAtMs: 1, filter: "open-panes", limitPercent: "remaining", emptyMessage: "", apiUsage: [], lowCachePanes: [], watchDirs: [], watchFiles: [],
  providers: [{ providerId: "codex", family: "codex", label: "Codex", status: "ok", source: "none", fetchedAtMs: 0, windows: [{ tag: "5h", band: "high", barFill: 0.5, displayPercent: 50, resetIn: "1h" }] }],
};

let Usage;

before(async () => {
  host.installGlobals();
  Usage = await loadDefault(usageMain, host);
});

beforeEach(() => {
  host.reset();
  host.installGlobals();
  host.layout = layoutWith({ active: "usage" });
  host.files.set(LOCAL_JSON, JSON.stringify({ binary: "/opt/usagebar", configDir: "/opt/agent-usage" }));
  host.autoResolve = jsonResult(REPORT);
});

afterEach(() => host.restoreGlobals());

const saves = () => host.writes.filter((w) => w.path === FILE);
const samples = (text) => Object.values(JSON.parse(text).series)[0].length;
async function start() {
  const view = new Usage();
  view.init({}, host.cx);
  await flush();
  return view;
}
const run = async (ms) => { for (let t = 0; t < ms; t += VISIBLE_MS) await host.advance(VISIBLE_MS); };

test("the first sample is saved at once, the next ones together every 5 minutes", async () => {
  await start();
  assert.equal(saves().length, 1, "a short session leaves its first sample");
  await run(4 * 60 * 1000 + 45 * 1000);
  assert.equal(saves().length, 1, "it wrote again inside 5 minutes");
  await run(30 * 1000);
  assert.equal(saves().length, 2);
  assert.equal(samples(saves()[1].text), 6, "a sample a minute, all in the one write");
  await run(60 * 60 * 1000);
  assert.ok(saves().length <= 2 + 12, `${saves().length} writes in an hour`);
});

test("close() saves the samples not written yet, and nothing when there are none", async () => {
  const view = await start();
  await view.close(host.cx);
  assert.equal(saves().length, 1, "nothing new: no write");
  await run(2 * 60 * 1000);
  assert.equal(saves().length, 1);
  await view.close(host.cx);
  assert.equal(saves().length, 2);
  assert.equal(samples(host.files.get(FILE)), 3);
});

test("a file another copy wrote in between is read again, not overwritten", async () => {
  await start();
  const theirs = JSON.stringify({ version: 1, at: host.now, series: { "codex|Codex|5h": [[host.now - 1000, 12], [host.now, 13]], "x|y|7d": [[host.now, 1]] } });
  host.files.set(FILE, theirs);
  await run(6 * 60 * 1000);
  assert.ok(JSON.parse(host.files.get(FILE)).series["x|y|7d"], "the other copy's series is gone");
});

test("a damaged file is replaced, and a clock that is set back does not stop the samples", async () => {
  host.files.set(FILE, '{"version":1,"at":1,"series":{"codex|Codex|5h":[[1,');
  await start();
  await run(6 * 60 * 1000);
  assert.equal(samples(host.files.get(FILE)), 6, "one a minute, saved after 5");
  host.now -= 60 * 60 * 1000;
  await run(6 * 60 * 1000);
  assert.equal(samples(host.files.get(FILE)), 13);
});

test("two scopes of one account with the same periods get a series each, and a graph button each", async () => {
  const meter = (id, label, durationTag, displayPercent) => ({ scope: { id, label }, tag: `${label} ${durationTag}`, durationTag, displayPercent, band: "high", barFill: displayPercent / 100, resetIn: "1h" });
  const windows = [meter("a", "North", "5h", 81), meter("a", "North", "7d", 83), meter("b", "South", "5h", 62), meter("b", "South", "7d", 64)];
  host.autoResolve = jsonResult({ ...REPORT, providers: [{ ...REPORT.providers[0], windows }] });
  const view = await start();
  const series = JSON.parse(saves()[0].text).series;
  assert.deepEqual(Object.keys(series).sort(), ["codex|Codex|North 5h", "codex|Codex|North 7d", "codex|Codex|South 5h", "codex|Codex|South 7d"]);
  assert.deepEqual(Object.values(series).map((points) => points.length), [1, 1, 1, 1], "one sample each, not two readings in one series");
  assert.equal(series["codex|Codex|South 5h"][0][1], 62);
  const words = texts(view.render(host.cx));
  assert.ok(words.includes("North 5h window, % used"), words.join(" | "));
  for (const tag of ["North 5h", "North 7d", "South 5h", "South 7d"]) assert.ok(words.includes(tag), `no graph button ${tag}`);
});

test("two accounts of one name get a series and a graph each, and a window without a number shows none", async () => {
  const [codex] = REPORT.providers, windows = (displayPercent) => [{ ...codex.windows[0], displayPercent }];
  host.autoResolve = jsonResult({ ...REPORT, providers: [codex, { ...codex, windows: windows(80) }, { ...codex, profileLabel: "work", windows: windows(null) }] });
  const view = await start();
  assert.deepEqual(Object.entries(JSON.parse(saves()[0].text).series).map(([key, [[, value]]]) => [key, value]), [["codex|Codex|5h", 50], ["codex|Codex (2)|5h", 80]]);
  const words = texts(view.render(host.cx));
  assert.deepEqual([words.filter((text) => / left$/.test(text)), words.includes("--")], [["50.0% left", "80.0% left"], true]);
  assert.deepEqual([...view.trends.keys()], ["codex|Codex", "codex|Codex (2)", "codex|work"]);
});

test("behind another window it collects once a minute, though the Usage tab is the one picked", async () => {
  await start();
  host.windowVisible = false;
  const before = host.count("collect");
  await run(4 * 60 * 1000);
  assert.equal(host.count("collect") - before, 4);
});

test("an account whose windows have no scope keeps the series names it had", async () => {
  await start();
  assert.deepEqual(Object.keys(JSON.parse(saves()[0].text).series), ["codex|Codex|5h"]);
});

test("the history of a folder set in local.json is read before the first sample is added to it", async () => {
  // The folder comes from local.json, which is read after init starts: the history must not be read from the
  // default folder first, or the first save meets a file it did not expect and the sample is dropped.
  host.files.set(FILE, JSON.stringify({ version: 1, at: 0, series: { "codex|Codex|5h": [[host.now - 6 * 3600 * 1000, 80]] } }));
  await start();
  assert.equal(saves().length, 1, host.debug());
  assert.deepEqual(JSON.parse(saves()[0].text).series["codex|Codex|5h"].map(([, v]) => v), [80, 50]);
});

test("a trend is worked out once a minute, not each time the panel is drawn: a month of samples takes 40 ms", async () => {
  const view = await start(), shown = () => { view.render(host.cx); return view.trends.get("codex|Codex").shown; };
  const first = shown();
  await host.advance(VISIBLE_MS);
  assert.equal(shown(), first);
  await run(60 * 1000);
  assert.notEqual(shown(), first);
});

// ---- the trend's estimated bars are told apart without color

const all = (tree, out = []) => {
  if (tree && typeof tree === "object") { out.push(tree); for (const el of tree.elements ?? []) all(el, out); }
  return out;
};
const hatched = (tree) => all(tree).filter((n) => n.attrs.paint?.color?.attrs?.builder === "pattern_slash");

test("bars estimated across a gap are hatched, and so is their legend mark", async () => {
  // Six hours ago 80% was left; now 50% is: the 30% used in between was not recorded and is spread over the gap.
  host.files.set(FILE, JSON.stringify({ version: 1, series: { "codex|Codex|5h": [[host.now - 6 * 3600 * 1000, 80]] } }));
  const view = await start();
  const tree = view.render(host.cx);
  const marks = hatched(tree);
  assert.ok(marks.length >= 3, `${marks.length} hatched: some bars and the legend mark`);
  for (const m of marks) assert.equal(m.attrs.paint.color.attrs.args[0], "#000080");
});

test("with every bar recorded nothing is hatched but the legend mark", async () => {
  const view = await start();
  await run(3 * 60 * 1000);
  const tree = view.render(host.cx);
  assert.equal(hatched(tree).length, 1);
});
