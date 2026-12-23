// Notepad and the person's files: what is written where, and when it asks first.
// tools/test.sh mods/herdr-desk/desk98/notepad.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, HOME, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let Desk, pad;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(async () => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [] }];
  host.shared.set("desk98.notepad", "open");
  host.props = { part: "desk98", role: "notepad", overlay: 1 };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  pad = view.part.role;
});
afterEach(() => host.restoreGlobals());

async function settled() {
  for (let i = 0; i < 6; i++) {
    for (const call of host.calls.filter((c) => !c.settled)) call.settle({ code: 0, stdout: "", stderr: "" });
    await host.advance(5);
    await flush();
  }
}
const type = (text) => pad.tab().input.set_value(text);
const command = (name) => { pad.command(name, host.cx); return settled(); };
/** OK in the dialog, with `text` in its box. */
const ok = (text) => { if (text !== undefined) pad.entry.set_value(text); pad.accept(host.cx); return settled(); };

test("Save asks for a place the first time, then writes there", async () => {
  type("one");
  await command("save");
  assert.equal(pad.dialog.kind, "save");
  await ok("/tmp/a.md");
  assert.equal(host.files.get("/tmp/a.md"), "one");
  type("two");
  await command("save");
  assert.equal(host.files.get("/tmp/a.md"), "two");
  assert.equal(pad.dialog, null);
});

test("Save As over a file that is there asks first", async () => {
  host.files.set("/tmp/a.md", "theirs");
  type("mine");
  await command("as");
  await ok("/tmp/a.md");
  assert.equal(pad.dialog.kind, "replace");
  assert.equal(host.files.get("/tmp/a.md"), "theirs");
  await ok();
  assert.equal(host.files.get("/tmp/a.md"), "mine");
});

test("a file that something else changed is not written over, and the text stays", async () => {
  host.files.set("/tmp/a.md", "as it was");
  await command("open");
  await ok("/tmp/a.md");
  type("mine");
  host.files.set("/tmp/a.md", "changed elsewhere");
  await command("save");
  assert.equal(host.files.get("/tmp/a.md"), "changed elsewhere");
  assert.equal(pad.dialog.kind, "error");
  assert.equal(pad.tab().input.value(), "mine");
  assert.equal(pad.busy, false);
});

test("closing with unsaved text asks; Save All saves it and then closes", async () => {
  type("text");
  await command("exit");
  assert.equal(pad.dialog.kind, "warning");
  assert.equal(host.shared.get("desk98.notepad"), "open");
  pad.save(host.cx, "all", true); // the dialog's Save All
  await settled();
  await ok("/tmp/a.txt");
  assert.equal(host.files.get("/tmp/a.txt"), "text");
  assert.equal(host.shared.get("desk98.notepad"), null);
});

test("Quick Save makes a new note each time", async () => {
  for (const text of ["first", "second"]) {
    type(text);
    await command("quick");
  }
  assert.deepEqual(host.writes.map((w) => w.text), ["first", "second"]);
  const paths = host.writes.map((w) => w.path);
  assert.notEqual(paths[0], paths[1]);
  for (const path of paths) assert.ok(path.startsWith(`${HOME}/Desktop/docs/Notepad/`), path);
});

test("only an absolute .md or .txt path is taken", async () => {
  type("text");
  await command("save");
  for (const path of ["notes.md", "/etc/hosts"]) {
    await ok(path);
    assert.match(pad.error, /absolute/);
  }
  assert.equal(host.writes.length, 0);
});

test("Find goes on from the caret, then from the top, and says when there is nothing", async () => {
  type("ab ab");
  for (const start of [0, 3, 0]) {
    await command("find");
    await ok("ab");
    assert.equal(pad.tab().input.selected_range().start, start);
  }
  await command("find");
  await ok("zz");
  assert.equal(pad.error, "Text not found");
});

test("a tab that is dragged while another comes to the front takes no tab's place", async () => {
  for (const text of ["A", "B", "C"]) { type(text); if (text !== "C") await command("new"); }
  const tab = (i) => node(pad.render(host.cx), `tab${pad.tabs[i].id}`).attrs, order = () => pad.tabs.map((t) => t.input.value()).join("");
  tab(0)["on_mouse_down:left"]({ click_count: 1 }, host.cx);
  await command("next"); // Ctrl+Tab, the button still down
  tab(2).on_mouse_move({ pressed_button: "left" }, host.cx);
  assert.deepEqual([order(), pad.tab().input.value()], ["BCA", "A"]);
  tab(0).on_mouse_move({ pressed_button: null }, host.cx);
  assert.equal(order(), "BCA");
});

