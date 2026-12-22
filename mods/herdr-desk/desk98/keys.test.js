// The two keys the Office Assistant and the Welcome window tell of: what keys.json runs for them does what they say.
// tools/test.sh mods/herdr-desk/desk98/keys.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush } from "../../../tools/test-support/host-harness.js";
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

test("Ctrl+Esc opens the Start menu, and closes it again", async () => {
  await press("ctrl-escape");
  assert.ok(host.shared.get("win98.start"), "the Start menu is open");
  assert.equal(host.overlays.at(-1).props.start, true, "what opened is the Start menu");
  await press("ctrl-escape");
  assert.equal(host.shared.get("win98.start") ?? null, null);
});

test("Ctrl+Shift+Esc opens Close Program", async () => {
  await press("ctrl-shift-escape");
  assert.equal(host.overlays.at(-1).props.kind, "taskman");
});
