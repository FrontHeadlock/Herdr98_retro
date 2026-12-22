// The dates the desktop writes out: the clock's tooltip and the Date/Time window. Herdr's JavaScript has no Intl,
// so toLocaleDateString(…, { month: "long" }) is "12/22/2026" there. tools/test.sh mods/herdr-desk/desk98/clock.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => { host.reset(); host.installGlobals(); host.layout = deskLayout(); host.now = new Date(2026, 11, 22, 16, 5).getTime(); });
afterEach(() => host.restoreGlobals());

async function draw(props) {
  host.props = props;
  const view = new Desk();
  view.init(props, host.cx);
  await flush();
  return view.render(host.cx);
}

test("the clock's tooltip is the day and the date in words", async () => {
  const tree = await draw({ part: "desk98", role: "taskbar" });
  assert.equal(node(tree, "tray-clock").attrs.tooltip, "Tuesday, December 22, 2026");
});

test("the Date/Time window names the month", async () => {
  const words = texts(await draw({ part: "base", role: "dialog", kind: "datetime", overlay: "o1" }));
  assert.ok(words.includes("December") && words.includes("2026"), words.join(" | "));
});
