// The Markdown viewer's Source view: the document as it was written. tools/test.sh mods/herdr-desk/desk98/document.test.js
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

test("Source shows any document in a fence longer than its own, and follows the file", async () => {
  // More inline code than one call takes arguments: Herdr's JavaScript stops at 65,535, Node's a little later.
  const text = "`a` ".repeat(150_000) + "````";
  host.files.set(FILE, text);
  host.props = { part: "desk98", role: "viewer" };
  const view = new Desk();
  view.init(host.props, host.cx);
  const draw = async () => { view.render(host.cx); await host.advance(1); return view.render(host.cx); };
  node(await draw(), "dv-source~btn").attrs.on_click({}, host.cx);
  assert.ok(texts(await draw()).includes(`\`\`\`\`\`\n${text}\n\`\`\`\`\``));
  host.files.set(FILE, "changed");
  await host.advance(4000);
  assert.ok(texts(await draw()).includes("```\nchanged\n```"));
  await view.close(host.cx);
  await flush();
});
