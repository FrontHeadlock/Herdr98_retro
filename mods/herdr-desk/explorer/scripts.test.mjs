// The programs the Explorer runs, run for real in a folder of their own.
// tools/test.sh mods/herdr-desk/explorer/scripts.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LIST, FOLDERS, RESOLVE } from "./scripts.js";

let dir;
before(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "herdr98-explorer-")));
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "main.js"), "one\nneedle here\n");
  writeFileSync(join(dir, "a.txt"), "first line\nsecond line\n");
  // As macOS often keeps them: every syllable taken apart into its letters.
  mkdirSync(join(dir, "한글폴더".normalize("NFD")));
  writeFileSync(join(dir, "보고서.txt".normalize("NFD")), "내용");
  writeFileSync(join(dir, "메모.txt"), "회의록".normalize("NFD"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

const python = (script, ...args) => JSON.parse(execFileSync("python3", ["-I", "-c", script, ...args], { encoding: "utf8" }));
const labels = (rows) => rows.map(([label]) => label);
const resolve = (path) => execFileSync("/bin/sh", ["-c", RESOLVE, "sh", path, dir], { encoding: "utf8" });

test("a folder: its parent, the folders, then the files", () => {
  assert.deepEqual(labels(python(LIST, "Files", dir, "")), ["..", "▸ src", "▸ 한글폴더", "a.txt", "메모.txt", "보고서.txt"]);
});

test("a file: its first lines", () => {
  assert.deepEqual(labels(python(LIST, "Files", dir, join(dir, "a.txt"))).slice(1), ["first line", "second line"]);
});

test("Find Now: names, and lines of files", () => {
  assert.deepEqual(labels(python(LIST, "Folder", dir, "MAIN")), ["src/main.js"]);
  assert.deepEqual(labels(python(LIST, "Project", dir, "needle")), ["src/main.js:2: needle here"]);
});

test("Hangul is found however the disk spells it", () => {
  for (const q of ["보고서", "보고서".normalize("NFD")]) assert.deepEqual(labels(python(LIST, "Folder", dir, q)), ["보고서.txt"]);
  assert.deepEqual(labels(python(LIST, "Folder", dir, "메모")), ["메모.txt"]);
  assert.deepEqual(labels(python(LIST, "Project", dir, "회의록")), ["메모.txt:1: 회의록"]);
  const [, path] = python(LIST, "Folder", dir, "보고서")[0];
  assert.equal(path, join(dir, "보고서.txt".normalize("NFD")), "the path stays as the disk spells it");
});

test("the Address popup: the folders a typed path begins", () => {
  assert.deepEqual(python(FOLDERS, `${dir}/s`, dir).dirs, [join(dir, "src")]);
  assert.deepEqual(python(FOLDERS, `${dir}/한글`, dir).dirs, [join(dir, "한글폴더".normalize("NFD"))]);
});

test("a named pipe, which would wait for a writer, is not read", () => {
  execFileSync("mkfifo", [join(dir, "src", "pipe")]);
  try {
    const quick = (...args) => JSON.parse(execFileSync("python3", ["-I", "-c", LIST, ...args], { encoding: "utf8", timeout: 5000 }));
    assert.deepEqual(labels(quick("Project", dir, "needle")), ["src/main.js:2: needle here"]);
    assert.deepEqual(labels(quick("Files", dir, join(dir, "src", "pipe"))).slice(1), ["(binary file - no preview)"]);
  } finally {
    rmSync(join(dir, "src", "pipe"));
  }
});

test("where a typed path leads", () => {
  assert.equal(resolve("src"), `d\n${join(dir, "src")}\n`);
  assert.equal(resolve(join(dir, "a.txt")), `f\n${join(dir, "a.txt")}\n`);
  assert.equal(resolve("nowhere"), "n\n");
});