test("the draft is written as one types, a very big one less often", async () => {
  let writes = 0;
  const set = host.shared.set;
  host.shared.set = function (key, value) { writes += key === "desk98.recovery"; return set.call(this, key, value); };
  const tenSeconds = async (text) => {
    type(text);
    await host.advance(10_000); // what the last one still owes
    writes = 0;
    for (let i = 0; i < 20; i++) { pad.tab().input.emit("change", host.cx); await host.advance(500); }
    return writes;
  };
  assert.equal(await tenSeconds("a note"), 20);
  const big = await tenSeconds("x".repeat(500_000));
  assert.ok(big >= 1 && big <= 3, `${big} times`);
  pad.tab().input.emit("change", host.cx);
  pad.cleanup();
  assert.equal(host.shared.get("desk98.recovery").tabs[0].text.length, 500_000, "closing writes it at once");
});

// ---- the window's size and place

const ROOM = { zoom: 1, w: 1440, h: 846 }, px = (n) => n;
/** Notepad in the window the taskbar opened last. far: the drag (desk98.drag) it is opened for. */
async function opened(far) {
  if (far) host.shared.set("desk98.drag", far);
  host.props = { part: "desk98", role: "notepad", overlay: host.overlays.length || 1 };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  return view.part.role;
}
/** The taskbar, drawn once: it opens Notepad's window. */
async function taskbar() {
  host.props = { part: "desk98", role: "taskbar" };
  const bar = new Desk();
  bar.init(host.props, host.cx);
  await flush();
  bar.render(host.cx);
  return bar;
}
const windows = () => host.overlays.filter((o) => o.props?.role === "notepad");
const grip = (side) => node(pad.render(host.cx), `grip-${side}`)?.attrs["on_mouse_down:left"];

test("a left or top edge follows the pointer: the window opens again from the corner of Herdr's window, then where it ended up", async () => {
  host.shared.set("desk98.size", { w: 550, h: 365 });
  host.shared.set("desk98.place", { x: 600, y: 300 });
  const bar = await taskbar();
  pad = await opened();
  // The bottom left corner is pressed: the drag is handed to the window the taskbar opens for it.
  grip("sw")({ position: { x: 600, y: 665 } }, host.cx);
  assert.deepEqual(host.shared.get("desk98.drag"), { w: 550, h: 365, x: 600, y: 665, side: "sw", px: 600, py: 300 });
  bar.render(host.cx);
  assert.deepEqual(windows().map((o) => o.at), [{ x: 600, y: 300 }, { x: 0, y: 0 }]);
  assert.deepEqual(host.closedOverlays, [1]);

  // That window draws itself where the first one was, and its corner goes 100 px left and 50 px down with the pointer.
  const far = await opened();
  assert.deepEqual(far.spot, { x: 600, y: 300 });
  far.resize(px, ROOM, { x: 500, y: 715 }, host.cx);
  assert.deepEqual(far.box, { w: 650, h: 415 });
  assert.deepEqual(far.spot, { x: 500, y: 300 });
  const drawn = far.render(host.cx);
  assert.deepEqual([drawn.attrs.pl, drawn.attrs.pt], [500, 300]);

  // Let go: the size and the place are kept, and the taskbar opens the window there.
  far.drop();
  assert.deepEqual(host.shared.get("desk98.size"), { w: 650, h: 415 });
  assert.deepEqual(host.shared.get("desk98.place"), { x: 500, y: 300 });
  assert.equal(host.shared.get("desk98.drag"), null);
  bar.render(host.cx);
  assert.deepEqual(windows().at(-1).at, { x: 500, y: 300 });
  assert.ok(windows().every((o) => !o.key), "no key: Herdr would put a keyed window back where it was dropped");
  assert.deepEqual(host.closedOverlays, [1, 2]);
  assert.equal(host.shared.get("desk98.move"), null);
});

test("what the window shows goes on in the one that opens for a drag: the tabs, the caret, the bar that is off", async () => {
  host.shared.set("desk98.place", { x: 600, y: 300 });
  const bar = await taskbar();
  pad = await opened();
  type("one two three");
  await command("new");
  type("four five");
  await command("status");
  await host.advance(400); // the draft is written as one types
  pad.tab().input.set_selected_range({ start: 4, end: 4 }); // then a click further back, which changes no text
  grip("w")({ position: { x: 600, y: 400 } }, host.cx);
  bar.render(host.cx);
  const next = await opened();
  assert.deepEqual(next.tabs.map((t) => t.input.value()), ["one two three", "four five"]);
  assert.deepEqual([next.index, next.tab().input.selected_range(), next.status], [1, { start: 4, end: 4 }, false]);
});

