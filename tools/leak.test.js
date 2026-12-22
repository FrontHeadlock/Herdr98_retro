// Opening and closing a panel again and again: the closed ones are gone, and what the mods keep for good (their
// modules' own variables) does not grow. Counts the mods' own memory; what Herdr holds for them can only be seen on
// a Mac. tools/test.sh tools/leak.test.js
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Host, flush } from "./test-support/host-harness.js";
import { heapKB } from "./test-support/heap.js";
import { loadMods, newSession, openPanel, panelName, panels } from "./test-support/panels.js";

const WARM_UP = 30, TIMES = 120;
const MOST_KB = 2; // each time. The engine's own housekeeping comes to 0.8 KB at most

const host = new Host();
let mods;
before(async () => { mods = await loadMods(host); });
after(() => host.restoreGlobals());

for (const panel of panels()) {
  test(`${panelName(panel)}: closed, it is gone`, async () => {
    const closed = [];
    const openAndClose = async (times) => {
      for (let i = 0; i < times; i++) {
        newSession(host, { tab: panel.id });
        const view = await openPanel(host, mods, panel);
        view.render(host.cx);
        await host.advance(2000);
        view.render(host.cx);
        await view.close?.(host.cx);
        await flush();
        assert.equal(host.watched.size, 0, "it still watches a folder");
        // The mod's own object, the part it made and that part's role.
        for (const made of [view, view.part, view.part?.role]) if (made && typeof made === "object") closed.push(new WeakRef(made));
      }
      host.reset();
      return heapKB();
    };
    let before = await openAndClose(WARM_UP), grown = MOST_KB;
    // Again when it is too much: on a busy machine the engine's housekeeping can fall into one round, a leak is in each.
    for (let round = 0; round < 3 && grown >= MOST_KB; round++) {
      const after = await openAndClose(TIMES);
      grown = (after - before) / TIMES;
      before = after;
    }
    if (process.env.HERDR98_NUMBERS) console.log(`${panelName(panel)} ${grown.toFixed(2)} KB`);
    assert.equal(closed.filter((made) => made.deref()).length, 0, "closed panels are kept");
    assert.ok(grown < MOST_KB, `${grown.toFixed(2)} KB stay each time it is opened and closed`);
  });
}
