// The Git tab: what a click on a commit's file opens, and moving to another repository. Loads the real mod on the
// test host.
// tools/test.sh mods/herdr-tools/git/panel.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
const ROOT = "/home/user-1/repo", SHA = "a".repeat(40), PARENT = "b".repeat(40);
const ANSWERS = [
  ["--show-toplevel", `${ROOT}\n`], [" status ", "## main\0"], ["--verify", `${SHA}\n`], ["--name-status", "M\0src/a.js\0"], ["--numstat", "3\t1\tsrc/a.js\0"],
  [" log ", [SHA, PARENT, "Kim", "1700000000", "", "Fix it"].join("\x1f") + "\x1e\n"],
];
const answer = async () => {
  for (const c of host.calls.filter((x) => !x.settled)) c.settle({ code: 0, stdout: ANSWERS.find(([part]) => ` ${c.raw.args.join(" ")} `.includes(part))?.[1] ?? "", stderr: "" });
  await flush();
};
let Tools;

before(async () => { host.installGlobals(); Tools = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => { host.reset(); host.installGlobals(); });
afterEach(() => host.restoreGlobals());

test("a file of a commit opens as what that commit changed in it", async () => {
  Object.assign(host, { layout: deskLayout("git"), props: { part: "git" }, focused: { pane: "p1", cwd: ROOT }, panes: () => [{ pane: "p1", cwd: ROOT }] });
  host.shared.set("desk-git.view", "history");
  const view = new Tools();
  view.init(host.props, host.cx);
  for (let i = 0; i < 4; i++) { await host.advance(500); await answer(); await answer(); }
  const click = async (id) => { node(view.render(host.cx), id).attrs.on_click({}, host.cx); await flush(); await answer(); await answer(); };
  assert.ok(texts(view.render(host.cx)).includes("1 commit"));
  await click("git-c-0");
  await click("git-cf-0");
  const { n: _when, ...opened } = host.shared.get("desk-git.open");
  assert.deepEqual(opened, { root: ROOT, on: null, path: "src/a.js", commit: { sha: SHA, parent: PARENT, subject: "Fix it" } });
  assert.deepEqual(host.runs.at(-1), { name: "layout.show", args: { id: "git-diff" } });
});

test("a move to another repository while the first is being read: the second is read at once", async () => {
  const OTHER = "/home/user-1/other", at = (cwd) => Object.assign(host, { focused: { pane: "p1", cwd }, panes: () => [{ pane: "p1", cwd }] });
  Object.assign(host, { layout: deskLayout("git"), props: { part: "git" } });
  at(ROOT);
  const view = new Tools();
  view.init(host.props, host.cx);
  await host.advance(500);
  host.calls.at(-1).settle({ code: 0, stdout: `${ROOT}\n`, stderr: "" });
  await flush();
  const [slow] = host.calls.filter((c) => !c.settled); // git status in the first one, still running
  at(OTHER);
  await host.advance(500);
  host.calls.at(-1).settle({ code: 0, stdout: `${OTHER}\n`, stderr: "" });
  await flush();
  slow.settle({ code: 0, stdout: "## main\0", stderr: "" });
  for (let i = 0; i < 3; i++) await answer();
  assert.ok(host.calls.some((c) => c.raw.args.includes("status") && c.raw.options.cwd === OTHER), host.debug());
});
