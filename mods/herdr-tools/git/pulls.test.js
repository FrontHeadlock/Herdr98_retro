// The Git tab's PRs view when the GitHub CLI is not installed: an explanation in place of the list, not a red
// error. Loads the real pulls.js on the test host. tools/test.sh mods/herdr-tools/git/pulls.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadModule, flush, texts } from "../../../tools/test-support/host-harness.js";

const host = new Host();
const REPO = { on: null, root: "/home/user-1/repo", head: "abc1234", branch: { name: "main" } };
const u = (n) => n;
let PullsView;

before(async () => {
  host.installGlobals();
  ({ PullsView } = await loadModule(fileURLToPath(new URL("./pulls.js", import.meta.url)), host));
});
beforeEach(() => { host.reset(); host.installGlobals(); });
afterEach(() => host.restoreGlobals());

const colors = (tree, out = []) => {
  if (tree && typeof tree === "object") { if (tree.attrs?.text_color) out.push(tree.attrs.text_color); for (const el of tree.elements ?? []) colors(el, out); }
  return out;
};
async function read(result) {
  const view = new PullsView();
  view.sync(host.cx, REPO, true);
  await flush();
  for (const c of host.calls.filter((x) => !x.settled)) c.settle(result);
  await flush();
  return view;
}

test("without gh the view says what is missing, that it is optional, and how to get it", async () => {
  const view = await read({ code: 127, stdout: "", stderr: "env: gh: No such file or directory" });
  const parts = view.render(u, REPO), words = parts.flatMap((p) => texts(p));
  assert.deepEqual(words, [
    "The GitHub CLI (gh) is not installed",
    "Pull requests are optional: the rest of the Git tab works without it.",
    "Install it with: brew install gh",
    "Then run gh auth login in a terminal and press Refresh.",
  ], host.debug());
  assert.deepEqual(parts.flatMap((p) => colors(p)), [], "an ordinary state: nothing is colored as an error");
});

test("gh that is not logged in is still an error, in red", async () => {
  const view = await read({ code: 4, stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login" });
  const parts = view.render(u, REPO), words = parts.flatMap((p) => texts(p));
  assert.deepEqual(words, ["The GitHub CLI is not logged in. Run `gh auth login` in a terminal, then Refresh."]);
  assert.deepEqual(parts.flatMap((p) => colors(p)), ["#800000"]);
});

// ---- what could not be read is said, not shown as "none"

const LIST = [{ number: 7, title: "Fix it", headRefName: "main", isDraft: false, reviewDecision: "", statusCheckRollup: [], author: { login: "kim" }, updatedAt: "2026-12-18T03:00:00Z", url: "https://github.com/o/r/pull/7" }];
const VIEW = { ...LIST[0], state: "OPEN", headRefOid: "a".repeat(40), baseRefName: "main", mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", additions: 1, deletions: 0, changedFiles: 1, latestReviews: [], reviewRequests: [] };
const THREAD = { isResolved: false, isOutdated: false, path: "b.js", line: 3, comments: { nodes: [{ author: { login: "park" }, body: "Rename this", url: "u2" }] } };
const ok = (value) => ({ code: 0, stdout: JSON.stringify(value), stderr: "" });
// The view with its list and pull request read; `threads` answers the GraphQL query for the review threads.
async function readPull(threads) {
  const view = new PullsView();
  view.sync(host.cx, REPO, true);
  for (let i = 0; i < 6; i++) {
    await flush();
    for (const c of host.calls.filter((x) => !x.settled)) {
      const [a, b] = c.raw.args;
      c.settle(a === "api" ? threads : b === "list" ? ok(LIST) : ok(VIEW));
    }
  }
  return view.render(u, REPO).flatMap((p) => texts(p));
}
const answer = (nodes) => ok({ data: { repository: { pullRequest: { reviewThreads: { totalCount: nodes.length, nodes } } } } });

test("review threads: how many are open, or that there are none", async () => {
  assert.ok((await readPull(answer([THREAD]))).includes("1 unresolved"));
  const { args } = host.calls.find((c) => c.raw.args[0] === "api").raw;
  assert.deepEqual(args.slice(-6), ["-f", "o=o", "-f", "r=r", "-F", "n=7"], "gh reads a -F name of digits only as a number");
  host.calls.length = 0;
  assert.ok((await readPull(answer([]))).includes("None unresolved"));
});

test("review threads that could not be read are not called resolved", async () => {
  const words = await readPull({ code: 1, stdout: "", stderr: "HTTP 502: Bad Gateway" });
  assert.ok(words.includes("Could not be read"), words.join(" | "));
  assert.ok(!words.includes("None unresolved"));
  assert.ok(words.includes("Checks"), "the rest of the pull request is still shown");
});

// ---- a message for an agent, and another repository while gh is still answering

test("a message is not typed into a terminal whose agent has ended: a shell may be there now", async () => {
  const sent = [], view = new PullsView();
  host.hc = async (args) => { sent.push(args); return ok({}); };
  host.panes = () => [{ pane: "p1", cwd: REPO.root }];
  host.agents = () => [{ address: "t7", pane: "p1", status: "idle", program: { name: "Claude Code" } }];
  const ask = async () => { view.ask(host.cx, REPO, "threads", "`touch /tmp/x`"); await flush(); };
  const send = async () => { view.send(host.cx, REPO); await flush(); return view.notice; };
  await ask();
  assert.equal(await send(), "Sent to Claude Code.");
  await ask();
  host.agents = () => [];
  assert.equal(await send(), "Not sent: That agent is no longer running.");
  assert.deepEqual(sent, [["send", "t7", "`touch /tmp/x`"]]);
});

test("another repository while gh still answers for the first: its pull requests are not shown there", async () => {
  const view = new PullsView(), other = { ...REPO, root: "/home/user-1/other" };
  view.sync(host.cx, REPO);
  view.sync(host.cx, other);
  for (const answers of [ok(LIST), ok(VIEW), answer([])]) { await flush(); host.calls.at(-1).settle(answers); }
  await flush();
  assert.deepEqual(view.render(u, other).flatMap((p) => texts(p)), ["Asking GitHub..."]);
  view.sync(host.cx, other);
  await flush();
  assert.equal(host.calls.at(-1).raw.options.cwd, other.root, "and its own are asked for at once");
});
