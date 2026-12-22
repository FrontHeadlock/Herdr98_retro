// The Git tab's diff window with a file open in it: the file's lines one under the other, numbered, the changed
// words marked, and Next on to the other changed file. Loads the real mod on the test host.
// tools/test.sh mods/herdr-tools/git/viewer.test.js
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Host, flush, node, texts } from "../../../tools/test-support/host-harness.js";
import { loadMods, newSession, openPanel } from "../../../tools/test-support/panels.js";

const ROOT = "/home/user-1/work", SHA = "a".repeat(40);
const PATCH = [
  "diff --git a/src/a.js b/src/a.js", "--- a/src/a.js", "+++ b/src/a.js", "@@ -1,3 +1,3 @@ function start() {",
  " const kept = 1;", "-const total = add(1, 2);", "+const total = add(1, 3);", " return total;", "",
].join("\n");
const said = (stdout) => ({ code: 0, stdout, stderr: "" });
function git(args) {
  const a = ` ${args.join(" ")} `;
  if (a.includes(" status ")) return said(["## main", " M src/a.js", " M src/b.js", ""].join("\0"));
  if (a.includes(" rev-parse ")) return said(`${SHA}\n`);
  if (a.includes(" --numstat ")) return said("1\t1\tsrc/a.js\0" + "4\t0\tsrc/b.js\0");
  return said(a.includes(" diff ") ? PATCH : "");
}

const host = new Host();
let mods;
before(async () => { mods = await loadMods(host); });
after(() => host.restoreGlobals());

// Opens the window on a file, as a click on it in the Git tab does, and lets git answer.
async function open(path) {
  newSession(host, { tab: "git" });
  (function show(n) { if (n.id === "git-diff") delete n.hidden; n.children?.forEach(show); })(host.layout);
  host.shared.set("desk-git.open", { root: ROOT, on: null, path, n: 1 });
  const view = await openPanel(host, mods, { mod: "herdr-tools", props: { part: "git", role: "diff" } });
  for (let i = 0; i < 6; i++) {
    await host.advance(500);
    for (const c of host.calls.filter((x) => !x.settled)) c.settle(git(c.raw.args));
    await flush();
  }
  return view;
}

// Every element of a tree that has this background.
function filled(tree, color) {
  if (!tree || typeof tree !== "object") return [];
  return [...(tree.attrs?.bg === color ? [tree] : []), ...(tree.elements ?? []).flatMap((el) => filled(el, color))];
}

test("a changed file shows its lines, numbered, with the changed words marked", async () => {
  const view = await open("src/a.js");
  const tree = view.render(host.cx), shown = texts(tree);
  assert.ok(shown.includes("a.js - Git Diff"), shown.join(" | "));
  assert.ok(shown.includes("@@ -1 +1 @@ function start() {"), shown.join(" | "));
  const all = shown.join("");
  for (const line of ["const kept = 1;", "const total = add(1, 2);", "const total = add(1, 3);", "return total;"]) assert.ok(all.includes(line), line);
  assert.deepEqual(filled(tree, "#ff9f9f").map((el) => texts(el).join("")), ["2"]);
  assert.deepEqual(filled(tree, "#9ee89e").map((el) => texts(el).join("")), ["3"]);
  assert.ok(shown.includes("+1 -1") && shown.includes("0 / 2 viewed"), shown.join(" | "));
});

test("Next opens the changed file after it", async () => {
  const view = await open("src/a.js");
  node(view.render(host.cx), "gd-next~btn").attrs.on_click({}, host.cx);
  assert.equal(host.shared.get("desk-git.open").path, "src/b.js");
});
