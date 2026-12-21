import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as h from "./history.js";
import * as g from "./git.js";
import * as d from "./diff.js";

test("ago and track are short", () => {
  const now = 1_800_000_000;
  assert.equal(h.ago(now - 5, now), "now");
  assert.equal(h.ago(now - 300, now), "5m");
  assert.equal(h.ago(now - 3 * 3600, now), "3h");
  assert.equal(h.ago(now - 2 * 86400, now), "2d");
  assert.equal(h.ago(now - 28 * 86400, now), "4w");
  assert.equal(h.ago(now - 210 * 86400, now), "7mo");
  assert.equal(h.ago(now - 800 * 86400, now), "2y");
  assert.equal(h.ago(0, now), "");
  assert.equal(h.track({ upstream: null }), "local");
  assert.equal(h.track({ upstream: "origin/x", gone: true }), "gone");
  assert.equal(h.track({ upstream: "origin/x", ahead: 1, behind: 2 }, "↑", "↓"), "↑1 ↓2");
  assert.equal(h.track({ upstream: "origin/x", ahead: 0, behind: 0 }), "");
  assert.match(h.stamp(now), /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
});

test("oid accepts full commit ids only", () => {
  assert.equal(h.oid("a".repeat(40)), true);
  assert.equal(h.oid("a".repeat(64)), true);
  assert.equal(h.oid("--output=/tmp/x"), false);
  assert.equal(h.oid("abc1234"), false);
  assert.equal(h.oid("HEAD"), false);
});

test("parseWorktrees reads every kind of checkout", () => {
  const w = h.parseWorktrees("worktree /r\nHEAD " + "a".repeat(40) + "\nbranch refs/heads/main\n\nworktree /w/feat x\nHEAD " + "b".repeat(40) + "\ndetached\nlocked reason\n\nworktree /bare\nbare\n");
  assert.equal(w.length, 3);
  assert.deepEqual([w[0].path, w[0].branch, w[0].detached], ["/r", "main", false]);
  assert.deepEqual([w[1].path, w[1].branch, w[1].detached, w[1].locked], ["/w/feat x", null, true, true]);
  assert.equal(w[2].bare, true);
});

const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "Kim Tester", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "Kim Tester", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env });

test("a real repository: log, a commit's files and diff, branches and worktrees", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "desk-git-hist-")));
  const origin = join(top, "origin.git"), dir = join(top, "work"), wt = join(top, "wt");
  try {
    git(top, "init", "-q", "--bare", "-b", "main", origin);
    git(top, "init", "-q", "-b", "main", dir);
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
    git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", "first commit");
    git(dir, "remote", "add", "origin", origin);
    git(dir, "push", "-q", "-u", "origin", "main");
    git(dir, "tag", "v1");
    writeFileSync(join(dir, "a.txt"), "one\n2\n"); writeFileSync(join(dir, "b.txt"), "new\n");
    git(dir, "add", "-A"); git(dir, "commit", "-q", "-m", "second: 한글 제목 | with pipe");
    git(dir, "branch", "feat/side");
    git(dir, "worktree", "add", "-q", wt, "feat/side");

    const log = h.parseLog(git(dir, ...g.READ, "-c", "log.showSignature=false", "log", "--decorate=full", `--format=${h.LOG_FORMAT}`, "-n", "50", "HEAD", "--"));
    assert.equal(log.length, 2);
    assert.equal(log[0].subject, "second: 한글 제목 | with pipe");
    assert.equal(log[0].author, "Kim Tester");
    assert.deepEqual(log[0].parents, [log[1].sha]);
    assert.deepEqual(log[1].parents, []);
    assert.ok(log[0].at > 1_600_000_000);
    const names = (c) => c.refs.map((r) => `${r.kind}:${r.name}${r.head ? "*" : ""}`).sort();
    assert.deepEqual(names(log[0]), ["branch:feat/side", "branch:main*"]);
    assert.deepEqual(names(log[1]), ["remote:origin/main", "tag:v1"]);

    const ahead = git(dir, ...g.READ, "rev-list", "-n", "500", "@{upstream}..HEAD", "--").split("\n").filter(Boolean);
    assert.deepEqual(ahead, [log[0].sha]);

    // A commit with a parent: two trees. The first commit: --root.
    const files = h.parseNameStatus(git(dir, ...g.READ, "diff-tree", "-r", "-z", "--no-renames", "--name-status", log[1].sha, log[0].sha, "--"));
    assert.deepEqual(files, [{ status: "M", path: "a.txt" }, { status: "A", path: "b.txt" }]);
    const stats = g.parseNumstat(git(dir, ...g.READ, "diff-tree", "-r", "-z", "--no-renames", "--numstat", log[1].sha, log[0].sha, "--"));
    assert.deepEqual(stats["a.txt"], { add: 1, del: 1, binary: false });
    const first = h.parseNameStatus(git(dir, ...g.READ, "diff-tree", "-r", "-z", "--no-renames", "--name-status", "--root", "--no-commit-id", log[1].sha, "--"));
    assert.deepEqual(first, [{ status: "A", path: "a.txt" }]);
    const patch = d.parse(git(dir, ...g.READ, "diff-tree", "-p", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", log[1].sha, log[0].sha, "--", "a.txt"));
    assert.deepEqual(d.counts(patch), { add: 1, del: 1 });
    const rootPatch = d.parse(git(dir, ...g.READ, "diff-tree", "-p", "--root", "--no-commit-id", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", log[1].sha, "--", "a.txt"));
    assert.deepEqual(d.counts(rootPatch), { add: 2, del: 0 });

    const refs = h.parseRefs(git(dir, ...g.READ, "for-each-ref", "--sort=-committerdate", "--count=200", `--format=${h.REF_FORMAT}`, "refs/heads"));
    const by = Object.fromEntries(refs.map((r) => [r.name, r]));
    assert.deepEqual(Object.keys(by).sort(), ["feat/side", "main"]);
    assert.equal(by.main.current, true);
    assert.equal(by.main.upstream, "origin/main");
    assert.deepEqual([by.main.ahead, by.main.behind], [1, 0]);
    assert.equal(by["feat/side"].upstream, null);
    assert.equal(by.main.subject, "second: 한글 제목 | with pipe");
    assert.equal(by.main.sha, log[0].sha);

    // git speaks the person's language, but not in what these parsers read.
    const ko = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...env, LANG: "ko_KR.UTF-8", LC_ALL: "ko_KR.UTF-8", LANGUAGE: "ko" } });
    assert.equal(g.parseStatus(ko(...g.STATUS)).branch.ahead, 1);
    assert.equal(h.parseRefs(ko(...g.READ, "for-each-ref", `--format=${h.REF_FORMAT}`, "refs/heads")).find((r) => r.name === "main").ahead, 1);

    const trees = h.parseWorktrees(git(dir, "worktree", "list", "--porcelain"));
    assert.deepEqual(trees.map((w) => [w.path, w.branch]), [[dir, "main"], [wt, "feat/side"]]);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});
