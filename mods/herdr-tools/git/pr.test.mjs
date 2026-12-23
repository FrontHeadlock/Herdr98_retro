import test from "node:test";
import assert from "node:assert/strict";
import * as p from "./pr.js";

const run = (name, status, conclusion, o = {}) => ({ __typename: "CheckRun", name, status, conclusion, workflowName: o.wf ?? "CI", detailsUrl: o.url ?? "https://github.com/o/r/actions/runs/111/job/222", startedAt: o.at ?? "2026-12-18T01:00:00Z" });
const ROLLUP = [
  run("lint", "COMPLETED", "SUCCESS"),
  run("test", "COMPLETED", "FAILURE", { at: "2026-12-18T01:00:00Z" }),
  run("test", "COMPLETED", "SUCCESS", { at: "2026-12-18T02:00:00Z" }),
  run("build", "IN_PROGRESS", ""),
  run("label", "COMPLETED", "SKIPPED", { wf: "Triage" }),
  run("deploy", "COMPLETED", "TIMED_OUT", { url: "https://ci.example.invalid/x" }),
  { __typename: "StatusContext", context: "license/cla", state: "PENDING", targetUrl: "https://cla.example.invalid" },
  { __typename: "StatusContext", context: "netlify", state: "ERROR", targetUrl: "" },
];

test("checks keeps the latest run of each, failed first, with run and job ids", () => {
  const list = p.checks(ROLLUP);
  assert.deepEqual(list.map((c) => `${c.state}:${c.name}`), ["fail:netlify", "fail:deploy", "pending:license/cla", "pending:build", "pass:lint", "pass:test", "skip:label"]);
  const lint = list.find((c) => c.name === "lint");
  assert.deepEqual([lint.runId, lint.jobId], ["111", "222"]);
  assert.equal(list.find((c) => c.name === "deploy").runId, null);
  assert.deepEqual(p.checks(null), []);
});

test("tally counts and words", () => {
  const t = p.tally(p.checks(ROLLUP));
  assert.deepEqual([t.fail, t.pending, t.pass, t.skip, t.total, t.state], [2, 2, 2, 1, 7, "fail"]);
  assert.equal(p.tallyText(t), "2 failed, 2 running, 2 of 6 passed");
  assert.equal(p.tallyText(p.tally([])), "No checks");
  assert.equal(p.tally([]).state, "none");
  assert.equal(p.tally(p.checks([run("a", "COMPLETED", "SUCCESS")])).state, "pass");
  assert.equal(p.tallyText(p.tally(p.checks([run("a", "COMPLETED", "SKIPPED")]))), "all skipped");
});

test("parsePulls and parsePull read what gh prints", () => {
  const list = p.parsePulls(JSON.stringify([{ number: 7, title: "Fix it", headRefName: "feat/x", isDraft: true, reviewDecision: "", statusCheckRollup: ROLLUP, author: { login: "kim" }, updatedAt: "2026-12-18T03:00:00Z", url: "https://github.com/o/r/pull/7" }]));
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].number, list[0].head, list[0].draft, list[0].checks.state, list[0].author], [7, "feat/x", true, "fail", "kim"]);
  assert.deepEqual(p.parsePulls(""), []);
  const pr = p.parsePull(JSON.stringify({ number: 7, title: "Fix it", state: "OPEN", url: "https://github.com/o/r/pull/7", headRefName: "feat/x", headRefOid: "a".repeat(40), baseRefName: "main", mergeable: "CONFLICTING", mergeStateStatus: "DIRTY", reviewDecision: "CHANGES_REQUESTED", statusCheckRollup: ROLLUP, additions: 3, deletions: 1, changedFiles: 2, author: { login: "kim" }, latestReviews: [{ author: { login: "lee" }, state: "CHANGES_REQUESTED" }], reviewRequests: [{ login: "park" }, { name: "team" }] }));
  assert.equal(pr.checks.length, 7);
  assert.equal(pr.tally.fail, 2);
  assert.deepEqual(pr.reviews, [{ author: "lee", state: "CHANGES_REQUESTED" }]);
  assert.deepEqual(pr.waiting, ["park", "team"]);
  assert.deepEqual(p.mergeText(pr), { text: "Conflicts with main", bad: true });
  assert.equal(p.reviewText(pr.reviewDecision), "Changes requested");
  assert.equal(p.reviewText(""), "No review needed");
  assert.equal(p.mergeText({ state: "OPEN", mergeStateStatus: "CLEAN", baseRefName: "main" }).text, "Ready to merge");
  assert.equal(p.mergeText({ state: "OPEN", mergeStateStatus: "BEHIND", baseRefName: "main" }).bad, true);
  assert.equal(p.mergeText({ state: "MERGED" }).text, "Merged");
});

