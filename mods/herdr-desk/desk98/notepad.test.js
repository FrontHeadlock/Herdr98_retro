// Notepad and the person's files: what is written where, and when it asks first.
// tools/test.sh mods/herdr-desk/desk98/notepad.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, HOME, loadDefault, flush } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let Desk, pad;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(async () => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [] }];
  host.shared.set("desk98.notepad", "open");
  host.props = { part: "desk98", role: "notepad" };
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
