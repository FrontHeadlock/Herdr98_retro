// What Pull and Apply choices do to the source repository when both sides changed the same files. The panel's real
// scripts on real repositories in a temporary folder; skillshare itself is a stand-in that only reports the conflict.
// tools/test.sh mods/herdr-tools/skills/operations.test.mjs
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { operate } from "./operations.js";

const STOPPED = { code: 1, stdout: "", stderr: "both changed a.md and b.md; the merge was undone" };
const FINE = { code: 0, stdout: "{}", stderr: "" };
const CHOICES = { "a.md": "local", "b.md": "remote" };
let top, source;

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const read = (file) => readFileSync(join(source, file), "utf8");
const write = (file, text) => writeFileSync(join(source, file), text);
const mergeUnderWay = () => existsSync(join(source, ".git", "MERGE_HEAD"));

function commit(cwd, files, subject) {
  for (const [file, text] of Object.entries(files)) writeFileSync(join(cwd, file), text);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", subject);
}
function clone(name) {
  const dir = join(top, name);
  git(top, "clone", "-q", join(top, "remote.git"), dir);
  for (const [key, value] of [["user.name", "Test Person"], ["user.email", "test@example.invalid"], ["commit.gpgsign", "false"]]) git(dir, "config", key, value);
  return dir;
}

beforeEach(() => {
  top = mkdtempSync(join(tmpdir(), "herdr98-skills-"));
  git(top, "init", "-q", "--bare", "-b", "main", "remote.git");
  source = clone("source");
  git(source, "checkout", "-q", "-B", "main");
  commit(source, { "a.md": "a\n", "b.md": "b\n", "c.md": "c\n" }, "first");
  git(source, "push", "-q", "-u", "origin", "main");
  const other = clone("other");
  commit(other, { "a.md": "a, remote\n", "b.md": "b, remote\n", "new.md": "new\n" }, "remote");
  git(other, "push", "-q");
  commit(source, { "a.md": "a, local\n", "b.md": "b, local\n" }, "local");
  git(source, "fetch", "-q");
});
afterEach(() => rmSync(top, { recursive: true, force: true }));

const io = {
  sh: (script, args) => new Promise((done) => {
    execFile("sh", ["-c", script, "skillshare-panel", ...args], (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr }));
  }),
  job: async ([command]) => (command === "pull" ? STOPPED : FINE),
  step() {},
};
const pull = () => operate({ op: "pull", repo: source }, io);
const applyChoices = (choices = CHOICES) => operate({ op: "resolve", repo: source, choices, push: false }, io);

test("a pull that both sides stop asks about each file and leaves the source as it was", async () => {
  const { conflict } = await pull();
  assert.deepEqual(conflict.files, ["a.md", "b.md"]);
  const { local, remote } = conflict.previews["a.md"];
  assert.deepEqual([local.lines[0].text, remote.lines[0].text], ["a, local", "a, remote"]);
  assert.deepEqual([read("a.md"), git(source, "status", "--porcelain"), mergeUnderWay()], ["a, local\n", "", false]);
});

test("the choices are applied: each file from the side picked, the rest merged, both histories kept", async () => {
  assert.equal((await applyChoices()).kind, "done");
  assert.deepEqual([read("a.md"), read("b.md"), read("new.md")], ["a, local\n", "b, remote\n", "new\n"]);
  assert.equal(git(source, "rev-list", "--parents", "-n", "1", "HEAD").split(" ").length, 3, "a merge of two commits");
  assert.equal(git(source, "status", "--porcelain"), "");
});

test("an uncommitted edit to a file that is not in conflict does not stop it, and is kept", async () => {
  write("c.md", "c, not committed\n");
  assert.equal((await applyChoices()).kind, "done");
  assert.deepEqual([read("a.md"), read("c.md")], ["a, local\n", "c, not committed\n"]);
});

test("an uncommitted edit to a file in conflict stops Apply choices before it starts, and is kept", async () => {
  write("a.md", "a, not committed\n");
  const result = await applyChoices();
  assert.deepEqual([result.kind, read("a.md"), mergeUnderWay()], ["error", "a, not committed\n", false]);
  assert.match(result.text, /Commit your changes/);
  assert.equal("conflict" in result, false, "the panel still offers the choices for another try");
});

test("a merge someone is resolving by hand is left alone, by Apply choices and by Pull", async () => {
  assert.throws(() => git(source, "merge", "origin/main"));
  write("a.md", "a, by hand\n");
  const applied = await applyChoices();
  assert.deepEqual([applied.kind, read("a.md"), mergeUnderWay()], ["error", "a, by hand\n", true]);
  assert.match(applied.text, /A merge is under way/);
  assert.deepEqual([(await pull()).kind, read("a.md"), mergeUnderWay()], ["error", "a, by hand\n", true]);
});

test("a choice for a file that is no longer in conflict does not touch that file", async () => {
  commit(source, { "b.md": "b, remote\n" }, "take b.md from the remote by hand");
  write("b.md", "b, not committed\n");
  assert.equal((await applyChoices()).kind, "done");
  assert.deepEqual([read("a.md"), read("b.md")], ["a, local\n", "b, not committed\n"]);
});

test("choices for a merge that was finished in a terminal since then change nothing", async () => {
  git(source, "merge", "-q", "-X", "ours", "origin/main");
  const head = git(source, "rev-parse", "HEAD");
  write("a.md", "a, not committed\n");
  const result = await applyChoices();
  assert.deepEqual([result.kind, read("a.md"), git(source, "rev-parse", "HEAD")], ["error", "a, not committed\n", head]);
  assert.match(result.text, /pull again/);
});
