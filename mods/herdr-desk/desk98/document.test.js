// The Markdown viewer: Source shows the document as it was written, and a document that does not answer holds up no
// other. tools/test.sh mods/herdr-desk/desk98/document.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const FILE = "/home/user-1/work/README.md";
const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
  host.shared.set("desk98.docs", { t1: { path: FILE, on: null, split: false } });
});
afterEach(() => host.restoreGlobals());

// The viewer, and a way to draw it with what it has read by then.
function open() {
  host.props = { part: "desk98", role: "viewer" };
  const view = new Desk();
  view.init(host.props, host.cx);
  return { view, draw: async () => { view.render(host.cx); await host.advance(1); return view.render(host.cx); } };
}

test("Source shows any document in a fence longer than its own, and follows the file", async () => {
  // More inline code than one call takes arguments: Herdr's JavaScript stops at 65,535, Node's a little later.
  const text = "`a` ".repeat(150_000) + "````";
  host.files.set(FILE, text);
  const { view, draw } = open();
  node(await draw(), "dv-source~btn").attrs.on_click({}, host.cx);
  assert.ok(texts(await draw()).includes(`\`\`\`\`\`\n${text}\n\`\`\`\`\``));
  host.files.set(FILE, "changed");
  await host.advance(4000);
  assert.ok(texts(await draw()).includes("```\nchanged\n```"));
  await view.close(host.cx);
  await flush();
});

test("a read that does not answer is said, and Refresh asks again", async (t) => {
  const answers = [];
  t.mock.method(host, "readTextFile", () => new Promise((resolve) => { answers.push(resolve); }));
  host.shared.set("desk98.docs", { t1: { path: "/srv/a.md", on: "box", split: false } });
  const { view, draw } = open();
  await draw();
  answers[0]("the first text");
  await flush();
  await host.advance(2500);
  assert.equal(answers.length, 2);
  assert.ok(texts(await draw()).includes("/srv/a.md"), "a read may take a moment");
  await host.advance(20_000);
  assert.equal(answers.length, 2, "one read at a time, however long it takes");
  assert.ok(texts(await draw()).includes("No answer yet: /srv/a.md"));
  node(await draw(), "dv-refresh~btn").attrs.on_click({}, host.cx);
  await flush();
  answers[2]("the new text");
  await flush();
  answers[1]("the old text");
  await host.advance(500);
  const shown = texts(await draw());
  assert.ok(shown.includes("the new text") && shown.includes("/srv/a.md"), shown.join(" | "));
  await view.close(host.cx);
  await flush();
});

test("a document that does not answer holds up only itself", async (t) => {
  let answer;
  t.mock.method(host, "readTextFile", (path) => path === FILE ? "the next one" : new Promise((resolve) => { answer = resolve; }));
  host.shared.set("desk98.docs", { t1: { path: "/srv/asleep.md", on: "box", split: false } });
  const { view, draw } = open();
  assert.ok(texts(await draw()).includes("Loading..."));
  host.shared.set("desk98.docs", { t1: { path: FILE, on: null, split: false } });
  assert.ok(texts(await draw()).includes("the next one"));
  answer("too late");
  await flush();
  assert.ok(texts(await draw()).includes("the next one"), "a late answer does not take its place");
  await view.close(host.cx);
  await flush();
});
