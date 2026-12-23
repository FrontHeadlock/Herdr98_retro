// The Explorer tab on the test host: when python3 cannot run where the files are, and answers that come late.
// tools/test.sh mods/herdr-desk/explorer/main.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts, jsonResult } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
});
afterEach(() => host.restoreGlobals());

const NO_TOOLS = { code: 1, stdout: "", stderr: "xcode-select: note: No developer tools were found, requesting install.\nSee `man xcode-select` for more details.\n" };
const pending = (command = "/usr/bin/python3") => host.calls.filter((c) => !c.settled && c.raw.command === command);
let view;
async function open(answer) {
  host.props = { part: "explorer" };
  view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  view.render(host.cx);
  await host.advance(1);
  await flush();
  assert.equal(pending().length, 1, host.debug());
  pending()[0].settle(answer);
  await flush();
  return texts(view.render(host.cx));
}

test("without python3 the Explorer says what to install, not the last line of xcode-select's note", async () => {
  const words = await open(NO_TOOLS);
  assert.ok(words.includes("Python 3 is not installed"), words.join(" | "));
  assert.ok(words.includes("Install them with: xcode-select --install"));
  assert.ok(!words.some((t) => t.includes("man xcode-select")));
});

test("an error of the script itself is shown in its own words", async () => {
  const words = await open({ code: 1, stdout: "", stderr: "Traceback (most recent call last):\nPermissionError: [Errno 1] Operation not permitted: '/Users/kim/Desktop'\n" });
  assert.ok(words.some((t) => t.includes("Operation not permitted")), words.join(" | "));
  assert.ok(!words.includes("Python 3 is not installed"));
});

test("a folder with nothing in it is not an error", async () => {
  assert.ok((await open(jsonResult([]))).includes("No matches"));
});

test("without python3 a new folder in the terminal does not ask for it again: Refresh does", async () => {
  await open(NO_TOOLS); // macOS offered to install it
  const at = async (cwd) => { host.focused = { tab: "t1", pane: "p1", cwd }; view.render(host.cx); await host.advance(1); return texts(view.render(host.cx)); };
  for (const cwd of ["/w/a", "/w/b"]) assert.ok((await at(cwd)).includes("Python 3 is not installed"));
  assert.equal(host.calls.length, 1, host.debug());
  node(view.render(host.cx), "refresh~btn").attrs.on_click({}, host.cx);
  await flush();
  pending()[0].settle(jsonResult([["found.txt", "/w/b/found.txt", "file"]]));
  await flush();
  assert.ok(texts(view.render(host.cx)).includes("found.txt"));
  assert.ok((await at("/w/a")).includes("Press Refresh to read this folder."), "it was opened without python3, and never read");
  await at("/w/c");
  assert.equal(pending().length, 1, "and with python3 there, a new folder is read by itself again");
});

test("Address: the last place asked for is the one shown, whatever answers late", async () => {
  await open(jsonResult([["▸ b", "/w/b", "dir"]]));
  const [s] = view.part.places.values();
  const go = async (typed) => { s.address.set_value(typed); s.address.emit("submit", host.cx); await flush(); return pending("/bin/sh").at(-1); };
  const answer = async (call, path) => { call.settle({ code: 0, stdout: `d\n${path}\n`, stderr: "" }); await flush(); };
  const [first, second] = [await go("one"), await go("two")];
  await answer(first, "/w/one");
  await answer(second, "/w/two");
  assert.equal(s.dir, "/w/two");
  const late = await go("three");
  node(view.render(host.cx), "home~btn").attrs.on_click({}, host.cx);
  const home = s.dir;
  await answer(late, "/w/three");
  assert.deepEqual([s.dir, home !== "/w/two"], [home, true]);
});
