// What the desk's roles do when Herdr closes their block (the mod's close()): the viewer lets its folder watch
// go, Notepad saves the draft it had not written yet. tools/test.sh mods/herdr-desk/desk98/cleanup.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
const README = "/home/user-1/work/README.md";
let Desk;

before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
});
afterEach(() => host.restoreGlobals());

async function open(props) {
  host.props = props;
  const view = new Desk();
  view.init(props, host.cx);
  await flush();
  view.render(host.cx);
  await host.advance(1);
  await flush();
  return view;
}

test("closing the viewer cancels its folder watch and it asks for no other", async () => {
  host.files.set(README, "# Title");
  host.shared.set("desk98.docs", { t1: { path: README, on: null, split: false } });
  const view = await open({ part: "desk98", role: "viewer" });
  assert.deepEqual(host.watchLog, ["/home/user-1/work"], "the file's folder is watched while it is shown");
  await view.close(host.cx);
  await flush();
  assert.deepEqual(host.cancelled, ["/home/user-1/work"]);
  assert.equal(host.watchLog.length, 1, "it asked for the folder again after close");
});

test("closing Notepad saves the last keystrokes, which the 350 ms tick had not written yet", async () => {
  host.shared.set("desk98.notepad", "open");
  host.shared.set("desk98.recovery", { index: 0, wrap: true, tabs: [{ name: "Memo 1", path: "", saved: null, text: "first" }] });
  const view = await open({ part: "desk98", role: "notepad" });
  const input = view.part.role.tabs[0].input;
  input.set_value("first and more");
  input.emit("change", host.cx);
  assert.equal(host.shared.get("desk98.recovery").tabs[0].text, "first", "nothing is written before the tick");
  await view.close(host.cx);
  assert.equal(host.shared.get("desk98.recovery").tabs[0].text, "first and more");
});

test("roles with nothing to clean up close without a word", async () => {
  for (const role of ["taskbar", "desktop", "window", "prefix"]) {
    const view = await open({ part: "desk98", role });
    await view.close(host.cx);
  }
  assert.deepEqual(host.spawnErrors, []);
});

// ---- the draft Notepad keeps in Herdr's shared state (desk98.recovery)

test("a tab that is saved as it stands keeps its text once in the draft, not twice", async () => {
  host.shared.set("desk98.notepad", "open");
  const body = "x".repeat(5000);
  host.shared.set("desk98.recovery", { index: 0, wrap: true, tabs: [{ name: "a.md", path: "/home/user-1/a.md", saved: body, text: body }] });
  const view = await open({ part: "desk98", role: "notepad" });
  const notepad = view.part.role;
  notepad.pending = true;
  await view.close(host.cx);
  const draft = host.shared.get("desk98.recovery");
  assert.ok(JSON.stringify(draft).length < 6000, `${JSON.stringify(draft).length} characters for a 5000 character note`);
  assert.equal(draft.tabs[0].text, body);
  // Opened again from that draft, the tab is still the saved file, not a changed one.
  const again = (await open({ part: "desk98", role: "notepad" })).part.role;
  assert.equal(again.tabs[0].saved, body);
  assert.equal(again.tabs[0].input.value(), body);
});

test("a changed tab keeps both what was saved and what is typed; a draft in the old form still opens", async () => {
  host.shared.set("desk98.notepad", "open");
  host.shared.set("desk98.recovery", { index: 0, wrap: true, tabs: [{ name: "a.md", path: "/home/user-1/a.md", saved: "old", text: "old and new" }, { name: "Memo 2", path: "", saved: null, text: "never saved" }] });
  const view = await open({ part: "desk98", role: "notepad" });
  const notepad = view.part.role;
  assert.deepEqual(notepad.tabs.map((t) => [t.saved, t.input.value()]), [["old", "old and new"], [null, "never saved"]]);
  notepad.pending = true;
  await view.close(host.cx);
  const draft = host.shared.get("desk98.recovery");
  assert.deepEqual(draft.tabs.map((t) => [t.saved, t.text]), [["old", "old and new"], [null, "never saved"]]);
});
