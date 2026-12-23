// Cmd+B's strip: which terminal the next key acts on, and when it acts on none.
// tools/test.sh mods/herdr-desk/desk98/prefix.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";
import { shippedLayout } from "../../../tools/test-support/panels.js";

const PERCENT = { key: "5", key_char: "%", modifiers: { shift: true } }, X = { key: "x", key_char: "x", modifiers: {} }, C = { key: "c", key_char: "c", modifiers: {} };
const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = shippedLayout();
  host.panes = () => [{ pane: "p1", tab: "t1", terminal: "term1", name: "zsh" }, { pane: "p2", tab: "t1", terminal: "term2" }, { pane: "p9", tab: "t2", terminal: "term9" }];
  host.focused = { tab: "t1", pane: "p1" };
});
afterEach(() => host.restoreGlobals());

/** The strip opened for pane p1 of tab t1, given one key after `wait`: what ran, what was asked, how many overlays closed. */
async function strip(key, wait) {
  Object.assign(host, { runs: [], overlays: [], closedOverlays: [], props: { part: "desk98", role: "prefix", pane: "p1", tab: "t1", overlay: 7 } });
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  const { on_key_down } = node(view.render(host.cx), "prefix-help").attrs;
  await wait?.();
  on_key_down(key, host.cx);
  return { ran: host.runs.map((r) => r.name), asked: host.overlays.map((o) => o.props), closed: host.closedOverlays.length };
}

test("a key acts on the terminal the strip was opened for, and on no other", async () => {
  const split = { name: "pane.split", args: { pane: "p1", direction: "right" } };
  await strip(PERCENT);
  assert.deepEqual(host.runs, [split]);
  const ran = async (key) => { const { ran, asked } = await strip(key); return [...ran, ...asked.map((o) => o.title)]; };
  host.focused = { tab: "t1", pane: "p2" }; // another terminal of the tab was clicked
  assert.deepEqual([await ran(PERCENT), await ran(X), await ran(C)], [[], [], ["tab.new"]]);
  host.focused = { tab: "t2", pane: "p9" }; // another tab came to the front
  assert.deepEqual([await ran(PERCENT), await ran(X), await ran(C)], [[], [], []]);
  host.focused = { tab: "t1", pane: "p1" };
  const hide = (n) => { if (n.id === "main") n.hidden = true; n.children?.forEach(hide); };
  hide(host.layout); // a document covers the terminals
  assert.deepEqual([await ran(PERCENT), await ran(X)], [[], []]);
});

test("x asks, with No as Enter; after 3 s a key does nothing; a held or bare modifier key waits", async () => {
  const { ran, asked: [question], closed } = await strip(X);
  assert.deepEqual([ran, closed, question.title, question.buttons.find((b) => b.default).label], [[], 1, "Close Terminal", "&No"]);
  for (const late of [() => host.advance(3001), () => { host.now += 3001; }]) { // the second: the Mac slept, and the key comes before the timer
    assert.deepEqual(await strip(PERCENT, late), { ran: [], asked: [], closed: 1 });
  }
  for (const key of [{ ...PERCENT, is_held: true }, { key: "shift", modifiers: { shift: true } }]) {
    assert.deepEqual(await strip(key), { ran: [], asked: [], closed: 0 });
  }
});

test("x names the terminal it would close, and Yes closes that one", async () => {
  const { asked: [question] } = await strip(X);
  assert.equal(question.text, "Are you sure you want to close this terminal?\nIts programs will be ended.\n\nzsh");
  assert.deepEqual(question.buttons[0], { label: "&Yes", act: { run: ["pane.close", { pane: "p1" }] } });
});
