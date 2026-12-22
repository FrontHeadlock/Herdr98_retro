// The two keys the Office Assistant and the Welcome window tell of: what keys.json runs for them does what they say.
// tools/test.sh mods/herdr-desk/desk98/keys.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const KEYS = JSON.parse(readFileSync(new URL("../../../keys.json", import.meta.url), "utf8"))["layout:Herdr98_retro"];
const host = new Host();
let Desk;

before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(async () => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
  host.props = { part: "desk98", role: "taskbar" };
  new Desk().init(host.props, host.cx);
  await flush();
});
afterEach(() => host.restoreGlobals());

// Herdr hands the taskbar the command a key runs, without the mod's name.
async function press(key) {
  const [, command] = /^herdr-desk\.(.+)$/.exec(KEYS[key] ?? "") ?? [];
  assert.ok(command, `keys.json has no ${key}`);
  host.deliverCommand(command);
  await flush();
}

test("Ctrl+Esc opens the Start menu, and closes it again with the menus opened from it", async () => {
  await press("ctrl-escape");
  const start = host.shared.get("win98.start");
  assert.equal(host.overlays[start - 1].props.start, true, "what opened is the Start menu");
  host.shared.set("win98.menus", [{ id: 7, parents: [start] }, { id: 8, parents: [start, 7] }]);
  await press("ctrl-escape");
  assert.equal(host.shared.get("win98.start"), null);
  assert.deepEqual(host.closedOverlays.toSorted(), [start, 7, 8]);
  await press("ctrl-escape");
  assert.equal(host.overlays.length, 2, "and opens it once more");
});

test("Ctrl+Shift+Esc opens Close Program, where Enter ends nothing: End Task does, on a click", async () => {
  host.terminals = () => [{ address: "t7", name: "claude", state: "running", status: "working", program: { name: "Claude Code" } }];
  await press("ctrl-shift-escape");
  host.props = host.overlays.at(-1).props;
  assert.equal(host.props.kind, "taskman");
  const view = new Desk();
  view.init(host.props, host.cx);
  view.part.role.key({ key: "enter", modifiers: {} }, host.cx);
  assert.deepEqual([host.runs, host.closedOverlays.length], [[], 1]);
  node(view.render(host.cx), "dlg-end~btn").attrs.on_click({}, host.cx);
  assert.deepEqual(host.runs, [{ name: "terminal.kill", args: { terminal: "t7" } }]);
});