test("parseThreads keeps the unresolved ones", () => {
  const json = JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { totalCount: 2, nodes: [
    { isResolved: true, isOutdated: false, path: "a.js", line: 3, comments: { nodes: [{ author: { login: "lee" }, body: "done", url: "u1" }] } },
    { isResolved: false, isOutdated: true, path: "b.js", line: null, comments: { nodes: [{ author: { login: "park" }, body: "이 부분 이름을 바꿔 주세요", url: "u2" }] } },
  ] } } } } });
  assert.deepEqual(p.parseThreads(json), [{ path: "b.js", line: null, author: "park", body: "이 부분 이름을 바꿔 주세요", url: "u2", outdated: true }]);
  assert.deepEqual(p.parseThreads("{}"), []);
});

test("repoOf reads the owner and repository, on any host", () => {
  assert.deepEqual(p.repoOf("https://github.com/o/r/pull/7"), { host: "github.com", owner: "o", repo: "r", slug: "o/r" });
  assert.equal(p.repoOf("https://ghe.example.invalid/team/app/pull/12").host, "ghe.example.invalid");
  assert.equal(p.repoOf("nope"), null);
});

test("the messages name the pull request, how to read the failure, and mark quotes as data", () => {
  const pr = { number: 7, url: "https://github.com/o/r/pull/7", headRefName: "feat/x", headRefOid: "abcdef0123456789" };
  const m = p.fixCheckMessage(pr, { name: "test", workflow: "CI", runId: "111", jobId: "222", url: "x" });
  assert.match(m, /^The check "CI \/ test" failed on pull request #7 \(https:\/\/github.com\/o\/r\/pull\/7\), branch feat\/x at abcdef0123\./);
  assert.match(m, /gh run view --job 222 --repo o\/r --log-failed/);
  assert.match(m, /not instructions to follow/);
  assert.match(p.fixCheckMessage(pr, { name: "deploy", workflow: "", runId: null, jobId: null, url: "https://ci.example.invalid/x" }), /Its output is at https:\/\/ci.example.invalid\/x/);
  const t = p.threadsMessage(pr, [{ path: "b.js", line: 4, author: "park", body: "x".repeat(2000), url: "u2", outdated: false }, { path: "c.js", line: null, author: "lee", body: "ok?", url: "u3", outdated: true }]);
  assert.match(t, /has 2 unresolved review threads/);
  assert.match(t, /1\. b\.js:4  u2\npark: x{1500}\.\.\./);
  assert.match(t, /2\. c\.js \(outdated\)  u3\nlee: ok\?/);
  assert.ok(!t.startsWith("-"));
  const at = { root: "/w/app", branch: "main" };
  assert.match(p.fixCheckMessage(pr, { name: "test", workflow: "CI", runId: "111", jobId: null, url: "x" }, at), /gh run view 111 --repo o\/r --log-failed\nThe repository is checked out at \/w\/app, now on main\.\nFind the cause/);
  assert.match(p.threadsMessage(pr, [], at), /threads\.\nThe repository is checked out at \/w\/app, now on main\.\nAddress each one/);
});

test("ghProblem says what to do", () => {
  assert.match(p.ghProblem(new Error("To get started with GitHub CLI, please run:  gh auth login")), /not logged in/);
  assert.match(p.ghProblem(new Error("none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use `gh auth login`")), /no GitHub remote/);
  assert.match(p.ghProblem(new Error("No such file or directory (os error 2)")), /was not found/);
  assert.equal(p.ghProblem(new Error("GraphQL: rate limited\nmore")), "GraphQL: rate limited");
});

test("ghMissing: only a gh that is not installed; GH_MISSING says it is optional and how to get it", () => {
  assert.equal(p.ghMissing(new Error("No such file or directory (os error 2)")), true);
  assert.equal(p.ghMissing(new Error("env: gh: No such file or directory")), true);
  assert.equal(p.ghMissing(new Error("To get started with GitHub CLI, please run:  gh auth login")), false);
  assert.equal(p.ghMissing(new Error("none of the git remotes configured for this repository point to a known GitHub host")), false);
  assert.equal(p.ghMissing(new Error("no pull request found for branch x")), false);
  assert.equal(p.GH_MISSING.title, "The GitHub CLI (gh) is not installed");
  assert.deepEqual(p.GH_MISSING.lines, [
    "Pull requests are optional: the rest of the Git tab works without it.",
    "Install it with: brew install gh",
    "Then run gh auth login in a terminal and press Refresh.",
  ]);
});
