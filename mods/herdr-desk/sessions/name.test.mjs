// What a row of Sessions is called. node --test mods/herdr-desk/sessions/name.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { rowName, taskTitle } from "./name.js";

const CLAUDE = { key: "claude", name: "Claude Code", agent: true, shell: false };
const CODEX = { key: "codex", name: "Codex", agent: true, shell: false };
const ZSH = { key: "shell", name: "zsh", agent: false, shell: true };
const LAUNCHED = ["DOS Prompt", "Claude Code", "Codex", "Pi"];
// Panes as Herdr gives them on a Mac (herdr-app 0.1.21): title is what the program wrote there.
const claude = (title, more = {}) => ({ program: CLAUDE, app: "claude-code", status: "idle", name: null, title, ...more });
const tab = (name, named = true) => ({ name, named });

test("an agent's row is called what the agent says it is working on", () => {
  assert.deepEqual(rowName(claude("로그인 화면 수정 계획"), tab("Claude Code"), LAUNCHED), { name: "로그인 화면 수정 계획", task: true });
  // A tab nobody named is called by its place.
  assert.deepEqual(rowName(claude("Fix the login form"), tab("2", false), LAUNCHED), { name: "Fix the login form", task: true });
  // Typed into a DOS Prompt tab, the agent is still what the row is about.
  assert.deepEqual(rowName(claude("Fix the login form"), tab("DOS Prompt"), LAUNCHED), { name: "Fix the login form", task: true });
  // Codex writes the project there unless its /title lists more: still more than "Codex".
  assert.deepEqual(rowName({ program: CODEX, app: "codex", status: "idle", title: "Herdr98_retro" }, tab("Codex"), LAUNCHED), { name: "Herdr98_retro", task: true });
});

test("a name the person gave comes first: the pane's, then the tab's", () => {
  assert.deepEqual(rowName(claude("Fix the login form", { name: "review" }), tab("login"), LAUNCHED), { name: "review", task: false });
  assert.deepEqual(rowName(claude("Fix the login form"), tab("login"), LAUNCHED), { name: "login", task: false });
  // "Pi" is what the Start menu calls a tab, "pi" is what a person wrote.
  assert.deepEqual(rowName(claude("Fix the login form"), tab("pi"), LAUNCHED), { name: "pi", task: false });
  // Start > Run calls the tab by the command.
  assert.deepEqual(rowName(claude("Fix the login form"), tab("claude"), LAUNCHED), { name: "Fix the login form", task: true });
  // One agent's tab with another agent in it now: the tab's name is still a launcher's.
  assert.deepEqual(rowName({ program: CODEX, app: "codex", status: "idle", title: "Port the parser" }, tab("Claude Code"), LAUNCHED), { name: "Port the parser", task: true });
});

test("a title that says nothing new is not a task", () => {
  for (const title of ["", "   ", "Claude Code", "claude", "claude-code", "me@mac:~/work", "me@mac: ~/work", null, undefined]) assert.equal(taskTitle(claude(title)), "", String(title));
  assert.deepEqual(rowName(claude("Claude Code"), tab("Claude Code"), LAUNCHED), { name: "Claude Code", task: false });
  assert.deepEqual(rowName(claude(""), tab("3", false), LAUNCHED), { name: "Claude Code", task: false });
});

test("the mark an agent puts before its title is not part of the name", () => {
  for (const title of ["\u2733 Fix the login form", "\u2810 Fix the login form", "* Fix the login form", "  Fix the login form  "]) assert.equal(taskTitle(claude(title)), "Fix the login form", title);
  // Only at the start: the words keep their own signs.
  assert.equal(taskTitle(claude("PR #1 * 2 \u2733 done")), "PR #1 * 2 \u2733 done");
  assert.equal(taskTitle(claude("user@example.com: fix the invite mail")), "user@example.com: fix the invite mail");
});

test("what a title hides, turns around or repeats without end stays out of the row", () => {
  assert.equal(taskTitle(claude("\u200b\u200b")), "");
  assert.equal(taskTitle(claude("Fix\u202e the\n login\u0007 form")), "Fix the login form");
  // Cut between characters: half of one is not text.
  assert.equal(taskTitle(claude("\u{1f600}".repeat(5000))), "\u{1f600}".repeat(200));
});

test("a shell and a program that reports nothing keep the names they had", () => {
  const shell = { program: ZSH, app: null, status: null, name: null, title: "me@mac:~" };
  assert.equal(taskTitle(shell), "");
  assert.deepEqual(rowName(shell, tab("DOS Prompt"), LAUNCHED), { name: "DOS Prompt", task: false });
  assert.deepEqual(rowName(shell, tab("1", false), LAUNCHED), { name: "zsh", task: false });
  // The agent left and its shell is back in the tab the launcher called "Claude Code".
  assert.deepEqual(rowName(shell, tab("Claude Code"), LAUNCHED), { name: "Claude Code", task: false });
  const vim = { program: { key: "nvim", name: "Neovim", agent: false, shell: false }, app: null, status: null, title: "README.md" };
  assert.deepEqual(rowName(vim, tab("4", false), LAUNCHED), { name: "Neovim", task: false });
  assert.deepEqual(rowName({ title: "" }, tab("5", false)), { name: "Terminal", task: false });
});
