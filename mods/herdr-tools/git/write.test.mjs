import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, unlinkSync, chmodSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writer, StagedChanged, Moved } from "./write.js";
import { parseStatus, STATUS, groups, stageOf, commitText, parseIdent, parseStaged } from "./git.js";

// herdr's exec, by hand: { code, stdout, stderr }.
const exec = (cmd, args, o = {}) => new Promise((done) => execFile(cmd, args, { cwd: o.cwd, encoding: "utf8" }, (err, stdout, stderr) => done({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout, stderr })));
const w = writer(exec);
const sh = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
const status = (cwd) => parseStatus(execFileSync("git", STATUS, { cwd, encoding: "utf8" }));
const of = (cwd, path) => { const f = status(cwd).files.find((x) => x.path === path); return f ? stageOf(f) : "clean"; };

function repo(commits = true) {
  const dir = mkdtempSync(join(tmpdir(), "desk-git-w-"));
  sh(dir, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Test Person"], ["user.email", "test@example.invalid"], ["commit.gpgsign", "false"], ["core.hooksPath", ".git/hooks"]]) sh(dir, "config", k, v);
  if (commits) {
    writeFileSync(join(dir, "a.txt"), "one\n"); writeFileSync(join(dir, "gone.txt"), "x\n"); writeFileSync(join(dir, "한글 파일.txt"), "가\n");
    sh(dir, "add", "-A"); sh(dir, "commit", "-q", "-m", "first");
  }
  return dir;
}

test("stageOf, groups, commitText, parseIdent, parseStaged", () => {
  const f = (x, y, o = {}) => ({ x, y, fresh: x === "?", conflict: false, ...o });
  assert.deepEqual([f("M", " "), f(" ", "M"), f("M", "M"), f("?", "?"), f("A", " "), f("U", "U", { conflict: true })].map(stageOf), ["all", "none", "part", "none", "all", "conflict"]);
  const g = groups([{ path: "a", ...f("M", " ") }, { path: "b", ...f(" ", "M") }, { path: "c", ...f("M", "M") }, { path: "d", ...f("U", "U", { conflict: true }) }]);
  assert.deepEqual([g.staged.map((x) => x.path), g.rest.map((x) => x.path)], [["a", "c"], ["b", "c", "d"]]);
  assert.deepEqual(commitText("\n  Fix it  \r\n\r\nWhy:\n- because \n\n"), { text: "  Fix it\n\nWhy:\n- because", subject: "  Fix it", body: "Why:\n- because" });
  assert.equal(commitText(" \n \n").text, "");
  assert.deepEqual(parseIdent("Kim Min <kim@example.invalid> 1700000000 +0900\n"), { name: "Kim Min", email: "kim@example.invalid" });
  assert.equal(parseIdent("fatal: no name"), null);
  const raw = ":100644 100644 " + "a".repeat(40) + " " + "b".repeat(40) + " M\0src/한글.js\0:000000 100644 " + "0".repeat(40) + " " + "c".repeat(40) + " A\0new.txt\0";
  const p = parseStaged(raw);
  assert.deepEqual(p.files, [{ status: "M", path: "src/한글.js" }, { status: "A", path: "new.txt" }]);
  assert.notEqual(p.print, parseStaged(raw.replace("b".repeat(40), "d".repeat(40))).print);
  assert.deepEqual(parseStaged("").files, []);
});

test("stage and unstage: changed, new, deleted and Korean-named files; the files are not touched", async () => {
  const dir = repo();
  try {
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n"); writeFileSync(join(dir, "new file.txt"), "n\n"); unlinkSync(join(dir, "gone.txt")); writeFileSync(join(dir, "한글 파일.txt"), "나\n");
    await w.stage(dir, null, ["a.txt", "new file.txt", "gone.txt", "한글 파일.txt"]);
    assert.deepEqual(["a.txt", "new file.txt", "gone.txt", "한글 파일.txt"].map((p) => of(dir, p)), ["all", "all", "all", "all"]);
    assert.deepEqual((await w.staged(dir, null)).files.map((f) => `${f.status} ${f.path}`).sort(), ["A new file.txt", "D gone.txt", "M a.txt", "M 한글 파일.txt"]);
    writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\n");
    assert.equal(of(dir, "a.txt"), "part");
    await w.unstage(dir, null, ["a.txt", "new file.txt", "gone.txt"], true);
    assert.deepEqual(["a.txt", "new file.txt", "gone.txt", "한글 파일.txt"].map((p) => of(dir, p)), ["none", "none", "none", "all"]);
    assert.equal(execFileSync("cat", [join(dir, "a.txt")], { encoding: "utf8" }), "one\ntwo\nthree\n");
    await w.stageAll(dir, null);
    assert.equal(groups(status(dir).files).rest.length, 0);
    await w.unstageAll(dir, null, true);
    assert.equal(groups(status(dir).files).staged.length, 0);
    assert.equal(status(dir).files.length, 4);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("before the first commit: stage, unstage, commit", async () => {
  const dir = repo(false);
  try {
    writeFileSync(join(dir, "a.txt"), "one\n"); writeFileSync(join(dir, "b.txt"), "two\n");
    await w.stage(dir, null, ["a.txt", "b.txt"]);
    await w.unstage(dir, null, ["b.txt"], false);
    assert.deepEqual([of(dir, "a.txt"), of(dir, "b.txt")], ["all", "none"]);
    await w.unstageAll(dir, null, false);
    assert.equal(of(dir, "a.txt"), "none");
    await w.stage(dir, null, ["a.txt"]);
    const s = await w.staged(dir, null);
    const done = await w.commit(dir, null, "first", s.print);
    assert.match(done.sha, /^[0-9a-f]{40}$/);
    assert.equal(sh(dir, "log", "--format=%s").trim(), "first");
    assert.equal(of(dir, "b.txt"), "none");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("commit takes only what is staged, with the message as typed", async () => {
  const dir = repo();
  try {
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n"); writeFileSync(join(dir, "left.txt"), "not staged\n");
    await w.stage(dir, null, ["a.txt"]);
    const s = await w.staged(dir, null);
    const done = await w.commit(dir, null, "-m looks like a flag: 한글 제목\n\n# not a comment\nbody line\n", s.print);
    assert.equal(sh(dir, "log", "-1", "--format=%B").trim(), "-m looks like a flag: 한글 제목\n\n# not a comment\nbody line");
    assert.equal(sh(dir, "log", "-1", "--format=%an <%ae>").trim(), "Test Person <test@example.invalid>");
    assert.equal(sh(dir, "show", "--name-only", "--format=", "HEAD").trim(), "a.txt");
    assert.equal(sh(dir, "rev-parse", "HEAD").trim(), done.sha);
    assert.equal(of(dir, "left.txt"), "none");
    assert.deepEqual(await w.identity(dir, null), { name: "Test Person", email: "test@example.invalid" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("commit refuses: nothing staged, an empty message, an index that moved, a failing hook", async () => {
  const dir = repo();
  try {
    const head = sh(dir, "rev-parse", "HEAD").trim();
    await assert.rejects(w.commit(dir, null, "x", (await w.staged(dir, null)).print), StagedChanged);
    writeFileSync(join(dir, "a.txt"), "one\ntwo\n");
    await w.stage(dir, null, ["a.txt"]);
    const shown = await w.staged(dir, null);
    await assert.rejects(w.commit(dir, null, "  \n", shown.print), /empty/);
    // Someone (an agent) stages more after the dialog opened: same names would not be enough, the content counts.
    writeFileSync(join(dir, "a.txt"), "one\ntwo\nthree\n");
    await w.stage(dir, null, ["a.txt"]);
    await assert.rejects(w.commit(dir, null, "x", shown.print), (e) => e instanceof StagedChanged && e.staged.files.length === 1 && e.staged.print !== shown.print);
    mkdirSync(join(dir, ".git/hooks"), { recursive: true });
    writeFileSync(join(dir, ".git/hooks/pre-commit"), "#!/bin/sh\necho 'lint: 2 problems' >&2\nexit 1\n"); chmodSync(join(dir, ".git/hooks/pre-commit"), 0o755);
    await assert.rejects(w.commit(dir, null, "x", (await w.staged(dir, null)).print), /lint: 2 problems/);
    assert.equal(sh(dir, "rev-parse", "HEAD").trim(), head);
    assert.equal(of(dir, "a.txt"), "all");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("doing names what is under way", async () => {
  const dir = repo();
  try {
    assert.equal(await w.doing(dir, null), "");
    sh(dir, "checkout", "-q", "-b", "side"); writeFileSync(join(dir, "a.txt"), "side\n"); sh(dir, "commit", "-q", "-am", "side");
    sh(dir, "checkout", "-q", "main"); writeFileSync(join(dir, "a.txt"), "main\n"); sh(dir, "commit", "-q", "-am", "main");
    try { sh(dir, "merge", "-q", "side"); } catch {}
    assert.equal(await w.doing(dir, null), "merge");
    await assert.rejects(w.commit(dir, null, "x"), /A merge is under way/);
    assert.equal(status(dir).files.find((f) => f.path === "a.txt").conflict, true);
    sh(dir, "merge", "--abort");
    try { execFileSync("git", ["rebase", "-q", "side"], { cwd: dir, stdio: "ignore" }); } catch {}
    assert.equal(await w.doing(dir, null), "rebase");
    sh(dir, "rebase", "--abort");
    try { execFileSync("git", ["cherry-pick", "side"], { cwd: dir, stdio: "ignore" }); } catch {}
    assert.equal(await w.doing(dir, null), "cherry-pick");
    sh(dir, "cherry-pick", "--abort");
    // A merge that stopped without conflicts (--no-commit) is refused too, and HEAD stays.
    sh(dir, "checkout", "-q", "-b", "other", "HEAD~1"); writeFileSync(join(dir, "o.txt"), "o\n"); sh(dir, "add", "o.txt"); sh(dir, "commit", "-q", "-m", "other");
    sh(dir, "checkout", "-q", "main");
    const head = sh(dir, "rev-parse", "HEAD").trim();
    sh(dir, "merge", "-q", "--no-commit", "--no-ff", "other");
    await assert.rejects(w.commit(dir, null, "Merge other", (await w.staged(dir, null)).print), /A merge is under way/);
    assert.equal(sh(dir, "rev-parse", "HEAD").trim(), head);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- fetch, pull, push: a bare "origin", this clone, and someone else's clone that pushes to it

function trio() {
  const top = mkdtempSync(join(tmpdir(), "desk-git-r-"));
  const origin = join(top, "origin.git"), me = join(top, "me"), other = join(top, "other");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  const setup = (dir) => { for (const [k, v] of [["user.name", "Test Person"], ["user.email", "test@example.invalid"], ["commit.gpgsign", "false"]]) sh(dir, "config", k, v); };
  execFileSync("git", ["clone", "-q", origin, me], { stdio: "ignore" }); setup(me);
  writeFileSync(join(me, "a.txt"), "one\n"); writeFileSync(join(me, "b.txt"), "b\n"); sh(me, "add", "-A"); sh(me, "commit", "-q", "-m", "first"); sh(me, "push", "-q", "-u", "origin", "main");
  execFileSync("git", ["clone", "-q", origin, other], { stdio: "ignore" }); setup(other);
  sh(me, "remote", "set-head", "origin", "main");
  const theirs = (file, text, subject) => { execFileSync("git", ["pull", "-q", "--ff-only"], { cwd: other, stdio: "ignore" }); writeFileSync(join(other, file), text); sh(other, "add", "-A"); sh(other, "commit", "-q", "-m", subject); sh(other, "push", "-q", "origin", "main"); return sh(other, "rev-parse", "HEAD").trim(); };
  const mine = (file, text, subject) => { writeFileSync(join(me, file), text); sh(me, "add", "-A"); sh(me, "commit", "-q", "-m", subject); return sh(me, "rev-parse", "HEAD").trim(); };
  return { top, origin, me, other, theirs, mine, at: (dir, rev = "HEAD") => sh(dir, "rev-parse", rev).trim() };
}

test("fetch and pull: the upstream commit that was shown, fast-forward only, uncommitted work kept", async () => {
  const r = trio();
  try {
    const first = r.theirs("c.txt", "c\n", "theirs: add c"), second = r.theirs("c.txt", "c2\n", "theirs: 두 번째");
    assert.equal((await w.incoming(r.me, null)).behind, 0);
    await w.fetch(r.me, null);
    const inc = await w.incoming(r.me, null);
    assert.deepEqual([inc.upstream, inc.remote, inc.sha, inc.behind, inc.ahead, inc.url], ["origin/main", "origin", second, 2, 0, r.origin]);
    assert.deepEqual(inc.commits.map((c) => c.subject), ["theirs: 두 번째", "theirs: add c"]);
    writeFileSync(join(r.me, "b.txt"), "my uncommitted work\n");
    // Only as far as the commit that was shown, even when the remote-tracking branch is further on.
    await w.pull(r.me, null, first);
    assert.equal(r.at(r.me), first);
    await w.pull(r.me, null, second);
    assert.equal(r.at(r.me), second);
    assert.equal(execFileSync("cat", [join(r.me, "b.txt")], { encoding: "utf8" }), "my uncommitted work\n");
    assert.equal((await w.incoming(r.me, null)).behind, 0);
    await assert.rejects(w.pull(r.me, null, "main"), /Not a commit id/);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("pull refuses: a file it would overwrite, diverged branches; nothing moves and no merge commit is made", async () => {
  const r = trio();
  try {
    const theirs = r.theirs("a.txt", "theirs\n", "theirs: change a");
    await w.fetch(r.me, null);
    writeFileSync(join(r.me, "a.txt"), "mine, not committed\n");
    const before = r.at(r.me);
    await assert.rejects(w.pull(r.me, null, theirs));
    assert.equal(r.at(r.me), before);
    assert.equal(execFileSync("cat", [join(r.me, "a.txt")], { encoding: "utf8" }), "mine, not committed\n");
    sh(r.me, "checkout", "-q", "--", "a.txt");
    const mine = r.mine("b.txt", "mine\n", "mine: change b");
    const inc = await w.incoming(r.me, null);
    assert.deepEqual([inc.ahead, inc.behind], [1, 1]);
    await assert.rejects(w.pull(r.me, null, theirs));
    assert.equal(r.at(r.me), mine);
    assert.equal(await w.doing(r.me, null), "");
    assert.equal(sh(r.me, "log", "--merges", "--oneline").trim(), "");
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("pull stops at a file git ignores here and the upstream has, and leaves it as it is", async () => {
  const r = trio();
  try {
    r.theirs("local.env", "theirs\n", "theirs: add local.env");
    writeFileSync(join(r.me, ".git", "info", "exclude"), "local.env\n");
    writeFileSync(join(r.me, "local.env"), "my own settings\n");
    await w.fetch(r.me, null);
    const before = r.at(r.me), { sha } = await w.incoming(r.me, null);
    await assert.rejects(w.pull(r.me, null, sha), /local\.env/);
    assert.equal(r.at(r.me), before);
    assert.equal(readFileSync(join(r.me, "local.env"), "utf8"), "my own settings\n");
    // Moved out of the way, as git asks: the pull goes through.
    unlinkSync(join(r.me, "local.env"));
    await w.pull(r.me, null, sha);
    assert.equal(r.at(r.me), sha);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("push: to the upstream, only what was shown, never forced", async () => {
  const r = trio();
  try {
    const mine = r.mine("b.txt", "mine\n", "mine: change b");
    const t = await w.target(r.me, null, "main");
    assert.deepEqual([t.kind, t.local, t.remote, t.branch, t.dest, t.ref, t.url, t.isDefault], ["push", "main", "origin", "main", "refs/heads/main", "refs/remotes/origin/main", r.origin, true]);
    const o = await w.outgoing(r.me, null, t);
    assert.deepEqual([o.head, o.ahead, o.behind, o.commits.map((c) => c.subject)], [mine, 1, 0, ["mine: change b"]]);
    // A commit made after the list was shown is not sent along.
    const later = r.mine("b.txt", "mine 2\n", "mine: later");
    await assert.rejects(w.push(r.me, null, t, mine), Moved);
    assert.notEqual(r.at(r.origin, "main"), later);
    await w.push(r.me, null, t, later);
    assert.equal(r.at(r.origin, "main"), later);
    assert.equal((await w.outgoing(r.me, null, t)).ahead, 0);
    // The remote has commits this clone lacks: the push is refused and the remote keeps its own.
    const theirs = r.theirs("c.txt", "c\n", "theirs: add c");
    const next = r.mine("b.txt", "mine 3\n", "mine: third");
    await assert.rejects(w.push(r.me, null, t, next));
    assert.equal(r.at(r.origin, "main"), theirs);
    await w.fetch(r.me, null);
    assert.equal((await w.outgoing(r.me, null, t)).behind, 1);
    // Another branch checked out since the dialog opened.
    sh(r.me, "checkout", "-q", "-b", "elsewhere");
    await assert.rejects(w.push(r.me, null, t, next), Moved);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("push publishes a branch without an upstream under its own name; no remote and a detached HEAD are refused", async () => {
  const r = trio();
  try {
    sh(r.me, "checkout", "-q", "-b", "feat/한글-x");
    const mine = r.mine("f.txt", "f\n", "feat: f");
    const t = await w.target(r.me, null, "feat/한글-x");
    assert.deepEqual([t.kind, t.remote, t.dest, t.ref, t.isDefault], ["publish", "origin", "refs/heads/feat/한글-x", null, false]);
    const o = await w.outgoing(r.me, null, t);
    assert.deepEqual([o.ahead, o.commits.map((c) => c.subject)], [1, ["feat: f"]]);
    await w.push(r.me, null, t, o.head);
    assert.equal(r.at(r.origin, "refs/heads/feat/한글-x"), mine);
    assert.equal(sh(r.me, "rev-parse", "--abbrev-ref", "@{upstream}").trim(), "origin/feat/한글-x");
    assert.equal((await w.target(r.me, null, "feat/한글-x")).kind, "push");
    assert.equal(r.at(r.origin, "main"), r.at(r.me, "main"));
    await assert.rejects(w.target(r.me, null, ""), /detached/);
    sh(r.me, "remote", "remove", "origin");
    await assert.rejects(w.target(r.me, null, "feat/한글-x"), /no remote/);
    assert.equal((await w.incoming(r.me, null)).upstream, null);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

// ---- worktrees: remove and prune
import { parseDirty } from "./write.js";
import { existsSync, realpathSync } from "node:fs";

function withTree(name = "side") {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "desk-git-t-"))), dir = join(top, "app"), path = join(top, "trees", name);
  mkdirSync(dir);
  sh(dir, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.name", "Test Person"], ["user.email", "test@example.invalid"], ["commit.gpgsign", "false"]]) sh(dir, "config", k, v);
  writeFileSync(join(dir, "a.txt"), "one\n"); writeFileSync(join(dir, ".gitignore"), "build/\n.env\n");
  sh(dir, "add", "-A"); sh(dir, "commit", "-q", "-m", "first");
  sh(dir, "worktree", "add", "-q", "-b", name, path);
  return { top, dir, path, name };
}

test("parseDirty: changes, untracked, ignored, and a rename's old name", () => {
  const d = parseDirty(" M a.txt\0?? new file.txt\0R  b.txt\0old.txt\0!! build/\0!! .env\0");
  assert.deepEqual(d.changed, [{ code: "M", path: "a.txt" }, { code: "??", path: "new file.txt" }, { code: "R", path: "b.txt" }]);
  assert.deepEqual(d.ignored, ["build/", ".env"]);
  assert.deepEqual(parseDirty(""), { changed: [], ignored: [] });
});

test("tree: a linked worktree as it is, and the main checkout", async () => {
  const r = withTree();
  try {
    const t = await w.tree(r.dir, null, r.path);
    assert.deepEqual([t.found, t.main, t.mainPath, t.branch, t.locked, t.prunable, t.changed, t.ignored], [true, false, r.dir, "side", false, false, [], []]);
    writeFileSync(join(r.path, "a.txt"), "two\n"); writeFileSync(join(r.path, "새 파일.txt"), "x\n"); writeFileSync(join(r.path, ".env"), "SECRET=1\n");
    const d = await w.tree(r.dir, null, r.path);
    assert.deepEqual(d.changed, [{ code: "M", path: "a.txt" }, { code: "??", path: "새 파일.txt" }]);
    assert.deepEqual(d.ignored, [".env"]);
    assert.equal((await w.tree(r.dir, null, r.dir)).main, true);
    assert.equal((await w.tree(r.dir, null, join(r.top, "nowhere"))).found, false);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("removeTree: a clean worktree goes, its branch and commits stay; ignored files do not hold it", async () => {
  const r = withTree();
  try {
    writeFileSync(join(r.path, "b.txt"), "b\n"); sh(r.path, "add", "-A"); sh(r.path, "commit", "-q", "-m", "work");
    const tip = sh(r.path, "rev-parse", "HEAD").trim();
    writeFileSync(join(r.path, ".env"), "SECRET=1\n");
    assert.deepEqual(await w.removeTree(r.dir, null, r.path), { path: r.path, branch: "side" });
    assert.equal(existsSync(r.path), false);
    assert.equal(sh(r.dir, "rev-parse", "side").trim(), tip);
    assert.equal((await w.trees(r.dir, null)).length, 1);
    assert.equal(sh(r.dir, "status", "--porcelain"), "");
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("removeTree: asked from inside the worktree that goes", async () => {
  const r = withTree();
  try {
    await w.removeTree(r.path, null, r.path);
    assert.equal(existsSync(r.path), false);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("removeTree refuses: uncommitted work, the main checkout, a locked one, a stranger, and nothing is deleted", async () => {
  const r = withTree();
  try {
    writeFileSync(join(r.path, "new.txt"), "x\n");
    await assert.rejects(w.removeTree(r.dir, null, r.path), /1 uncommitted change would be lost/);
    writeFileSync(join(r.path, "a.txt"), "two\n");
    await assert.rejects(w.removeTree(r.dir, null, r.path), /2 uncommitted changes would be lost/);
    assert.equal(existsSync(join(r.path, "new.txt")), true);
    sh(r.path, "add", "-A");
    await assert.rejects(w.removeTree(r.dir, null, r.path), /uncommitted/, "staged work counts too");
    sh(r.path, "commit", "-q", "-m", "kept");
    await assert.rejects(w.removeTree(r.dir, null, r.dir), /main checkout/);
    await assert.rejects(w.removeTree(r.dir, null, join(r.top, "nowhere")), /not a worktree/);
    sh(r.dir, "worktree", "lock", r.path);
    await assert.rejects(w.removeTree(r.dir, null, r.path), /locked/);
    assert.equal(existsSync(r.path), true);
    assert.equal((await w.trees(r.dir, null)).length, 2);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("removeTree refuses a folder that holds another worktree: git would delete that one's uncommitted work too", async () => {
  const r = withTree();
  try {
    const inner = join(r.path, "build", "inner");
    sh(r.dir, "worktree", "add", "-q", "-b", "inner", inner);
    writeFileSync(join(inner, "work.txt"), "not committed\n");
    const t = await w.tree(r.dir, null, r.path);
    assert.deepEqual([t.changed, t.ignored, t.inner], [[], ["build/"], [inner]]);
    await assert.rejects(w.removeTree(r.dir, null, r.path), /build\/inner/);
    assert.equal(existsSync(join(inner, "work.txt")), true);
    // One whose folder is gone already holds nothing: it does not keep the outer one.
    rmSync(inner, { recursive: true, force: true });
    await w.removeTree(r.dir, null, r.path);
    assert.equal(existsSync(r.path), false);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("pruneTrees forgets worktrees whose folders are gone, and only those", async () => {
  const r = withTree();
  try {
    const other = join(r.top, "trees", "other");
    sh(r.dir, "worktree", "add", "-q", "-b", "other", other);
    assert.deepEqual(await w.pruneTrees(r.dir, null), []);
    rmSync(r.path, { recursive: true, force: true });
    assert.equal((await w.tree(r.dir, null, r.path)).prunable, true);
    await assert.rejects(w.removeTree(r.dir, null, r.path), /already gone/);
    assert.deepEqual((await w.pruneTrees(r.dir, null)).map((t) => t.path), [r.path]);
    assert.deepEqual((await w.trees(r.dir, null)).map((t) => t.path), [r.dir, other]);
    assert.equal(sh(r.dir, "rev-parse", "--verify", "side").length > 0, true, "the branch stays");
    assert.equal(existsSync(other), true);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

// ---- branches: delete
test("branch and deleteBranch: a merged branch goes; one with its own commits only when that is agreed to", async () => {
  const r = withTree();
  try {
    // "side" is checked out in the worktree: refused, whatever is agreed to
    assert.equal((await w.branch(r.dir, null, "side")).held, r.path);
    await assert.rejects(w.deleteBranch(r.dir, null, "side", undefined, true), /checked out in/);
    await assert.rejects(w.deleteBranch(r.dir, null, "main"), /checked out in/);
    await assert.rejects(w.deleteBranch(r.dir, null, "nothing"), /no branch/);
    // merged: every commit is on main
    sh(r.dir, "branch", "merged/한글");
    const m = await w.branch(r.dir, null, "merged/한글");
    assert.deepEqual([m.found, m.held, m.only.count], [true, null, 0]);
    assert.deepEqual(await w.deleteBranch(r.dir, null, "merged/한글", m.sha), { name: "merged/한글", sha: m.sha, lost: 0 });
    assert.equal((await w.branch(r.dir, null, "merged/한글")).found, false);
    // its own commits: listed, refused, then deleted when agreed to; the commit id brings it back
    sh(r.dir, "checkout", "-q", "-b", "try"); writeFileSync(join(r.dir, "t.txt"), "t\n"); sh(r.dir, "add", "-A"); sh(r.dir, "commit", "-q", "-m", "an experiment"); sh(r.dir, "checkout", "-q", "main");
    const t = await w.branch(r.dir, null, "try");
    assert.deepEqual([t.only.count, t.only.commits.map((c) => c.subject)], [1, ["an experiment"]]);
    await assert.rejects(w.deleteBranch(r.dir, null, "try", t.sha), (e) => e instanceof Moved && /1 commit is only on try/.test(e.message));
    await assert.rejects(w.deleteBranch(r.dir, null, "try", "0".repeat(40), true), (e) => e instanceof Moved && /moved/.test(e.message));
    assert.equal(sh(r.dir, "rev-parse", "try").trim(), t.sha);
    assert.deepEqual(await w.deleteBranch(r.dir, null, "try", t.sha, true), { name: "try", sha: t.sha, lost: 1 });
    sh(r.dir, "branch", "try", t.sha);
    // kept by a tag or by another branch: nothing is lost
    sh(r.dir, "tag", "keep", "try");
    assert.equal((await w.branch(r.dir, null, "try")).only.count, 0);
    sh(r.dir, "tag", "-d", "keep"); sh(r.dir, "branch", "try2", "try");
    assert.equal((await w.branch(r.dir, null, "try")).only.count, 0);
    await w.deleteBranch(r.dir, null, "try", t.sha);
    assert.equal((await w.branch(r.dir, null, "try2")).only.count, 1);
    assert.equal(sh(r.dir, "status", "--porcelain"), "");
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("branch: commits a remote branch has are not lost", async () => {
  const r = withTree();
  try {
    const origin = join(r.top, "origin.git");
    sh(r.top, "init", "-q", "--bare", origin); sh(r.dir, "remote", "add", "origin", origin);
    sh(r.dir, "checkout", "-q", "-b", "pushed"); writeFileSync(join(r.dir, "p.txt"), "p\n"); sh(r.dir, "add", "-A"); sh(r.dir, "commit", "-q", "-m", "pushed work");
    sh(r.dir, "push", "-q", "-u", "origin", "pushed"); sh(r.dir, "checkout", "-q", "main");
    const b = await w.branch(r.dir, null, "pushed");
    assert.equal(b.only.count, 0);
    await w.deleteBranch(r.dir, null, "pushed", b.sha);
    assert.equal(sh(r.dir, "rev-parse", "origin/pushed").trim(), b.sha, "the remote branch is untouched");
    assert.equal(sh(origin, "rev-parse", "pushed").trim(), b.sha);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

// ---- found in review, 2026-12-19
import { REF_FORMAT, parseRefs } from "./history.js";

test("a worktree on no branch: its own commits stop Remove and Forget", async () => {
  const r = withTree();
  try {
    const loose = join(r.top, "trees", "loose");
    sh(r.dir, "worktree", "add", "-q", "--detach", loose);
    assert.deepEqual([(await w.tree(r.dir, null, loose)).detached, (await w.tree(r.dir, null, loose)).only.count], [true, 0]);
    writeFileSync(join(loose, "l.txt"), "l\n"); sh(loose, "add", "-A"); sh(loose, "commit", "-q", "-m", "on no branch");
    const tip = sh(loose, "rev-parse", "HEAD").trim(), t = await w.tree(r.dir, null, loose);
    assert.deepEqual([t.changed, t.only.count, t.only.commits[0].subject, t.sha], [[], 1, "on no branch", tip]);
    await assert.rejects(w.removeTree(r.dir, null, loose), /1 commit is on no branch and would be lost/);
    assert.equal(existsSync(loose), true);
    // the folder goes away by itself: forgetting it would lose the commit just the same
    rmSync(loose, { recursive: true, force: true });
    assert.equal((await w.goneTrees(r.dir, null))[0].only.count, 1);
    await assert.rejects(w.pruneTrees(r.dir, null), /on no branch and would be lost/);
    assert.equal((await w.trees(r.dir, null)).length, 3);
    // with a branch on it, nothing is lost
    sh(r.dir, "branch", "saved", tip);
    assert.equal((await w.pruneTrees(r.dir, null)).length, 1);
    assert.equal(sh(r.dir, "rev-parse", "saved").trim(), tip);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("tree: untracked files count even when status.showUntrackedFiles is no; other spellings of the folder", async () => {
  const r = withTree();
  try {
    sh(r.dir, "config", "status.showUntrackedFiles", "no");
    writeFileSync(join(r.path, "notes.txt"), "x\n");
    assert.deepEqual((await w.tree(r.dir, null, r.path)).changed, [{ code: "??", path: "notes.txt" }]);
    await assert.rejects(w.removeTree(r.dir, null, r.path), /1 uncommitted change would be lost/);
    assert.equal(existsSync(join(r.path, "notes.txt")), true);
    unlinkSync(join(r.path, "notes.txt"));
    const slash = await w.tree(r.dir, null, r.path + "/");
    assert.deepEqual([slash.found, slash.path], [true, r.path]);
    if (r.path.startsWith("/private/")) { const link = await w.tree(r.dir, null, r.path.slice("/private".length)); assert.deepEqual([link.found, link.path], [true, r.path]); }
    mkdirSync(join(r.path, "sub")); writeFileSync(join(r.path, "sub", "k.txt"), "k\n"); sh(r.path, "add", "-A"); sh(r.path, "commit", "-q", "-m", "sub");
    assert.equal((await w.tree(r.dir, null, join(r.path, "sub"))).found, false, "a folder inside a worktree is not the worktree");
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("branch: only the name as written, and no more commits lost than were shown", async () => {
  const r = withTree();
  try {
    sh(r.dir, "checkout", "-q", "-b", "Feature"); writeFileSync(join(r.dir, "f.txt"), "1\n"); sh(r.dir, "add", "-A"); sh(r.dir, "commit", "-q", "-m", "f1");
    writeFileSync(join(r.dir, "f.txt"), "2\n"); sh(r.dir, "commit", "-q", "-am", "f2"); sh(r.dir, "branch", "mid", "HEAD~1"); sh(r.dir, "checkout", "-q", "main");
    for (const name of ["feature", "MAIN", "SIDE", "Feature^0", "Feature~1", "Feature@{0}", "HEAD", ""]) {
      assert.equal((await w.branch(r.dir, null, name)).found, false, name);
      await assert.rejects(w.deleteBranch(r.dir, null, name, undefined, 99), /no branch/, name);
    }
    assert.equal(sh(r.dir, "rev-parse", "--abbrev-ref", "HEAD").trim(), "main");
    // "mid" keeps the first of Feature's two commits: one is shown; then mid goes, and both would be lost
    const b = await w.branch(r.dir, null, "Feature");
    assert.equal(b.only.count, 1);
    sh(r.dir, "branch", "-D", "mid");
    await assert.rejects(w.deleteBranch(r.dir, null, "Feature", b.sha, 1), (e) => e instanceof Moved && /2 commits are only on Feature/.test(e.message));
    assert.equal(sh(r.dir, "rev-parse", "Feature").trim(), b.sha);
    assert.equal((await w.deleteBranch(r.dir, null, "Feature", b.sha, 2)).lost, 2);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("pull and commit go to the branch that was named, or nowhere", async () => {
  const r = trio();
  try {
    const theirs = r.theirs("c.txt", "c\n", "theirs");
    await w.fetch(r.me, null);
    sh(r.me, "checkout", "-q", "-b", "other");
    await assert.rejects(w.pull(r.me, null, theirs, "main"), Moved);
    assert.notEqual(r.at(r.me), theirs);
    writeFileSync(join(r.me, "n.txt"), "n\n"); sh(r.me, "add", "n.txt");
    const s = await w.staged(r.me, null);
    await assert.rejects(w.commit(r.me, null, "x", s.print, "main"), Moved);
    await assert.rejects(w.commit(r.me, null, "x", s.print, null), Moved, "named as no branch");
    assert.equal(sh(r.me, "log", "--format=%s", "-1").trim(), "first");
    await w.commit(r.me, null, "on other", s.print, "other");
    sh(r.me, "checkout", "-q", "main");
    await w.pull(r.me, null, theirs, "main");
    assert.equal(r.at(r.me), theirs);
    sh(r.me, "checkout", "-q", "--detach");
    writeFileSync(join(r.me, "d.txt"), "d\n"); sh(r.me, "add", "d.txt");
    await w.commit(r.me, null, "detached", (await w.staged(r.me, null)).print, null);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("a branch that shares its name with a tag: listed by its own name, and pushed", async () => {
  const r = trio();
  try {
    sh(r.me, "checkout", "-q", "-b", "v1"); sh(r.me, "tag", "v1", "HEAD");
    const head = r.mine("t.txt", "t\n", "on v1");
    const names = parseRefs(sh(r.me, "for-each-ref", `--format=${REF_FORMAT}`, "refs/heads")).map((b) => b.name).sort();
    assert.deepEqual(names, ["main", "v1"]);
    const t = await w.target(r.me, null, "v1");
    await w.push(r.me, null, t, head);
    assert.equal(sh(r.origin, "rev-parse", "refs/heads/v1").trim(), head);
    sh(r.me, "checkout", "-q", "main");
    const b = await w.branch(r.me, null, "v1");
    assert.deepEqual([b.found, b.sha, b.only.count], [true, head, 0]);
  } finally { rmSync(r.top, { recursive: true, force: true }); }
});

test("stage and unstage take a file's name literally; before the first commit an edited file is unstaged too", async () => {
  const dir = repo();
  try {
    mkdirSync(join(dir, "app", "[id]"), { recursive: true }); mkdirSync(join(dir, "app", "i"), { recursive: true });
    for (const f of ["app/[id]/page.tsx", "app/i/page.tsx", "what?.md", "what1.md", ":colon.txt"]) writeFileSync(join(dir, f), "x\n");
    await w.stage(dir, null, ["app/[id]/page.tsx", "what?.md", ":colon.txt"]);
    assert.deepEqual(["app/[id]/page.tsx", "app/i/page.tsx", "what?.md", "what1.md", ":colon.txt"].map((f) => of(dir, f)), ["all", "none", "all", "none", "all"]);
    await w.stage(dir, null, ["app/i/page.tsx"]);
    await w.unstage(dir, null, ["app/[id]/page.tsx"], true);
    assert.deepEqual([of(dir, "app/[id]/page.tsx"), of(dir, "app/i/page.tsx")], ["none", "all"]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const fresh = repo(false);
  try {
    writeFileSync(join(fresh, "n.txt"), "1\n"); writeFileSync(join(fresh, "m.txt"), "1\n"); sh(fresh, "add", "-A");
    writeFileSync(join(fresh, "n.txt"), "2\n"); writeFileSync(join(fresh, "m.txt"), "2\n");
    await w.unstage(fresh, null, ["n.txt"], false);
    assert.deepEqual([of(fresh, "n.txt"), of(fresh, "m.txt")], ["none", "part"]);
    await w.unstageAll(fresh, null, false);
    assert.equal(of(fresh, "m.txt"), "none");
    assert.equal(execFileSync("cat", [join(fresh, "n.txt")], { encoding: "utf8" }), "2\n", "the file itself stays");
  } finally { rmSync(fresh, { recursive: true, force: true }); }
});
