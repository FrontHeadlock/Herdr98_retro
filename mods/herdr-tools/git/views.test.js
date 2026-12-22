// The Git tab's Branches view when a part of it cannot be read, and History in another repository. Loads the real
// views.js on the test host.
// tools/test.sh mods/herdr-tools/git/views.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadModule, flush, texts } from "../../../tools/test-support/host-harness.js";

const host = new Host();
const REPO = { on: null, root: "/home/user-1/repo", head: "abc1234", branch: { name: "main", ahead: 0, behind: 0 } };
const REFS = ["*", "main", "", "", "1700000000", "a".repeat(40), "First"].join("\x1f");
let BranchesView, HistoryView;

before(async () => {
  host.installGlobals();
  ({ BranchesView, HistoryView } = await loadModule(fileURLToPath(new URL("./views.js", import.meta.url)), host));
});
beforeEach(() => { host.reset(); host.installGlobals(); });
afterEach(() => host.restoreGlobals());

async function words(worktrees) {
  const view = new BranchesView();
  view.sync(host.cx, REPO, true);
  for (let i = 0; i < 4; i++) {
    await flush();
    for (const c of host.calls.filter((x) => !x.settled)) c.settle(c.raw.args.includes("for-each-ref") ? { code: 0, stdout: `${REFS}\n`, stderr: "" } : worktrees);
  }
  return view.render((n) => n, REPO, { onBranch() {} }).flatMap((p) => texts(p));
}

test("the repository's own checkout is listed as a worktree", async () => {
  const said = await words({ code: 0, stdout: `worktree /home/user-1/repo\nHEAD ${"a".repeat(40)}\nbranch refs/heads/main\n\n`, stderr: "" });
  assert.ok(said.includes("repo"), said.join(" | "));
  assert.ok(!said.includes("The worktrees could not be read."));
});

test("worktrees that could not be read are said so: a repository always has at least one", async () => {
  const said = await words({ code: 128, stdout: "", stderr: "fatal: unable to read" });
  assert.ok(said.includes("main"), "the branches are still shown");
  assert.ok(said.includes("The worktrees could not be read."), said.join(" | "));
});

test("History of a branch does not look for that branch in the next repository", async () => {
  const view = new HistoryView(), other = { ...REPO, root: "/home/user-1/other" };
  const answer = async () => { for (let i = 0; i < 3; i++) { await flush(); for (const c of host.calls.filter((x) => !x.settled)) c.settle({ code: 0, stdout: "", stderr: "" }); } };
  view.show(host.cx, REPO, "try");
  await answer();
  assert.ok(host.calls[0].raw.args.includes("refs/heads/try"));
  host.calls.length = 0;
  view.sync(host.cx, other);
  await answer();
  assert.ok(host.calls[0].raw.args.includes("HEAD"), host.calls[0].raw.args.join(" "));
  // And one that is still being read when the repository changes is not shown there either.
  view.show(host.cx, other, "try");
  view.sync(host.cx, REPO);
  assert.equal(view.branch, null);
});
