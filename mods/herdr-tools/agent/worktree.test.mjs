import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { slug, treePath, branchFor, treesRoot, parseTrees, worktrees } from "./worktree.js";

const exec = (cmd, args, o = {}) => new Promise((resolve) =>
  execFile(cmd, args, { cwd: o.cwd, timeout: o.timeout, encoding: "utf8" }, (err, stdout, stderr) =>
    resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr })));
const wt = worktrees(exec);
const sh = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });

function repo() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "desk-agent-"))), dir = join(base, "app");
  mkdirSync(join(dir, "src"), { recursive: true });
  sh(dir, "init", "-q", "-b", "main");
  sh(dir, "config", "user.name", "Test"); sh(dir, "config", "user.email", "test@example.com"); sh(dir, "config", "commit.gpgsign", "false");
  writeFileSync(join(dir, "src", "a.txt"), "one\n");
  sh(dir, "add", "-A"); sh(dir, "commit", "-q", "-m", "first");
  return { base, dir, trees: join(base, "trees") };
}

test("slug, treePath, branchFor", () => {
  assert.equal(slug("feature/login fix"), "feature-login-fix");
  assert.equal(slug("한글-브랜치"), "한글-브랜치");
  assert.match(slug("///"), /^branch-[0-9a-f]{8}$/);
  assert.equal(treePath("/w/", "app", "fix/a"), "/w/app/fix-a");
  assert.equal(branchFor(" fix-login ", "claude", false), "fix-login");
  assert.equal(branchFor("fix-login", "codex", true), "fix-login-codex");
  assert.equal(branchFor("  ", "codex", true), "");
});

test("treesRoot: the default, a setting, and a bad one", () => {
  assert.equal(treesRoot(null, "/Users/me"), "/Users/me/.herdr/worktrees");
  assert.equal(treesRoot('{"worktrees":{"directory":"~/wt/"}}', "/Users/me/"), "/Users/me/wt");
  assert.equal(treesRoot('{"worktrees":{"directory":"/data/wt"}}', "/Users/me"), "/data/wt");
  assert.equal(treesRoot("not json", "/Users/me"), "/Users/me/.herdr/worktrees");
  assert.throws(() => treesRoot('{"worktrees":{"directory":"wt"}}', "/Users/me"), /full path/);
});

test("parseTrees", () => {
  const t = parseTrees("worktree /a\nHEAD 1\nbranch refs/heads/main\n\nworktree /b\nHEAD 2\ndetached\n\nworktree /c\nbare\n");
  assert.deepEqual(t, [{ path: "/a", branch: "main" }, { path: "/b", branch: null }, { path: "/c", branch: null }]);
});

test("repoOf: from a subfolder, from a linked worktree, and outside git", async () => {
  const r = repo();
  assert.deepEqual(await wt.repoOf(join(r.dir, "src"), null), { top: r.dir, main: r.dir, name: "app" });
  const made = await wt.add({ top: r.dir }, null, "side", join(r.trees, "app", "side"), false);
  assert.deepEqual(await wt.repoOf(made.path, null), { top: made.path, main: r.dir, name: "app" });
  assert.equal(await wt.repoOf(r.base, null), null);
  assert.equal(await wt.repoOf(join(r.base, "missing"), null), null);
  rmSync(r.base, { recursive: true, force: true });
});

test("check then add: a new branch from HEAD, in its own folder", async () => {
  const r = repo(), me = await wt.repoOf(r.dir, null), path = treePath(r.trees, me.name, "fix/login");
  assert.deepEqual(await wt.check(me, null, "fix/login", path), { exists: false, from: null });
  assert.equal(existsSync(path), false, "check changes nothing");
  await wt.add(me, null, "fix/login", path, false);
  assert.equal(sh(path, "rev-parse", "--abbrev-ref", "HEAD").trim(), "fix/login");
  assert.equal(sh(path, "rev-parse", "HEAD"), sh(r.dir, "rev-parse", "HEAD"));
  assert.equal(sh(r.dir, "rev-parse", "--abbrev-ref", "HEAD").trim(), "main", "the folder it started from is left alone");
  assert.equal(sh(r.dir, "status", "--porcelain"), "");
  rmSync(r.base, { recursive: true, force: true });
});

test("check refuses: no name, a bad name, a branch in use, a folder in the way", async () => {
  const r = repo(), me = await wt.repoOf(r.dir, null);
  await assert.rejects(wt.check(me, null, "", join(r.trees, "x")), /Type a branch name/);
  await assert.rejects(wt.check(me, null, "-b", join(r.trees, "x")), /not a branch name/);
  await assert.rejects(wt.check(me, null, "a..b", join(r.trees, "x")), /not a branch name git accepts/);
  await assert.rejects(wt.check(me, null, "main", join(r.trees, "x")), /already checked out in/);
  mkdirSync(join(r.trees, "app", "taken"), { recursive: true });
  await assert.rejects(wt.check(me, null, "taken", join(r.trees, "app", "taken")), /already is something at/);
  assert.equal(sh(r.dir, "branch", "--list").trim(), "* main", "nothing was made");
  rmSync(r.base, { recursive: true, force: true });
});

