// When the usage history file is written: at the first sample, then at most every 5 minutes, and when the panel
// closes. Runs the real panel mod. tools/test.sh mods/herdr-tools/usage/history.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, jsonResult, layoutWith, LOCAL_JSON, VISIBLE_MS } from "../../../tools/test-support/host-harness.js";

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