test("a dialog and a save hold back the left and top edges, whose new window they would not outlive", async () => {
  const sides = () => ["n", "s", "e", "w", "nw", "se", "ne", "sw"].filter(grip);
  assert.equal(sides().length, 8);
  await command("as");
  assert.deepEqual(sides(), ["s", "e", "se"]);
  pad.cancel(host.cx);
  pad.busy = true;
  assert.deepEqual(sides(), ["s", "e", "se"]);
});

test("a left or top edge stops at the smallest size and at the edge of Herdr's window", async () => {
  const far = await opened({ w: 550, h: 365, x: 600, y: 300, side: "nw", px: 600, py: 300 });
  // 365 high, 235 at the least: the top edge dragged 300 px down moves 130. The left edge dragged 900 px left moves 600.
  far.resize(px, ROOM, { x: -300, y: 600 }, host.cx);
  assert.deepEqual(far.box, { w: 1150, h: 235 });
  assert.deepEqual(far.spot, { x: 0, y: 430 });
});

test("a size kept from a bigger window is dragged from the size that is drawn", () => {
  pad.box = { w: 2000, h: 365 };
  host.shared.set("desk98.place", { x: 0, y: 300 });
  pad.grab("w", { x: 0, y: 400 });
  assert.equal(host.shared.get("desk98.drag").w, 1440);
});

test("a drag whose release was not seen ends at the next pointer move, where it was", async () => {
  const far = await opened({ w: 550, h: 365, x: 600, y: 665, side: "sw", px: 600, py: 300 });
  far.drop();
  assert.deepEqual(host.shared.get("desk98.place"), { x: 600, y: 300 });
  assert.equal(host.shared.get("desk98.drag"), null);
  assert.equal(host.shared.get("desk98.move"), 1);
});

test("a drag Herdr quit in the middle of is over: Notepad opens where it was left", async () => {
  host.shared.set("desk98.place", { x: 600, y: 300 });
  host.shared.set("desk98.drag", { w: 550, h: 365, x: 600, y: 665, side: "sw", px: 600, py: 300 });
  await taskbar();
  assert.deepEqual(windows()[0].at, { x: 600, y: 300 });
  assert.equal(host.shared.get("desk98.drag"), null);
});

test("a taskbar that starts again opens a Notepad of its own, and the one from before goes without a trace", async () => {
  host.shared.set("desk98.place", { x: 600, y: 300 });
  await taskbar();
  const before = await opened();
  await taskbar();
  const now = await opened();
  now.tab().input.set_value("typed since");
  now.persist();
  for (const each of [now, before, before]) each.render(host.cx);
  before.cleanup();
  assert.deepEqual(host.closedOverlays, [1]);
  assert.equal(host.shared.get("desk98.recovery").tabs[0].text, "typed since");
});

test("only the window that asks is opened again", async () => {
  const bar = await taskbar();
  host.shared.set("desk98.move", 99);
  bar.render(host.cx);
  assert.deepEqual([host.closedOverlays, windows().length], [[], 1]);
});

test("a right or bottom edge follows the pointer in the window as it is", () => {
  pad.box = { w: 550, h: 365 };
  host.shared.set("desk98.place", { x: 600, y: 300 });
  grip("se")({ position: { x: 1150, y: 665 } }, host.cx);
  pad.resize(px, ROOM, { x: 1250, y: 700 }, host.cx);
  assert.deepEqual(pad.box, { w: 650, h: 400 });
  pad.drop();
  assert.deepEqual(host.shared.get("desk98.size"), { w: 650, h: 400 });
  assert.deepEqual(host.shared.get("desk98.place"), { x: 600, y: 300 });
  assert.equal(host.shared.get("desk98.drag"), undefined);
  assert.equal(host.shared.get("desk98.move"), undefined);
});

test("the place Herdr dragged the window to is kept, and one outside Herdr's window opens where its title bar can be reached", async () => {
  pad.keepPlace({ x: 120, y: 80, width: 550, height: 365 });
  assert.deepEqual(host.shared.get("desk98.place"), { x: 120, y: 80 });
  // The test host's window is 1440 x 900.
  for (const [kept, at] of [[{ x: 5000, y: 3000 }, { x: 1320, y: 780 }], [{ x: -700, y: -40 }, { x: 0, y: 0 }]]) {
    host.shared.set("desk98.place", kept);
    await taskbar();
    assert.deepEqual(windows().at(-1).at, at);
  }
});
