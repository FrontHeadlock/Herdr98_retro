// The Remove Worktree dialog: what it shows before the folder is deleted, and when Remove is off. Loads the real
// tree.js on the test host; git's answers are written here (what git itself does with them: write.test.mjs).
// tools/test.sh mods/herdr-tools/git/tree.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, node, texts } from "../../../tools/test-support/host-harness.js";

const MAIN = "/home/user-1/app";
const SIDE = "/home/user-1/trees/side";
const host = new Host();
let TreeDialog;

before(async () => {
  host.installGlobals();
  TreeDialog = await loadDefault(fileURLToPath(new URL("./tree.js", import.meta.url)), host);
});
beforeEach(() => {
  host.reset();
  host.installGlobals();
});
afterEach(() => host.restoreGlobals());

const listed = (...trees) => trees.map(([path, branch]) => `worktree ${path}\nHEAD ${"a".repeat(40)}\nbranch refs/heads/${branch}\n\n`).join("");

/** Answers git's calls until none is left: what `git worktree list` and `git status` print. */
async function answer(trees, status) {
  for (let round = 0; round < 8; round++) {
    await flush();
    for (const call of host.calls.filter((c) => !c.settled)) {
      const { args } = call.raw;
      call.settle({ code: 0, stdout: args.includes("list") ? trees : args.includes("status") ? status : "", stderr: "" });
    }
  }
}
async function openRemove(trees, status) {
  const dialog = new TreeDialog();
  dialog.init({ root: MAIN, on: null, kind: "remove", path: SIDE, overlay: "o1" }, host.cx);
  await answer(trees, status);
  return dialog;
}
const removals = () => host.calls.map((c) => c.raw.args).filter((args) => args.includes("remove")).map((args) => args.at(-1));

test("a clean worktree: what git ignores is listed, and Remove deletes that folder and closes the dialog", async () => {
  const trees = listed([MAIN, "main"], [SIDE, "side"]), status = "!! .env\0";
  const dialog = await openRemove(trees, status);
  const drawn = dialog.render(host.cx);
  assert.ok(texts(drawn).includes(".env"), texts(drawn).join(" | "));
  node(drawn, "gdl-ok~btn").attrs.on_click({}, host.cx);
  await answer(trees, status);
  assert.deepEqual([removals(), host.closedOverlays], [[SIDE], ["o1"]]);
});

test("a worktree that holds another one: the dialog names it, and Remove is off", async () => {
  const dialog = await openRemove(listed([MAIN, "main"], [SIDE, "side"], [`${SIDE}/trees/inner`, "inner"]), "!! trees/\0");
  const drawn = dialog.render(host.cx);
  assert.match(texts(drawn).join("\n"), /trees\/inner/);
  assert.equal(node(drawn, "gdl-ok~btn").attrs.on_click, undefined);
});
