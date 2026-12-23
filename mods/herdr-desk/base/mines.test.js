// Mines played on the test host. tools/test.sh mods/herdr-desk/base/mines.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => { host.reset(); host.installGlobals(); host.shared.set("win98.apps", { mines: "open" }); });
afterEach(() => host.restoreGlobals());

test("a right click marks a square, and the clock runs from the first click to the end of the game", async () => {
  host.props = { part: "base", role: "mines" };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  const game = view.part.role, square = (i) => node(view.render(host.cx), `mine-${i}`).attrs;
  square(0)["on_mouse_down:right"]({}, host.cx);
  assert.equal(game.cells[0].mark, 1);
  assert.equal(host.intervals.length, 0);
  square(1).on_click({ click_count: 1 }, host.cx);
  await host.advance(3000);
  assert.deepEqual([game.state, game.seconds, host.intervals.length], ["playing", 3, 1]);
  square(game.cells.findIndex((c) => c.mine && !c.mark)).on_click({ click_count: 1 }, host.cx);
  await host.advance(3000);
  assert.deepEqual([game.state, game.seconds, host.intervals.length], ["lost", 3, 0]);
});
