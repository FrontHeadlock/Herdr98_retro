// The tab row's usage toasts: how often it runs `usagebar notify`, and when it does not.
// tools/test.sh mods/herdr-desk/nav/main.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, jsonResult } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
const MIN = 60 * 1000;
let Nav;

before(async () => { host.installGlobals(); Nav = await loadDefault(fileURLToPath(new URL("./main.js", import.meta.url)), host); });
beforeEach(() => { host.reset(); host.installGlobals(); host.layout = deskLayout(); });
afterEach(() => host.restoreGlobals());

const agent = { address: "a1", pane: "p1", tab: "t1", space: "s1", status: "working", program: { key: "claude", name: "Claude Code" } };
const answer = (result) => { for (const c of host.pending("notify")) c.settle(result); };
// Runs for `ms`, answering every notify with `result` as it comes.
async function run(ms, result = jsonResult({ version: 1, toasts: [] })) {
  for (let t = 0; t < ms; t += 5000) { answer(result); await flush(); await host.advance(5000); }
  answer(result); await flush();
}
async function start() {
  const view = new Nav();
  view.init({}, host.cx);
  await flush();
  return view;
}

test("with an agent open it asks every 15 s, as before", async () => {
  host.agents = () => [agent];
  await start();
  await run(5 * MIN);
  assert.equal(host.count("notify"), 1 + 20, host.debug());
});

test("with no agent open it asks once at the start, then every 5 minutes", async () => {
  await start();
  await run(10 * MIN);
  assert.equal(host.count("notify"), 3, host.debug());
});

test("an agent that opens is noticed at the next 15 s tick", async () => {
  await start();
  await run(MIN);
  assert.equal(host.count("notify"), 1);
  host.agents = () => [agent];
  await run(15000);
  assert.equal(host.count("notify"), 2);
});

test("no usagebar (env answers 127): it tries again only after 5 minutes", async () => {
  host.agents = () => [agent];
  await start();
  await run(10 * MIN, { code: 127, stdout: "", stderr: "env: /home/user-1/.local/bin/usagebar: No such file or directory" });
  assert.equal(host.count("notify"), 3, host.debug());
});

test("an answer that came too late or broken is asked for again at the next tick", async () => {
  host.agents = () => [agent];
  await start();
  await run(MIN, { code: 0, stdout: "", stderr: "" });
  assert.equal(host.count("notify"), 1 + 4, host.debug());
});

test("alerts turned off: nothing is run, and turning them on asks again", async () => {
  host.agents = () => [agent];
  host.shared.set("desk98.alerts", "off");
  await start();
  await run(10 * MIN);
  assert.equal(host.count("notify"), 0, host.debug());
  host.shared.set("desk98.alerts", "on");
  await run(15000);
  assert.equal(host.count("notify"), 1);
});

test("a toast is posted, and a click on it opens the Usage tab", async () => {
  host.agents = () => [agent];
  await start();
  await run(0, jsonResult({ version: 1, toasts: [{ providerId: "claude", title: "Session limit", body: "20% remaining", level: "warning" }] }));
  assert.deepEqual(host.nativeNotifies, [{ title: "Session limit", body: "20% remaining", level: "warning", action: { name: "herdr-desk.open-usage" } }]);
});
