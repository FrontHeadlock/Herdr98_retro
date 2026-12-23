// node --test mods/herdr-tools/git/   (no app needed: git.js and diff.js are plain modules)
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as g from "./git.js";
import * as d from "./diff.js";

test("parseBranch reads every form of the branch line", () => {
  assert.deepEqual(g.parseBranch("## main...origin/main [ahead 1, behind 2]"), { name: "main", upstream: "origin/main", ahead: 1, behind: 2, gone: false, detached: false, unborn: false });
  assert.deepEqual(g.parseBranch("## feat/x...origin/feat/x"), { name: "feat/x", upstream: "origin/feat/x", ahead: 0, behind: 0, gone: false, detached: false, unborn: false });
  assert.equal(g.parseBranch("## main...origin/main [gone]").gone, true);
  assert.equal(g.parseBranch("## main").upstream, null);
  assert.equal(g.parseBranch("## HEAD (no branch)").detached, true);
  const unborn = g.parseBranch("## No commits yet on main");
  assert.equal(unborn.unborn, true);
  assert.equal(unborn.name, "main");
  assert.equal(g.parseBranch("## v1.2...origin/v1.2 [behind 3]").behind, 3);
});

test("branchLine says what the branch is in one line", () => {
  assert.equal(g.branchLine(g.parseBranch("## main...origin/main [ahead 1, behind 2]"), "↑", "↓"), "main ↑1 ↓2");
  assert.equal(g.branchLine(g.parseBranch("## main...origin/main")), "main");
  assert.equal(g.branchLine(g.parseBranch("## main")), "main (no upstream)");
  assert.equal(g.branchLine(g.parseBranch("## HEAD (no branch)")), "HEAD (detached)");
  assert.equal(g.branchLine(g.parseBranch("## No commits yet on main")), "main (no commits yet)");
  assert.equal(g.branchLine(null), "");
});

test("parseStatus sorts the letters into one status per file", () => {
  const out = g.parseStatus(["## main", " M a.txt", "M  b.txt", "MM c.txt", "A  d.txt", " D e.txt", "D  f.txt", "?? new file.txt", "UU g.txt", "AA h.txt", "!! ignored"].join("\0") + "\0");
  const by = Object.fromEntries(out.files.map((f) => [f.path, f]));
  assert.equal(out.total, 9);
  assert.equal(by["a.txt"].status, "M"); assert.equal(by["a.txt"].staged, false);
  assert.equal(by["b.txt"].staged, true);
  assert.equal(by["c.txt"].staged, true);
  assert.equal(by["d.txt"].status, "A");
  assert.equal(by["e.txt"].status, "D"); assert.equal(by["f.txt"].status, "D");
  assert.equal(by["new file.txt"].status, "?"); assert.equal(by["new file.txt"].fresh, true); assert.equal(by["new file.txt"].staged, false);
  assert.equal(by["g.txt"].status, "U"); assert.equal(by["g.txt"].conflict, true); assert.equal(by["h.txt"].conflict, true);
  assert.equal(by["ignored"], undefined);
});

test("parseStatus keeps the first files and still counts them all; the staged ones and conflicts come first then", () => {
  const read = (most) => g.parseStatus(["## main", ...Array.from({ length: 30 }, (_, i) => ` M f${i}`), "UU y", "M  z"].join("\0"), most);
  assert.deepEqual([read(10).files.length, read(10).total], [10, 32]);
  assert.deepEqual(read(4).files.map((f) => f.path), ["y", "z", "f0", "f1"]);
  assert.deepEqual(read(32).files.slice(-3).map((f) => f.path), ["f29", "y", "z"], "all of them: in git's order");
});

test("parseNumstat adds up several outputs and marks binary files", () => {
  const s = g.parseNumstat("3\t1\ta.txt\0-\t-\timg.png\0", "2\t0\ta.txt\0");
  assert.deepEqual(s["a.txt"], { add: 5, del: 1, binary: false });
  assert.equal(s["img.png"].binary, true);
  const files = g.withStats([{ path: "a.txt" }, { path: "n.txt", fresh: true }, { path: "z.txt" }], s);
  assert.equal(files[0].add, 5);
  assert.equal(files[1].add, null);
  assert.equal(files[2].add, 0);
  assert.deepEqual(g.totals(files), { add: 5, del: 1 });
});

test("a viewed mark holds until the file's counts or its change number move", () => {
  const key = g.fileKey(null, "/r", "a.txt"), f = { path: "a.txt", add: 3, del: 1 };
  let marks = g.setViewed({}, key, f, true, 42);
  assert.equal(g.isViewed(marks, key, f), true);
  assert.equal(g.isViewed(marks, key, f, 42), true);
  assert.equal(g.isViewed(marks, key, f, 43), false);
  assert.equal(g.isViewed(marks, key, { ...f, add: 4 }), false);
  marks = g.setViewed(marks, key, f, false);
  assert.equal(g.isViewed(marks, key, f), false);
  // A mark made in the list has no number yet: it holds whatever the number turns out to be.
  marks = g.setViewed({}, key, f, true);
  assert.equal(g.isViewed(marks, key, f, 7), true);
  // A file git does not track has no counts: its mark does not depend on them.
  const fresh = { path: "n.txt", fresh: true, add: null, del: null }, fk = g.fileKey(null, "/r", "n.txt");
  marks = g.setViewed({}, fk, fresh, true);
  assert.equal(g.isViewed(marks, fk, { ...fresh, add: 12 }), true);
});

