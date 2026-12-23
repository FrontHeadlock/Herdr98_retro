// What the taskbar's buttons and menus do. tools/test.sh mods/herdr-desk/desk98/taskbar.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";
import { shippedLayout } from "../../../tools/test-support/panels.js";

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = shippedLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "build", active: true }] }];
});
afterEach(() => host.restoreGlobals());

async function open(props) {
  host.props = props;
  const view = new Desk();
  view.init(props, host.cx);
  await flush();
  return view;
}

test("Close in a tab's right-click menu asks before it ends the tab's programs", async () => {
  const bar = await open({ part: "desk98", role: "taskbar" });
  node(bar.render(host.cx), "tb-t1~btn").attrs["on_mouse_down:right"]({}, host.cx);
  const items = host.overlays.at(-1).props.items, close = items.findIndex((it) => it.label === "&Close");
  const menu = await open({ ...host.overlays.at(-1).props, overlay: host.overlays.length });
  host.runs = [];
  node(menu.render(host.cx), `mi-${close}`).attrs.on_click({}, host.cx);
  await flush();
  assert.deepEqual(host.runs, []);
  assert.deepEqual([host.overlays.at(-1).props.kind, host.overlays.at(-1).props.title], ["confirm", "Close Tab"]);
});

test("Close Tab and Confirm Folder Delete: Enter is No, and only Yes closes", async () => {
  await open({ part: "desk98", role: "taskbar" });
  for (const [command, closes] of [["close_tab", "tab.close"], ["close_space", "space.close"]]) {
    host.deliverCommand(command);
    await flush();
    const question = await open({ ...host.overlays.at(-1).props, overlay: host.overlays.length });
    host.runs = [];
    question.part.role.key({ key: "enter", modifiers: {} }, host.cx);
    assert.deepEqual(host.runs, [], command);
    node(question.render(host.cx), "dlg-b0~btn").attrs.on_click({ click_count: 1 }, host.cx);
    assert.deepEqual(host.runs.map((r) => r.name), [closes]);
  }
});

test("Refresh on the desktop switches to the layout that is shown, a renamed copy too", async () => {
  host.shared.set("layout", "my_copy");
  const desk = await open({ part: "desk98", role: "desktop", columns: 2 });
  node(desk.render(host.cx), "desktop").attrs["on_mouse_down:right"]({}, host.cx);
  const refresh = host.overlays.at(-1).props.items.find((it) => it.label === "&Refresh");
  assert.deepEqual(refresh.act.run, ["layout.switch", { name: "my_copy" }]);
});

test("Large Fonts makes every bar of the layout as tall as what it draws, and Small Fonts puts it back", async () => {
  // The bars: the blocks a column gives a height in px.
  const bars = (n) => (n.children ?? []).flatMap((c) => (n.type === "column" && c.type === "block" && c.size?.px ? [[c.id, c.size.px]] : bars(c)));
  const shipped = bars(host.layout);
  assert.deepEqual(shipped.map(([id]) => id), ["desk-frame", "tool-nav", "taskbar"]);
  const bar = await open({ part: "desk98", role: "taskbar" });
  for (const scale of [2, 1]) {
    host.shared.set("win98.scale", scale);
    bar.render(host.cx);
    await flush();
    assert.deepEqual(bars(host.layout), shipped.map(([id, px]) => [id, px * scale]));
  }
});
