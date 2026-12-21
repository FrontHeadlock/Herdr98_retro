import test from "node:test";
import assert from "node:assert/strict";
import * as d from "./diff.js";

const SAMPLE = [
  "diff --git a/x.js b/x.js",
  "index 1111111..2222222 100644",
  "--- a/x.js",
  "+++ b/x.js",
  "@@ -10,4 +10,5 @@ function f() {",
  " keep",
  "-old one",
  "-old two",
  "+new one",
  " keep too",
  "+\ttabbed",
  "\\ No newline at end of file",
  "@@ -40,2 +41,2 @@",
  "-a\r",
  "+b\r",
  " z",
  "",
].join("\n");

test("parse reads hunks, numbers and line kinds", () => {
  const p = d.parse(SAMPLE);
  assert.equal(p.hunks.length, 2);
  assert.equal(p.hunks[0].note, "function f() {");
  assert.deepEqual([p.hunks[0].old, p.hunks[0].oldCount, p.hunks[0].next, p.hunks[0].nextCount], [10, 4, 10, 5]);
  assert.deepEqual(p.hunks[0].lines.map((l) => l.kind).join(""), " --+ +");
  assert.equal(p.hunks[0].lines.at(-1).text, "    tabbed");
  assert.equal(p.hunks[1].lines[0].text, "a");
  assert.deepEqual(d.counts(p), { add: 3, del: 3 });
  assert.equal(p.binary, false);
});

test("unified numbers each side, pairs replaced lines and counts the lines left out", () => {
  const rows = d.unified(d.parse(SAMPLE));
  assert.deepEqual(rows[0], { kind: "gap", count: 9 });
  assert.equal(rows[1].kind, "hunk");
  assert.deepEqual(rows[2], { kind: " ", text: "keep", old: 10, next: 10 });
  assert.deepEqual(rows[3], { kind: "-", old: 11, text: "old one", pair: "new one" });
  assert.deepEqual(rows[4], { kind: "-", old: 12, text: "old two", pair: null });
  assert.deepEqual(rows[5], { kind: "+", next: 11, text: "new one", pair: "old one" });
  assert.deepEqual(rows[6], { kind: " ", text: "keep too", old: 13, next: 12 });
  const gap = rows.find((r, i) => i > 6 && r.kind === "gap");
  assert.equal(gap.count, 26);
  assert.equal(rows.at(-1).old, 41);
  assert.equal(rows.at(-1).next, 42);
});

test("a diff that starts at line 1 has no gap before it", () => {
  const rows = d.unified(d.parse("@@ -1,2 +1,2 @@\n-a\n+b\n c\n"));
  assert.equal(rows[0].kind, "hunk");
});

test("binary files, conflicts and long diffs are told apart", () => {
  assert.equal(d.parse("diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n").binary, true);
  const c = d.parse("diff --cc x\n@@@ -1,3 -1,3 +1,7 @@@\n  a\n++<<<<<<< HEAD\n");
  assert.equal(c.conflict, true);
  assert.equal(c.hunks.length, 0);
  const long = d.parse("@@ -1,0 +1,7000 @@\n" + "+x\n".repeat(d.MOST + 50));
  assert.equal(long.cut, true);
  assert.equal(long.hunks[0].lines.length, d.MOST);
});

test("added shows a new file as one hunk", () => {
  const a = d.added("one\ntwo\n");
  assert.equal(a.hunks[0].lines.length, 2);
  assert.equal(a.hunks[0].next, 1);
  assert.deepEqual(d.counts(a), { add: 2, del: 0 });
  assert.equal(d.added("").hunks.length, 0);
  assert.equal(d.unified(a)[0].kind, "hunk");
});

test("words marks what changed, and gives up on lines with little in common", () => {
  assert.deepEqual(d.words("const b = 20;", "const b = 2;"), [[10, 12]]);
  assert.equal(d.words("same", "same"), null);
  assert.equal(d.words("x", null), null);
  assert.equal(d.words("completely different text here", "zzz qqq"), null);
  assert.deepEqual(d.pieces("const b = 20;", [[10, 12]]), [{ text: "const b = ", mark: false }, { text: "20", mark: true }, { text: ";", mark: false }]);
  assert.deepEqual(d.pieces("abc", null), [{ text: "abc", mark: false }]);
  assert.deepEqual(d.pieces("abc", [[0, 3]]), [{ text: "abc", mark: true }]);
  const text = "return 한글(값, other);", marks = d.words(text, "return 한글(값);");
  assert.equal(d.pieces(text, marks).map((p) => p.text).join(""), text);
});

test("cells counts Hangul as two columns, and the change number follows the change", () => {
  assert.equal(d.cells("abc"), 3);
  assert.equal(d.cells("한글 ab"), 7);
  assert.equal(d.widest([{ kind: "hunk" }, { kind: "+", text: "한글" }, { kind: " ", text: "abc" }]), 4);
  const a = d.parse("@@ -1,2 +1,2 @@\n ctx\n-a\n+b\n"), b = d.parse("@@ -5,2 +5,2 @@\n other\n-a\n+b\n"), c = d.parse("@@ -1,2 +1,2 @@\n ctx\n-a\n+c\n");
  assert.equal(d.changes(a), d.changes(b));
  assert.notEqual(d.changes(a), d.changes(c));
});