test("marks are capped, at no less than one repository can list, and a file written again loses its mark", () => {
  assert.ok(g.VIEWED_MOST >= g.MOST_FILES);
  let marks = {};
  for (let i = 0; i < g.VIEWED_MOST + 20; i++) marks = g.setViewed(marks, g.fileKey(null, "/r", `f${i}`), { add: 1, del: 0 }, true);
  assert.equal(Object.keys(marks).length, g.VIEWED_MOST);
  assert.equal(marks[g.fileKey(null, "/r", "f0")], undefined);
  const last = g.fileKey(null, "/r", `f${g.VIEWED_MOST + 19}`);
  assert.ok(marks[last]);
  const same = g.dropChanged(marks, null, "/r", ["/other/f1", "/r/not-marked"]);
  assert.equal(same, marks);
  const next = g.dropChanged(marks, null, "/r", [`/r/f${g.VIEWED_MOST + 19}`]);
  assert.notEqual(next, marks);
  assert.equal(next[last], undefined);
  // The same path on another machine is another file.
  assert.equal(g.dropChanged(marks, "box", "/r", [`/r/f${g.VIEWED_MOST + 19}`]), marks);
});

test("neighbor goes round the list and nextUnviewed skips viewed files", () => {
  const files = [{ path: "a" }, { path: "b" }, { path: "c" }];
  assert.equal(g.neighbor(files, "c", 1).path, "a");
  assert.equal(g.neighbor(files, "a", -1).path, "c");
  assert.equal(g.neighbor(files, "gone", 1).path, "a");
  assert.equal(g.neighbor([], "a", 1), null);
  assert.equal(g.nextUnviewed(files, "a", (f) => f.path === "b").path, "c");
  assert.equal(g.nextUnviewed(files, "a", () => true), null);
  assert.equal(g.nextUnviewed([{ path: "a" }], "a", () => false), null);
});

// ---- against a real repository: what this git prints is what the parsers get in the app

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" } });

test("a file's diff is that file's only, whatever git would read its name as", () => {
  const dir = mkdtempSync(join(tmpdir(), "desk-git-test-")), names = ["app/[id]/page.tsx", "app/i/page.tsx"];
  const write = (text) => names.forEach((name) => { mkdirSync(join(dir, name, ".."), { recursive: true }); writeFileSync(join(dir, name), text); });
  try {
    git(dir, "init", "-q", "-b", "main");
    write("one\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "first");
    write("two\n");
    assert.equal(git(dir, ...g.READ, "diff", "--name-only", "--", names[0]), `${names[0]}\n`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a real repository: status, counts and a file's diff", () => {
  const dir = mkdtempSync(join(tmpdir(), "desk-git-test-"));
  try {
    git(dir, "init", "-q", "-b", "main");
    assert.equal(g.parseStatus(git(dir, ...g.STATUS)).branch.unborn, true);
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src/a.js"), "const a = 1;\nconst b = 2;\nconst c = 3;\n");
    writeFileSync(join(dir, "gone.txt"), "bye\n");
    writeFileSync(join(dir, "한글 파일.md"), "첫 줄\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "first");
    writeFileSync(join(dir, "src/a.js"), "const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;\n");
    rmSync(join(dir, "gone.txt"));
    writeFileSync(join(dir, "한글 파일.md"), "첫 줄\n둘째 줄\n");
    writeFileSync(join(dir, "fresh.txt"), "one\ntwo\n");
    git(dir, "add", "src/a.js");

    const status = g.parseStatus(git(dir, ...g.STATUS));
    assert.equal(status.branch.name, "main");
    assert.equal(status.branch.unborn, false);
    const files = g.withStats(status.files, g.parseNumstat(git(dir, ...g.READ, "diff", "HEAD", "--numstat", "-z", "--no-renames")));
    const by = Object.fromEntries(files.map((f) => [f.path, f]));
    assert.deepEqual(Object.keys(by).sort(), ["fresh.txt", "gone.txt", "src/a.js", "한글 파일.md"].sort());
    assert.equal(by["src/a.js"].staged, true);
    assert.deepEqual([by["src/a.js"].add, by["src/a.js"].del], [2, 1]);
    assert.equal(by["gone.txt"].status, "D");
    assert.equal(by["gone.txt"].del, 1);
    assert.equal(by["fresh.txt"].fresh, true);
    assert.equal(by["한글 파일.md"].add, 1);

    const parsed = d.parse(git(dir, ...g.READ, "diff", "HEAD", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--", "src/a.js"));
    assert.deepEqual(d.counts(parsed), { add: 2, del: 1 });
    const rows = d.unified(parsed);
    assert.equal(rows[0].kind, "hunk");
    const minus = rows.find((r) => r.kind === "-"), plus = rows.find((r) => r.kind === "+");
    assert.equal(minus.text, "const b = 2;"); assert.equal(minus.old, 2); assert.equal(minus.pair, "const b = 20;");
    assert.equal(plus.text, "const b = 20;"); assert.equal(plus.next, 2);
    assert.deepEqual(d.words(plus.text, plus.pair), [[10, 12]]);
    assert.equal(rows.at(-1).text, "const d = 4;");
    assert.equal(rows.at(-1).next, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
