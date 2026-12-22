// Sessions drawn with three Claude Code conversations, a shell and Codex, in tabs the taskbar had called
// "Claude Code", "DOS Prompt" and "Codex". tools/test.sh mods/herdr-desk/sessions/main.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const CLAUDE = { key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false, agent: true, shell: false };
const CODEX = { key: "codex", name: "Codex", icon: "icons/codex.svg", tint: false, agent: true, shell: false };
const ZSH = { key: "shell", name: "zsh", icon: null, tint: false, agent: false, shell: true };
const tab = (id, name, named, active = false) => ({ id, name, named, active, index: Number(id.slice(1)) });
const pane = (n, program, title, more = {}) => ({ pane: `p${n}`, terminal: `t${n}`, tab: `b${n}`, title, name: null, cwd: "/Users/me", status: null, app: null, program, focused: false, ...more });

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset();
  host.installGlobals();
  host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, folder: "/Users/me", tabs: [
    tab("b1", "Claude Code", true), tab("b2", "2", false), tab("b3", "Claude Code", true, true), tab("b4", "DOS Prompt", true), tab("b5", "Codex", true),
  ] }];
  host.panes = () => [
    pane(1, CLAUDE, "로그인 화면 수정 계획", { app: "claude-code", status: "idle" }),
    pane(2, CLAUDE, "Claude Code", { app: "claude-code", status: "idle" }),
    pane(3, CLAUDE, "Fix the login form", { app: "claude-code", status: "working", focused: true }),
    pane(4, ZSH, "me@mac:~"),
    pane(5, CODEX, "Herdr98_retro", { app: "codex", status: "idle", cwd: "/Users/me/Herdr98_retro" }),
  ];
});
afterEach(() => host.restoreGlobals());

async function draw() {
  host.props = { part: "sessions" };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  return view.render(host.cx);
}

test("each agent's row is called by its work, and the rest as before", async () => {
  const tree = await draw(), words = texts(tree);
  const names = ["p1", "p2", "p3", "p4", "p5"].map((id) => texts(node(tree, `ses-${id}`))[0]);
  // The second conversation has no title of its own yet, and its tab has no name: the program's name stays.
  assert.deepEqual(names, ["로그인 화면 수정 계획", "Claude Code", "Fix the login form", "DOS Prompt", "Herdr98_retro"]);
  assert.ok(words.includes("work (5)") && words.includes("5 sessions") && words.includes("1 working"), words.join(" | "));
});

test("the tip has the whole name, whose work it is, and where", async () => {
  const tree = await draw();
  assert.equal(node(tree, "ses-p1").attrs.tooltip, "로그인 화면 수정 계획 - Claude Code - Idle - work \\ Claude Code (/Users/me)");
  assert.equal(node(tree, "ses-p5").attrs.tooltip, "Herdr98_retro - Codex - Idle - work \\ Codex (/Users/me/Herdr98_retro)");
  // Not an agent's work: the tip is as it was.
  assert.equal(node(tree, "ses-p4").attrs.tooltip, "DOS Prompt - Shell - work \\ DOS Prompt (/Users/me)");
});

test("a tab the person named keeps its name over the agent's title", async () => {
  host.spaces[0].tabs[0] = tab("b1", "layout plan", true);
  const tree = await draw();
  assert.equal(texts(node(tree, "ses-p1"))[0], "layout plan");
  assert.equal(node(tree, "ses-p1").attrs.tooltip, "layout plan - Idle - work \\ layout plan (/Users/me)");
});

test("a click on a row still goes to its terminal", async () => {
  const tree = await draw();
  node(tree, "ses-p1").attrs.on_click({}, host.cx);
  assert.deepEqual(host.runs.slice(-3), [
    { name: "space.select", args: { id: "s1" } }, { name: "tab.select", args: { id: "b1" } }, { name: "pane.focus", args: { pane: "p1" } },
  ]);
});

test("a row is one line: its name in a box that cuts it with an ellipsis, then the state's word", async () => {
  const tree = await draw(), row = node(tree, "ses-p1");
  assert.deepEqual(texts(row), ["로그인 화면 수정 계획", "Idle"]);
  // As tall as every other row (no second line), and the label is cut (truncate) inside a box that takes the
  // room left beside the icon (flex_1, min_w 0): that is what makes "..." show.
  assert.ok("h" in row.attrs && !("min_h" in row.attrs));
  const find = (n, ok) => (!n || typeof n !== "object" ? null : ok(n) ? n : (n.elements ?? []).map((c) => find(c, ok)).find(Boolean) ?? null);
  const box = find(row, (n) => "flex_1" in n.attrs && n.attrs.min_w === 0 && n.elements.length === 1 && typeof n.elements[0] === "object" && "truncate" in n.elements[0].attrs);
  assert.ok(box, "the name's box");
  assert.deepEqual(texts(box), ["로그인 화면 수정 계획"]);
  assert.ok("max_w_full" in box.elements[0].attrs);
  const words = texts(tree);
  assert.ok(words.includes("Status") && words.includes("Working") && words.includes("Shell"), words.join(" | "));
});
