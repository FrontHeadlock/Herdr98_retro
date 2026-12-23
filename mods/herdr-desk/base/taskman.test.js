// Close Program ends the terminal that is selected, once the person said Yes, and no other one.
// tools/test.sh mods/herdr-desk/base/taskman.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node } from "../../../tools/test-support/host-harness.js";

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => { host.reset(); host.installGlobals(); list(1, 2, 3, 4); });
afterEach(() => host.restoreGlobals());

function list(...numbers) {
  host.terminals = () => numbers.map((n) => ({ address: `t${n}`, name: `agent ${n}`, state: "running", status: "working", program: null }));
}
async function open(props) {
  host.props = { ...props, part: "base", role: "dialog", overlay: 1 };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  return view;
}
const click = (view, id, count = 1) => node(view.render(host.cx), id).attrs.on_click?.({ click_count: count }, host.cx);
const arrow = (view, key) => view.part.role.key({ key, modifiers: {} }, host.cx);
/** What the questions End Task opened would end on Yes. */
const asked = () => host.overlays.map(({ props }) => [props.kind, props.buttons[0].act.run[1].terminal]);

test("End Task names the terminal and asks; only Yes ends it, and Enter is No", async () => {
  const view = await open({ kind: "taskman" });
  click(view, "task-t3");
  click(view, "dlg-end~btn");
  assert.deepEqual([asked(), host.runs], [[["confirm", "t3"]], []]);
  const [{ props }] = host.overlays;
  assert.match(props.text, /agent 3.*t3/);
  const question = await open(props);
  question.part.role.key({ key: "enter", modifiers: {} }, host.cx);
  assert.deepEqual(host.runs, []);
  click(question, "dlg-b0~btn");
  assert.deepEqual(host.runs, [{ name: "terminal.kill", args: { terminal: "t3" } }]);
});

test("a double click on End Task asks once, about the one terminal, and does not answer", async () => {
  const view = await open({ kind: "taskman" });
  click(view, "task-t3");
  click(view, "dlg-end~btn");
  click(view, "dlg-end~btn", 2);
  assert.deepEqual(asked(), [["confirm", "t3"]]);
  // The question may open under the pointer: the second click is then on its Yes.
  click(await open(host.overlays[0].props), "dlg-b0~btn", 2);
  assert.deepEqual(host.runs, []);
});

test("the selected terminal stays selected when one above it ends", async () => {
  const view = await open({ kind: "taskman" });
  click(view, "task-t2");
  list(2, 3, 4);
  click(view, "dlg-end~btn");
  assert.deepEqual(asked(), [["confirm", "t2"]]);
});

test("when the selected terminal is gone, End Task does nothing until another one is selected", async () => {
  const view = await open({ kind: "taskman" });
  click(view, "task-t3");
  list(1, 2, 4);
  click(view, "dlg-end~btn");
  assert.deepEqual(asked(), []);
  arrow(view, "down");
  arrow(view, "down");
  click(view, "dlg-end~btn");
  assert.deepEqual(asked(), [["confirm", "t2"]]);
});

test("the arrow keys stop at both ends of the list, and an empty list has nothing to end", async () => {
  const view = await open({ kind: "taskman" });
  arrow(view, "up");
  for (let i = 0; i < 6; i++) arrow(view, "down");
  click(view, "dlg-end~btn");
  assert.deepEqual(asked(), [["confirm", "t4"]]);
  list();
  arrow(view, "up");
  click(view, "dlg-end~btn");
  assert.equal(host.overlays.length, 1);
});