test("a branch that exists and is checked out nowhere is checked out as it is", async () => {
  const r = repo(), me = await wt.repoOf(r.dir, null);
  sh(r.dir, "branch", "old");
  writeFileSync(join(r.dir, "src", "a.txt"), "two\n"); sh(r.dir, "commit", "-q", "-am", "second");
  const path = treePath(r.trees, me.name, "old");
  assert.deepEqual(await wt.check(me, null, "old", path), { exists: true, from: null });
  await wt.add(me, null, "old", path, true);
  assert.equal(sh(path, "rev-parse", "HEAD"), sh(r.dir, "rev-parse", "old"));
  assert.notEqual(sh(path, "rev-parse", "HEAD"), sh(r.dir, "rev-parse", "HEAD"));
  rmSync(r.base, { recursive: true, force: true });
});

test("add reports what git said when it fails, and refuses a path that is not full", async () => {
  const r = repo(), me = await wt.repoOf(r.dir, null);
  await assert.rejects(wt.add(me, null, "main", join(r.trees, "app", "main"), true), (e) => e.message.length > 0);
  await assert.rejects(wt.add(me, null, "x", "relative/x", false), /full path/);
  await assert.rejects(wt.add(me, null, "-x", join(r.trees, "x"), false), /branch name/);
  rmSync(r.base, { recursive: true, force: true });
});

// ---- found in review, 2026-12-19
import { chmodSync } from "node:fs";

test("check: a name that differs from a branch only in capitals is refused", async () => {
  const r = repo();
  try {
    const top = await wt.repoOf(r.dir, null);
    await assert.rejects(wt.check(top, null, "Main", join(r.trees, "app", "Main")), /already checked out/);
    sh(r.dir, "branch", "Topic");
    await assert.rejects(wt.check(top, null, "topic", join(r.trees, "app", "topic")), /There is a branch Topic/);
    assert.deepEqual(await wt.check(top, null, "Topic", join(r.trees, "app", "Topic")), { exists: true, from: null });
    assert.equal(sh(r.dir, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).length, 1);
  } finally { rmSync(r.base, { recursive: true, force: true }); }
});

test("a branch only a remote has: the worktree starts from the remote's, and tracks it", async () => {
  const r = repo();
  try {
    const origin = join(r.base, "origin.git");
    sh(r.base, "init", "-q", "--bare", origin); sh(r.dir, "remote", "add", "origin", origin);
    sh(r.dir, "checkout", "-q", "-b", "feature-x"); writeFileSync(join(r.dir, "f.txt"), "f\n"); sh(r.dir, "add", "-A"); sh(r.dir, "commit", "-q", "-m", "theirs");
    const tip = sh(r.dir, "rev-parse", "HEAD").trim();
    sh(r.dir, "push", "-q", "origin", "feature-x"); sh(r.dir, "checkout", "-q", "main"); sh(r.dir, "branch", "-D", "feature-x");
    const top = await wt.repoOf(r.dir, null), path = join(r.trees, "app", "feature-x");
    const c = await wt.check(top, null, "feature-x", path);
    assert.deepEqual(c, { exists: false, from: "origin/feature-x" });
    const made = await wt.add(top, null, "feature-x", path, c.exists, c.from);
    assert.deepEqual([made.path, made.warned], [path, ""]);
    assert.equal(sh(path, "rev-parse", "HEAD").trim(), tip);
    assert.equal(sh(path, "rev-parse", "--abbrev-ref", "@{upstream}").trim(), "origin/feature-x");
  } finally { rmSync(r.base, { recursive: true, force: true }); }
});

test("add: a worktree that git made before a hook failed is the worktree, with what git said", async () => {
  const r = repo();
  try {
    mkdirSync(join(r.dir, ".git", "hooks"), { recursive: true });
    writeFileSync(join(r.dir, ".git", "hooks", "post-checkout"), "#!/bin/sh\necho hook says no >&2\nexit 1\n"); chmodSync(join(r.dir, ".git", "hooks", "post-checkout"), 0o755);
    const top = await wt.repoOf(r.dir, null), path = join(r.trees, "app", "hooked");
    const c = await wt.check(top, null, "hooked", path);
    const made = await wt.add(top, null, "hooked", path, c.exists, c.from);
    assert.equal(made.path, path);
    assert.match(made.warned, /hook says no/);
    assert.equal(existsSync(join(path, "src", "a.txt")), true);
    // a failure that leaves nothing is still a failure
    await assert.rejects(wt.add(top, null, "bad name", join(r.trees, "app", "bad"), false, null));
  } finally { rmSync(r.base, { recursive: true, force: true }); }
});
