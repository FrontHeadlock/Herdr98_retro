// Claude's monthly spend (~/.claude/spend/spend.py): a person's own script, so the panel runs it only after its
// Spend option is set to On, and shows that option only where the script exists. Also the Alerts option, which
// turns the tab row's usage toasts off. Runs the real panel mod.
// tools/test.sh mods/herdr-tools/usage/spend.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, jsonResult, LOCAL_JSON, HOME, VISIBLE_MS } from "../../../tools/test-support/host-harness.js";

const usageMain = fileURLToPath(new URL("./main.js", import.meta.url));
const host = new Host();
const SCRIPT = `${HOME}/.claude/spend/spend.py`;
const REPORT = { version: 1, generatedAtMs: 1, filter: "open-panes", limitPercent: "remaining", emptyMessage: "(no agent panes open)", providers: [], apiUsage: [], lowCachePanes: [], watchDirs: [], watchFiles: [] };

let Usage;

before(async () => {
  host.installGlobals();
  Usage = await loadDefault(usageMain, host);
});

beforeEach(() => {
  host.reset();
  host.installGlobals();
  host.files.set(LOCAL_JSON, JSON.stringify({ binary: "/opt/usagebar", configDir: "/opt/agent-usage" }));
  host.autoResolve = jsonResult(REPORT);
});

afterEach(() => host.restoreGlobals());

const python = () => host.calls.filter((c) => c.raw.command === "/usr/bin/python3");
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
async function start() {
  const view = new Usage();
  view.init({}, host.cx);
  await flush();
  return view;
}
const click = async (view, id) => { node(view.render(host.cx), id).attrs.on_click(null, host.cx); await flush(); };

test("the script is not run while Spend is off, however long the panel runs", async () => {
  host.files.set(SCRIPT, "print('{}')");
  const view = await start();
  for (let i = 0; i < 60; i++) await host.advance(VISIBLE_MS);
  assert.equal(python().length, 0, host.debug());
  assert.ok(host.count("collect") > 10, "the panel did keep collecting");
  assert.ok(texts(view.render(host.cx)).includes("Spend:"), "the option is offered where the script exists");
});

test("no script: nothing is run and no option is shown, even with Spend left on", async () => {
  localStorage.setItem("spend", "on");
  const view = await start();
  for (let i = 0; i < 60; i++) await host.advance(VISIBLE_MS);
  assert.equal(python().length, 0, host.debug());
  assert.ok(!texts(view.render(host.cx)).includes("Spend:"));
});

test("Spend on and the script there: it runs on this computer, then at most every 5 minutes", async () => {
  localStorage.setItem("spend", "on");
  host.files.set(SCRIPT, "print('{}')");
  const view = await start();
  assert.equal(python().length, 1, host.debug());
  assert.deepEqual(python()[0].raw.args, ["-I", SCRIPT, "--json"]);
  assert.equal(python()[0].raw.options.on, null);
  python()[0].settle(jsonResult({ spent: 12.5, limit: 100 }));
  await flush();
  assert.ok(texts(view.render(host.cx)).includes("Monthly"));
  for (let i = 0; i < 19; i++) await host.advance(VISIBLE_MS); // 4 min 45 s
  assert.equal(python().length, 1, "it ran again inside 5 minutes");
  await host.advance(VISIBLE_MS);
  assert.equal(python().length, 2, host.debug());
});

test("choosing On runs it at once and is remembered; Off drops the row and stops it", async () => {
  host.files.set(SCRIPT, "print('{}')");
  const view = await start();
  await click(view, "au-spend-on~radio");
  assert.equal(localStorage.getItem("spend"), "on");
  assert.equal(python().length, 1, host.debug());
  python()[0].settle(jsonResult({ spent: 3 }));
  await flush();
  assert.ok(texts(view.render(host.cx)).includes("Monthly"));
  await click(view, "au-spend-off~radio");
  assert.equal(localStorage.getItem("spend"), "off");
  assert.ok(!texts(view.render(host.cx)).includes("Monthly"));
  for (let i = 0; i < 60; i++) await host.advance(VISIBLE_MS);
  assert.equal(python().length, 1, "it ran after Spend was turned off");
});

test("a result that arrives after Spend was turned off is not shown", async () => {
  localStorage.setItem("spend", "on");
  host.files.set(SCRIPT, "print('{}')");
  const view = await start();
  await click(view, "au-spend-off~radio");
  python()[0].settle(jsonResult({ spent: 99 }));
  await flush();
  assert.ok(!texts(view.render(host.cx)).includes("Monthly"));
});

test("the Alerts option turns the usage toasts off and on for the tab row (shared desk98.alerts)", async () => {
  const view = await start();
  assert.ok(texts(view.render(host.cx)).includes("Alerts:"));
  assert.equal(host.shared.get("desk98.alerts"), undefined, "on unless turned off");
  await click(view, "au-alerts-off~radio");
  assert.equal(host.shared.get("desk98.alerts"), "off");
  await click(view, "au-alerts-on~radio");
  assert.equal(host.shared.get("desk98.alerts"), "on");
});
