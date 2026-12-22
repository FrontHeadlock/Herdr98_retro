// Every panel when things go wrong around it: the programs it runs fail, answer nonsense or never answer, and what
// was saved is not what the mods wrote. A panel may say so; it may not throw, as Herdr then shows nothing in its
// place. tools/test.sh tools/faults.test.js
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Host, flush } from "./test-support/host-harness.js";
import { loadMods, newSession, openPanel, panelName, panels } from "./test-support/panels.js";

const said = (stdout, code = 0) => ({ code, stdout, stderr: "" });
const ANSWERS = {
  "fails without a word": () => said("", 1),
  "says nothing": () => said(""),
  "does not answer JSON": () => said("<html>oops"),
  "stops in the middle": () => said('{"version":1,"provid'),
  "answers null": () => said("null"),
  "answers {}": () => said("{}"),
  "answers []": () => said("[]"),
  "answers other types": () => said('{"version":1,"providers":{"a":1},"toasts":5,"ticks":"x","router":7,"inet":null,"dir":3,"dirs":"no"}'),
  "answers a megabyte": () => said("x y z\n".repeat(170_000)),
  "cannot be started": () => Promise.reject(new Error("the machine is unreachable")),
};
const SPOILED = [null, "junk", "[1,2", 5, true, [], {}, { list: 3 }];

const host = new Host();
let mods;
before(async () => { mods = await loadMods(host); });
after(() => host.restoreGlobals());

// Runs a panel's story and gives what it threw, there or in one of its tasks.
async function thrown(story) {
  try {
    await story();
  } catch (e) {
    return [e.stack];
  }
  return host.spawnErrors.map((e) => e?.stack ?? String(e));
}

async function openAndDraw(panel) {
  const view = await openPanel(host, mods, panel);
  view.render(host.cx);
  await host.advance(1000);
  view.render(host.cx);
}

// What a panel reads of what was saved: [where, name, put(value)].
async function savedNames(panel) {
  newSession(host, { tab: panel.id });
  const shared = new Set(), stored = new Set(), { getItem } = localStorage;
  host.shared.get = function (name) { shared.add(name); return Map.prototype.get.call(this, name); };
  localStorage.getItem = (name) => { stored.add(name); return getItem(name); };
  await openAndDraw(panel);
  localStorage.getItem = getItem;
  shared.delete("layout"); // Herdr's own
  return [
    ...[...shared].map((name) => ["shared", name, (v) => host.shared.set(name, v)]),
    ...[...stored].map((name) => ["localStorage", name, (v) => localStorage.setItem(name, typeof v === "string" ? v : JSON.stringify(v))]),
  ];
}

for (const panel of panels()) {
  const name = panelName(panel);

  test(`${name}: whatever its programs answer`, async () => {
    for (const [what, answer] of Object.entries(ANSWERS)) {
      newSession(host, { tab: panel.id });
      const errors = await thrown(async () => {
        const view = await openPanel(host, mods, panel);
        view.render(host.cx);
        for (let i = 0; i < 6; i++) {
          for (const call of host.calls.filter((c) => !c.settled)) call.settle(answer());
          await flush();
          await host.advance(20_000);
          view.render(host.cx);
        }
        await view.close?.(host.cx);
      });
      assert.deepEqual(errors, [], `when a program ${what}`);
    }
  });

  test(`${name}: whatever was saved`, async () => {
    for (const [where, key, put] of await savedNames(panel)) {
      for (const value of SPOILED) {
        newSession(host, { tab: panel.id });
        put(value);
        const errors = await thrown(() => openAndDraw(panel));
        localStorage.clear();
        assert.deepEqual(errors, [], `with ${JSON.stringify(value)} in ${where} ${key}`);
      }
    }
  });
}
