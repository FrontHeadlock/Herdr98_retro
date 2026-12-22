// The Start menu's list of layouts: the one on screen is the one that is marked.
// tools/test.sh mods/herdr-desk/desk98/start.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadModule } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let startItems;

before(async () => { host.installGlobals(); ({ startItems } = await loadModule(fileURLToPath(new URL("./startmenu.js", import.meta.url)), host)); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = { ...deskLayout(), title: "Herdr98_retro" };
  host.layoutNames = ["main", "win98", "Herdr98_retro"];
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
});
afterEach(() => host.restoreGlobals());

function layoutItems() {
  const plain = (s) => s.replace("&", "");
  const settings = startItems([]).find((x) => x.label && plain(x.label) === "Settings");
  return settings.sub.find((x) => plain(x.label) === "Layouts").sub;
}

test("Settings > Layouts marks the layout on screen, not Herdr's own win98", () => {
  assert.deepEqual(layoutItems().map((x) => [x.label, x.radio]), [["main", false], ["Herdr 98", false], ["Herdr98_retro", true]]);
});

test("a copy of the layout under another title is marked by that title", () => {
  host.layout = { ...host.layout, title: "mine" };
  host.layoutNames = ["mine", "Herdr98_retro"];
  assert.deepEqual(layoutItems().map((x) => [x.label, x.radio]), [["mine", true], ["Herdr98_retro", false]]);
});
