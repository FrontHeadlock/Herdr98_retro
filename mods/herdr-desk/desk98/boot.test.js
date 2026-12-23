// The boot screen and its switch (Display Properties > Effects): on by default; off, Herdr starts into the layout
// without the full-screen boot and welcome, and the boot command (herdr-desk.boot) still shows it.
// tools/test.sh mods/herdr-desk/desk98/boot.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let Desk;

before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
});
afterEach(() => host.restoreGlobals());

const bootScreens = () => host.overlays.filter((o) => o.props?.kind === "screen" && o.props?.mode === "boot");
// The taskbar, with Herdr having run for `age` (ps's etime: "00:05" is five seconds, a fresh start).
async function taskbar(age = "00:05") {
  host.props = { part: "desk98", role: "taskbar" };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  for (const c of host.calls.filter((x) => !x.settled && x.raw.command === "sh")) c.settle({ code: 0, stdout: `${age}\n`, stderr: "" });
  await flush();
  return view;
}

test("Herdr just started: the boot screen shows, as it always has", async () => {
  await taskbar();
  assert.equal(bootScreens().length, 1, host.debug());
});

test("with the boot screen switched off, starting Herdr shows none and the half-hour mark is left alone", async () => {
  host.shared.set("win98.bootscreen", "off");
  await taskbar();
  assert.equal(bootScreens().length, 0);
  assert.equal(host.shared.get("win98.boot") ?? null, null, "no boot screen was shown, so none is on record");
  // A reload of the mod half a day later: still none.
  host.now += 12 * 3600 * 1000;
  await taskbar("12:00:05");
  assert.equal(bootScreens().length, 0);
});

test("switched off, the boot command still shows it: that is asked for", async () => {
  host.shared.set("win98.bootscreen", "off");
  const view = await taskbar();
  view.part.role.command("boot");
  assert.equal(bootScreens().length, 1);
});

test("Display Properties > Effects has the switch, on by default, and it turns the boot screen off and on", async () => {
  host.props = { part: "base", role: "dialog", kind: "display", overlay: "o1" };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  view.part.role.page = 1;
  const box = () => node(view.render(host.cx), "check-boot");
  const apply = () => node(view.render(host.cx), "dlg-apply~btn").attrs.on_click(null, host.cx);
  assert.ok(box(), texts(view.render(host.cx)).join(" | "));
  assert.ok(texts(box()).join("").replace("&", "").includes("Show the boot screen when Herdr starts"));
  for (const now of ["off", "on"]) {
    box().attrs.on_click(null, host.cx);
    apply();
    assert.equal(host.shared.get("win98.bootscreen"), now);
  }
});
