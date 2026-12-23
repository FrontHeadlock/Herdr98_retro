// What closes a pane from its title bar: the x and Close in the window menu.
// tools/test.sh mods/herdr-desk/base/window.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";

const host = new Host();
let Desk;
before(async () => {
  host.installGlobals();
  Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host);
});
beforeEach(() => {
  host.reset();
  host.installGlobals();
  host.panes = () => [{ pane: "p1", tab: "t1", terminal: "term1", name: "build" }, { pane: "p2", tab: "t1", terminal: null, mod: "files" }];
});
afterEach(() => host.restoreGlobals());

async function open(props) {
  host.props = props;
  const view = new Desk();
  view.init(props, host.cx);
  await flush();
  return view;
}
const click = (view, id, count = 1) => node(view.render(host.cx), id).attrs.on_click({ click_count: count }, host.cx);
const titleBar = (pane) => open({ part: "desk98", role: "window", pane });
const openedLast = () => open({ ...host.overlays.at(-1).props, overlay: host.overlays.length });

/** The two ways to close a pane from its title bar. */
const WAYS = {
  "the x": async (pane) => click(await titleBar(pane), `pw-${pane}-close~btn`),
  "Close in the menu": async (pane) => {
    node((await titleBar(pane)).render(host.cx), `pw-${pane}-title`).attrs["on_mouse_down:right"]({}, host.cx);
    const { items } = host.overlays.at(-1).props;
    const menu = await openedLast();
    host.overlays = [];
    click(menu, `mi-${items.findIndex((item) => item.label === "&Close")}`);
    await flush();
  },
};

test("a mod's pane closes at once: no program ends with it", async () => {
  for (const [way, close] of Object.entries(WAYS)) {
    Object.assign(host, { runs: [], overlays: [] });
    await close("p2");
    assert.deepEqual([host.runs, host.overlays], [[{ name: "pane.close", args: { pane: "p2" } }], []], way);
  }
});
