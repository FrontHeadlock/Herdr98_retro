import test from "node:test";
import assert from "node:assert/strict";
import { expand, tilde, folders, launch, summary } from "./plan.js";

const H = "/Users/me";
const claude = { name: "Claude Code", run: ["claude"] };

test("expand and tilde", () => {
  assert.equal(expand(" ~/work/app/ ", H), "/Users/me/work/app");
  assert.equal(expand("~", H), "/Users/me");
  assert.equal(expand("/", H), "/");
  assert.equal(expand("/tmp//", H), "/tmp");
  assert.equal(expand("", H), "");
  assert.equal(tilde("/Users/me/work", H), "~/work");
  assert.equal(tilde("/Users/me", H), "~");
  assert.equal(tilde("/Users/meow", H), "/Users/meow");
});

test("folders: asked first, then the focused terminal's, then the spaces', each once", () => {
  const list = folders({ asked: "/repo/wt", focused: "/repo", home: H,
    spaces: [{ name: "~", folder: H }, { name: "app", folder: "/repo" }, { name: "far", folder: "/srv", machine: "box" }] });
  assert.deepEqual(list.map((f) => f.path), ["/repo/wt", "/repo", "/Users/me"]);
  assert.equal(list[2].label, "Home");
  assert.equal(list[0].from, "asked");
});

test("folders: another machine's spaces only, and no local home", () => {
  const list = folders({ focused: "/srv/api", on: "box", home: H, spaces: [{ name: "~", folder: H }, { name: "far", folder: "/srv", machine: "box" }] });
  assert.deepEqual(list.map((f) => f.path), ["/srv/api", "/srv"]);
});

test("launch: a new tab with a first message", () => {
  const r = launch({ agent: claude, folder: "/repo", task: " 로그인 버그를 고쳐줘\r\n둘째 줄 ", place: "tab", space: "sp1" });
  assert.deepEqual(r, { command: "tab.new", args: { folder: "/repo", argv: ["claude"], task: "로그인 버그를 고쳐줘\n둘째 줄", name: "Claude Code", space: "sp1" } });
});

test("launch: in the background, and with no message", () => {
  const r = launch({ agent: claude, folder: "/repo", task: "  ", place: "tab", background: true });
  assert.deepEqual(r.args, { folder: "/repo", argv: ["claude"], focus: false, name: "Claude Code" });
});

test("launch: a new space, on this computer or another", () => {
  assert.deepEqual(launch({ agent: claude, folder: "/repo", task: "go", place: "space", name: " api " }),
    { command: "space.new", args: { folder: "/repo", argv: ["claude"], task: "go", name: "api", tab: "Claude Code", machine: "" } });
  assert.equal(launch({ agent: claude, folder: "/srv", place: "space", on: "box" }).args.machine, "box");
  assert.equal("name" in launch({ agent: claude, folder: "/srv", place: "space" }).args, false);
});

test("launch: a message that begins with a dash is not an option", () => {
  assert.equal(launch({ agent: claude, folder: "/repo", task: "--help me", place: "tab" }).args.task, " --help me");
});

test("launch: says what is missing", () => {
  assert.throws(() => launch({ folder: "/repo" }), /Choose an agent/);
  assert.throws(() => launch({ agent: { name: "x", run: [] }, folder: "/repo" }), /Choose an agent/);
  assert.throws(() => launch({ agent: claude, folder: "repo" }), /full path/);
  assert.throws(() => launch({ agent: claude, folder: "" }), /full path/);
});

test("launch does not share the agent's argv", () => {
  const r = launch({ agent: claude, folder: "/repo", place: "tab" });
  r.args.argv.push("x");
  assert.deepEqual(claude.run, ["claude"]);
});

test("summary", () => {
  assert.equal(summary({ agent: claude, folder: "/Users/me/app", place: "tab", background: true }, "Home", H), "Claude Code in ~/app, a new tab in Home, in the background");
  assert.equal(summary({ agent: claude, folder: "/repo", place: "space", name: "api" }, "Home", H), 'Claude Code in /repo, a new space "api"');
  assert.equal(summary({ agent: claude, folder: "/repo", place: "tab" }, "Home", H, { tab: "window", space: "folder" }), "Claude Code in /repo, a new window in Home");
});

// ---- several agents, worktrees, limits
import { jobs, summaryAll, usageOf, usageLines } from "./plan.js";

const cl = { key: "claude", name: "Claude Code", run: ["claude"] }, cx = { key: "codex", name: "Codex", run: ["codex"] };

test("jobs: one agent is the single start", () => {
  const j = jobs({ agents: [cl], folder: "/repo", task: "go", place: "tab", space: "sp1" });
  assert.equal(j.length, 1);
  assert.deepEqual(j[0].args, { folder: "/repo", argv: ["claude"], task: "go", name: "Claude Code", space: "sp1" });
  assert.equal(j[0].wait, false);
  assert.throws(() => jobs({ agents: [], folder: "/repo" }), /Choose an agent/);
});

test("jobs: several as tabs, only the first may take the view", () => {
  const j = jobs({ agents: [cl, cx], folder: "/repo", task: "go", place: "tab", space: "sp1" });
  assert.deepEqual(j.map((x) => [x.command, x.args.name, x.args.focus]), [["tab.new", "Claude Code", undefined], ["tab.new", "Codex", false]]);
  assert.equal(jobs({ agents: [cl, cx], folder: "/repo", place: "tab", background: true })[0].args.focus, false);
});

test("jobs: several in one new space, the others wait for it", () => {
  const j = jobs({ agents: [cl, cx], folder: "/repo", task: "go", place: "space", name: "cmp" });
  assert.deepEqual(j[0], { agent: cl, tree: null, command: "space.new", args: { folder: "/repo", argv: ["claude"], task: "go", name: "cmp", tab: "Claude Code", machine: "" }, wait: false });
  assert.equal(j[1].command, "tab.new");
  assert.equal(j[1].wait, true);
  assert.deepEqual(j[1].args, { folder: "/repo", argv: ["codex"], task: "go", focus: false, name: "Codex" });
});

test("jobs: with worktrees each agent starts in its own checkout", () => {
  const worktree = { trees: { claude: { branch: "fix-claude", path: "/w/app/fix-claude" }, codex: { branch: "fix-codex", path: "/w/app/fix-codex" } } };
  const tabs = jobs({ agents: [cl, cx], folder: "/repo", task: "go", place: "tab", space: "sp1", worktree });
  assert.deepEqual(tabs.map((x) => x.args.folder), ["/w/app/fix-claude", "/w/app/fix-codex"]);
  assert.deepEqual(tabs[1].tree, { branch: "fix-codex", path: "/w/app/fix-codex" });
  const sp = jobs({ agents: [cl, cx], folder: "/repo", place: "space", name: "cmp", worktree });
  assert.deepEqual(sp.map((x) => [x.command, x.args.name, x.wait]), [["space.new", "cmp (Claude Code)", false], ["space.new", "cmp (Codex)", false]]);
  assert.equal("name" in jobs({ agents: [cl], folder: "/repo", place: "space", worktree }).at(0).args, false);
  assert.throws(() => jobs({ agents: [cl, cx], folder: "/repo", place: "tab", worktree: { trees: { claude: worktree.trees.claude } } }), /no worktree planned for Codex/);
});

test("summaryAll", () => {
  assert.equal(summaryAll({ agents: [cl], folder: "/Users/me/app", place: "tab" }, "Home", H), "Claude Code in ~/app, a new tab in Home");
  assert.equal(summaryAll({ agents: [cl, cx], folder: "/repo", place: "tab", background: true }, "Home", H), "Claude Code and Codex in /repo, a new tab each in Home, in the background");
  assert.equal(summaryAll({ agents: [cl, cx], folder: "/repo", place: "space", name: "cmp" }, "Home", H), 'Claude Code and Codex in /repo, together in a new space "cmp"');
  assert.equal(summaryAll({ agents: [cl, cx], folder: "/repo", place: "space", worktree: {} }, "Home", H, { tab: "window", space: "folder" }), "Claude Code and Codex each in a new worktree, a new folder each");
  assert.equal(summaryAll({ agents: [cl], folder: "/repo", place: "tab", worktree: {} }, "Home", H), "Claude Code in a new worktree, a new tab in Home");
});

const report = { providers: [
  { family: "claude", status: "ok", inUse: true, windows: [{ tag: "5h", usedPercentage: 93, resetIn: "41m" }, { tag: "7d", usedPercentage: 10 }] },
  { family: "claude", status: "ok", inUse: false, windows: [{ tag: "5h", usedPercentage: 99 }] },
  { family: "codex", status: "stale", inUse: false, windows: [{ windowMinutes: 300, usedPercentage: 95, resetIn: "" }] },
  { family: "grok", status: "needs-login", windows: [] },
] };

test("usageOf: the account in use, the 5-hour window, and nothing when unsure", () => {
  assert.deepEqual(usageOf(report, "claude"), { used: 93, resetIn: "41m", stale: false });
  assert.deepEqual(usageOf(report, "codex"), { used: 95, resetIn: "", stale: true });
  assert.equal(usageOf(report, "grok"), null);
  assert.equal(usageOf(report, "gemini"), null);
  assert.equal(usageOf(null, "claude"), null);
});

test("usageLines: a warning at 90% of a fresh reading, the warning first", () => {
  const lines = usageLines(report, [cx, cl, { key: "gemini", name: "Gemini" }]);
  assert.deepEqual(lines, [
    { warn: true, text: "Claude Code has used 93% of its 5-hour limit, resets in 41m: it may stop before it is done." },
    { warn: false, text: "Codex: 95% of the 5-hour limit used, as last seen." },
  ]);
  assert.deepEqual(usageLines({ providers: [{ family: "claude", status: "ok", windows: [{ tag: "5h", usedPercentage: 29, resetIn: "3h 41m" }] }] }, [cl]),
    [{ warn: false, text: "Claude Code: 29% of the 5-hour limit used, resets in 3h 41m." }]);
});

// ---- found in review, 2026-12-19
test("expand: one spelling of a folder", () => {
  assert.equal(expand("/tmp/a//b/", "/Users/me"), "/tmp/a/b");
  assert.equal(expand("/a/./b/.", "/Users/me"), "/a/b");
  assert.equal(expand("~//x", "/Users/me"), "/Users/me/x");
  assert.equal(expand("/", "/Users/me"), "/");
  assert.equal(expand("/a/.hidden/..b", "/Users/me"), "/a/.hidden/..b");
});

test("folders: a space without a folder is given as ~, and no focused folder for another space", () => {
  const got = folders({ asked: "~", focused: null, spaces: [{ name: "~", folder: "", machine: null }], on: null, home: "/Users/me" });
  assert.equal(got[0].path, "/Users/me");
});

test("jobs: the agents left after a partial start keep their own space names", () => {
  const a = { key: "codex", name: "Codex", run: ["codex"] };
  const one = jobs({ agents: [a], folder: "/r", place: "space", name: "Try", several: true, worktree: { trees: { codex: { branch: "fix-codex", path: "/w/app/fix-codex" } } } });
  assert.equal(one[0].args.name, "Try (Codex)");
});
