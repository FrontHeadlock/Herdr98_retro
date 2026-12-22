// Reading a repository through the app: where the focused terminal is, which repository that folder is in, its
// changed files (scan) and one file's diff (fileDiff). Reads only: nothing here changes the index or the tree.
// Both of the mod's views (the Git tab and the diff window) use it; the last scan of each repository is kept in
// one store for the VM, so opening a diff does not read the status a second time.

import { exec, hc, knownAgents, agents, readTextFile, watchFolder, spaces, panes, focused, layout, shared, setShared, run, nextCommand, window as appWindow } from "herdr";
import { READ, STATUS, parseStatus, parseNumstat, withStats, dropChanged } from "./git.js";
import * as diff from "./diff.js";
import { LIST_FIELDS, VIEW_FIELDS, THREADS_QUERY, parsePulls, parsePull, parseThreads, repoOf } from "./pr.js";
import { LOG_FORMAT, REF_FORMAT, oid, parseLog, parseNameStatus, parseRefs, parseWorktrees } from "./history.js";

export const MOD = "herdr-tools", PART = "git";
/** Shared state: what the diff window shows ({ root, on, path, n } or null), whether it hides the terminal, the marks. */
export const OPEN = "desk-git.open", FULL = "desk-git.full", VIEWED = "desk-git.viewed";
/** Shared state: the folder the Git tab stays on ({ cwd, on }) instead of following the focused terminal, or null. */
export const PIN = "desk-git.pin";
/** Shared state: the Git tab's view, "changes" | "history" | "branches". */
export const VIEW = "desk-git.view";
/** Shared state: what a confirm dialog last did, { kind: "commit" | "pull" | "push", root, on, n, sha, branch, text }: the Git tab reads the repository again and says so. */
export const DONE = "desk-git.done";
const VIEWER_COMMANDS = ["next", "prev", "viewed", "full", "refresh", "close", "stage"];
/** The layout blocks' ids: the diff window, and the terminal beside it. */
export const DIFF_BLOCK = "git-diff";
const TIMEOUT = 20000;

const store = (globalThis[Symbol.for("desk-git.store.v2")] ??= { scans: new Map(), roots: new Map(), commits: new Map() });
const repoKey = (root, on) => JSON.stringify([on ?? null, root]);

/**
 * Where the focused terminal is: { cwd, on, space }. While a mod has the keyboard (the diff window, a dialog)
 * there is no focused terminal: `prev` is kept as long as the space is the same.
 */
export function location(prev) {
  const space = spaces().find((s) => s.active), f = focused();
  if (f && !f.pane && !f.terminal && prev && prev.space === (space?.id ?? null)) return prev;
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f && f.pane === null && f.terminal ? (f.terminal.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on: on ?? null, space: space?.id ?? null };
}

/** The top folder of the repository `cwd` is in, or null. Remembered for 30 s per folder. */
export async function findRoot(cwd, on) {
  const key = repoKey(cwd, on), hit = store.roots.get(key), now = Date.now();
  if (hit && now - hit.at < 30000) return hit.root;
  let root = null;
  try {
    const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on, timeout: TIMEOUT });
    if (r.code === 0) root = r.stdout.trim() || null;
  } catch { /* no git there, or the folder is gone: not in a repository */ }
  if (store.roots.size > 200) store.roots.clear();
  store.roots.set(key, { root, at: now });
  return root;
}

/** The last scan of a repository, when it is at most `maxAge` ms old. */
export function latest(root, on, maxAge = Infinity) {
  const s = store.scans.get(repoKey(root, on));
  return s && Date.now() - s.at <= maxAge ? s : null;
}

/**
 * Reads a repository's status: { root, on, branch, files, total, hasHead, at, ms }. Files carry their line counts
 * against HEAD (staged and not staged together). Throws what git says when it fails.
 */
export async function scan(root, on) {
  const started = Date.now();
  const git = (args) => exec("git", [...READ, ...args], { cwd: root, on, timeout: TIMEOUT });
  const status = await exec("git", STATUS, { cwd: root, on, timeout: TIMEOUT });
  if (status.code !== 0) throw new Error((status.stderr || status.stdout || "git status failed").trim());
  const parsed = parseStatus(status.stdout);
  const tracked = parsed.files.some((f) => !f.fresh);
  const tip = parsed.branch.unborn ? null : await git(["rev-parse", "--verify", "--quiet", "HEAD"]);
  const hasHead = tip?.code === 0, head = hasHead ? tip.stdout.trim() : null;
  const outs = [];
  if (tracked) {
    const runs = hasHead ? [["diff", "HEAD", "--numstat", "-z", "--no-renames"]] : [["diff", "--cached", "--numstat", "-z", "--no-renames"], ["diff", "--numstat", "-z", "--no-renames"]];
    for (const args of runs) {
      const r = await git(args);
      if (r.code !== 0) throw new Error((r.stderr || "git diff failed").trim());
      outs.push(r.stdout);
    }
  }
  const finished = Date.now();
  const state = { root, on: on ?? null, branch: parsed.branch, files: withStats(parsed.files, parseNumstat(...outs)), total: parsed.total, hasHead, head, at: finished, ms: finished - started };
  if (store.scans.size > 50) store.scans.clear();
  store.scans.set(repoKey(root, on), state);
  return state;
}

/**
 * One file's change against HEAD: { hunks, binary, cut, conflict, note, raw }. `note` says why there are no rows
 * (binary, unreadable, in conflict); `raw` holds a conflicted file's combined diff as plain lines.
 */
export async function fileDiff(state, file) {
  const { root, on } = state;
  if (file.fresh || (!state.hasHead && file.status === "A")) {
    let text = null;
    try { text = await readTextFile(`${root}/${file.path}`, { on }); } catch { /* the note below says it cannot be shown */ }
    if (text === null) return { ...diff.added(""), note: "Cannot show this file (binary, larger than 1 MB, or unreadable)." };
    if (text.includes("\0")) return { ...diff.added(""), binary: true, note: "Binary file: no text to show." };
    return diff.added(text);
  }
  const r = await exec("git", [...READ, "diff", ...(state.hasHead ? ["HEAD"] : []), "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--", file.path], { cwd: root, on, timeout: TIMEOUT });
  if (r.code !== 0) throw new Error((r.stderr || "git diff failed").trim());
  const d = diff.parse(r.stdout);
  if (d.conflict) {
    const all = r.stdout.replace(/\n$/, "").split("\n"), first = all.findIndex((l) => l.startsWith("@@@"));
    return { ...d, note: "In conflict: both sides are shown as git prints them.", raw: all.slice(Math.max(0, first), Math.max(0, first) + diff.MOST).map(diff.showLine) };
  }
  if (!d.hunks.length) return { ...d, note: d.binary || file.binary ? "Binary file changed: no text to show." : file.status === "D" ? "File deleted (nothing to show)." : "No text change (mode or empty file)." };
  return d;
}

// ---- the past: commits, a commit's files, branches and worktrees

const run1 = async (root, on, args) => {
  const r = await exec("git", [...READ, "-c", "log.showSignature=false", ...args], { cwd: root, on, timeout: TIMEOUT });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `git ${args[0]} failed`).trim());
  return r.stdout;
};

/**
 * A page of a branch's commits, newest first: { commits, more }. `branch`: a local branch's short name, or null
 * for what is checked out. A repository without commits has none.
 */
export async function log(root, on, { branch = null, skip = 0, count = 100 } = {}) {
  const rev = branch ? `refs/heads/${branch}` : "HEAD";
  let out;
  try { out = await run1(root, on, ["log", "--decorate=full", `--format=${LOG_FORMAT}`, "-n", String(count + 1), `--skip=${skip}`, rev, "--"]); }
  catch (e) {
    // A branch without commits has no log. What git says is in the person's language: ask it instead.
    const there = await exec("git", [...READ, "rev-parse", "--verify", "--quiet", `${rev}^{commit}`], { cwd: root, on, timeout: TIMEOUT });
    if (there.code !== 0) return { commits: [], more: false };
    throw e;
  }
  const commits = parseLog(out);
  return { commits: commits.slice(0, count), more: commits.length > count };
}

/** The ids of the commits a branch (default: the checked out one) has that its upstream lacks: a Set, at most 500. */
export async function unpushed(root, on, branch = null) {
  try { return new Set((await run1(root, on, ["rev-list", "-n", "500", branch ? `refs/heads/${branch}@{upstream}..refs/heads/${branch}` : "@{upstream}..HEAD", "--"])).split("\n").filter(Boolean)); }
  catch { return new Set(); }
}

// The two trees a commit is read between: its first parent and itself, or --root for a first commit.
function between(c) {
  if (!oid(c?.sha) || (c.parent && !oid(c.parent))) throw new Error("Not a commit id");
  return c.parent ? [c.parent, c.sha] : ["--root", "--no-commit-id", c.sha];
}

/** The files a commit changed against its first parent, with their line counts. Remembered: a commit never changes. */
export async function commitFiles(root, on, c) {
  const key = JSON.stringify([on ?? null, root, c.sha, c.parent ?? null]), hit = store.commits.get(key);
  if (hit) return hit;
  const trees = between(c);
  const names = parseNameStatus(await run1(root, on, ["diff-tree", "-r", "-z", "--no-renames", "--name-status", ...trees, "--"]));
  const stats = parseNumstat(await run1(root, on, ["diff-tree", "-r", "-z", "--no-renames", "--numstat", ...trees, "--"]));
  const files = names.slice(0, 2000).map((f) => ({ ...f, add: stats[f.path]?.add ?? 0, del: stats[f.path]?.del ?? 0, binary: Boolean(stats[f.path]?.binary), fresh: false, staged: false }));
  if (store.commits.size > 200) store.commits.clear();
  store.commits.set(key, files);
  return files;
}

/** What a commit changed in one file: the same shape as fileDiff(). */
export async function commitDiff(root, on, c, file) {
  const d = diff.parse(await run1(root, on, ["diff-tree", "-p", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", ...between(c), "--", file.path]));
  if (!d.hunks.length) return { ...d, note: d.binary || file.binary ? "Binary file changed: no text to show." : file.status === "D" ? "File deleted (it was empty)." : "No text change (mode or empty file)." };
  return d;
}

/** The local branches (most recently committed first) and the repository's checkouts: { branches, worktrees }. */
export async function refs(root, on) {
  const branches = parseRefs(await run1(root, on, ["for-each-ref", "--sort=-committerdate", "--count=200", `--format=${REF_FORMAT}`, "refs/heads"]));
  let worktrees = [];
  try { worktrees = parseWorktrees(await run1(root, on, ["worktree", "list", "--porcelain"])); } catch { /* the branches still show; the view says the worktrees could not be read */ }
  return { branches, worktrees };
}

// ---- GitHub, through the `gh` CLI and its login. Reads only: lists and views, never a comment or a merge.

async function gh(root, on, args) {
  const r = await exec("gh", args, { cwd: root, on, timeout: 30000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "gh failed").trim());
  return r.stdout;
}

/** The repository's open pull requests, newest first (at most 30). */
export async function pulls(root, on) {
  return parsePulls(await gh(root, on, ["pr", "list", "--state", "open", "--limit", "30", "--json", LIST_FIELDS]));
}

/** One pull request with its checks, and its unresolved review threads (null if they can't be read). */
export async function pull(root, on, number) {
  const pr = parsePull(await gh(root, on, ["pr", "view", String(Number(number)), "--json", VIEW_FIELDS]));
  const repo = repoOf(pr.url);
  let threads = null;
  if (repo) {
    try {
      threads = parseThreads(await gh(root, on, ["api", "graphql", ...(repo.host === "github.com" ? [] : ["--hostname", repo.host]),
        "-f", `query=${THREADS_QUERY}`, "-f", `o=${repo.owner}`, "-f", `r=${repo.repo}`, "-F", `n=${pr.number}`])); // -F: a number
    } catch { /* the rest of the pull request still shows; the view says the threads could not be read */ }
  }
  return { ...pr, threads };
}

/**
 * Who can take a message about this repository: the agents running in it first, then the others, then one new
 * agent of each installed kind (local repositories). Each: { id, name, where, here, agent? | start? }.
 */
export async function recipients(root, on) {
  const base = root.endsWith("/") ? root : root + "/", all = panes();
  const running = agents().map((a) => {
    const cwd = all.find((p) => p.pane === a.pane)?.cwd ?? "";
    return { id: `a:${a.address}`, name: a.tab_name || a.program?.name || a.title || a.address, where: `${a.space_name || ""}${a.tab_index ? ` tab ${a.tab_index}` : ""} (${a.status})`, here: cwd === root || cwd.startsWith(base), agent: a };
  }).sort((x, y) => Number(y.here) - Number(x.here) || Number(y.agent.status === "idle") - Number(x.agent.status === "idle"));
  let fresh = [];
  if (!on) {
    try { fresh = (await knownAgents({ on: null })).filter((a) => a.installed && a.run?.length).map((a) => ({ id: `n:${a.key}`, name: `New ${a.name}`, where: "in a new tab, in this repository", here: false, start: a })); } catch { /* the agents that are running are still offered */ }
  }
  return [...running, ...fresh];
}

/** Sends a message to a recipient: typed into a running agent's terminal, or the first prompt of a new one. */
export async function deliver(to, text, root) {
  const message = text.startsWith("-") ? ` ${text}` : text;
  if (to.start) {
    run("tab.new", { folder: root, argv: to.start.run, task: message, focus: false });
    return `Started ${to.start.name} in a new tab.`;
  }
  // The list of agents is as old as the message box. hc send pastes and presses Enter: in the shell an ended agent
  // leaves, a review comment's text would run as commands.
  if (!agents().some((a) => a.address === to.agent.address)) throw new Error("That agent is no longer running.");
  const r = await hc(["send", to.agent.address, message]);
  if (r.code !== 0) {
    const said = (r.stderr || r.stdout || "").trim();
    let message = said.split("\n")[0];
    try { message = JSON.parse(said).error?.message ?? message; } catch { /* plain text: its first line is the message */ }
    throw new Error(message || "hc send failed");
  }
  return `Sent to ${to.name}.`;
}

/** Opens a web page in the person's browser (this computer). */
export function browse(url) { if (/^https?:\/\//i.test(url)) exec("open", [url]).catch(() => { /* no browser came up: nothing here depends on it */ }); }

/** How many terminals are in a folder or below it, on a machine. */
export function terminalsIn(path, on) {
  // macOS spells /tmp, /var and /etc two ways; a terminal may report either.
  const norm = (p) => String(p).replace(/^\/private(?=\/(tmp|var|etc)(\/|$))/, "").replace(/(.)\/+$/, "$1");
  const at = norm(path), base = at.endsWith("/") ? at : at + "/";
  const machine = (p) => (String(p.pane ?? "").includes("/") ? String(p.pane).split("/")[0] : null);
  return panes().filter((p) => p.cwd && (norm(p.cwd) === at || norm(p.cwd).startsWith(base)) && (machine(p) ?? null) === (on ?? null)).length;
}

/**
 * The Git tab's commands, under this mod's name (keys.json, `herdr-app do`, other mods' run()). Every copy on
 * screen receives each one: the ones that set shared state do the same thing twice, and the diff window's own are
 * left to it (`act`).
 *   herdr-tools.show:<folder>   show that folder's repository in the Git tab and stay on it
 *   herdr-tools.follow          follow the focused terminal again
 *   herdr-tools.diff:<file>     show a changed file (absolute path) in the diff window; with @<full commit id>
 *                               after the path, what that commit changed in it
 *   herdr-tools.view:<name>     the Git tab's view: changes, history, branches or pulls
 *   herdr-tools.stage:<file>    stages a changed file of the shown repository (absolute path); herdr-tools.unstage:<file>
 *   herdr-tools.message:<text>  puts a commit message in the Changes view's box (an agent can propose one)
 *   herdr-tools.commit          opens the commit confirm dialog with the typed message. It never commits: that is a click.
 *   herdr-tools.fetch           fetches the shown repository's remote
 *   herdr-tools.pull · push     open the pull or push confirm dialog. They never pull or push: that is a click.
 *   herdr-tools.tree:<folder>   opens the confirm dialog that removes that worktree (absolute path); herdr-tools.prune
 *                               the one that forgets worktrees whose folders are gone; herdr-tools.branch:<name> the one
 *                               that deletes that local branch. None of them does it: that is a click.
 *   herdr-tools.pr:<number>     the PRs view, on that pull request
 *   herdr-tools.ask:<what>      opens the message for an agent about the shown pull request: `check` (its first
 *                               failed check) or `threads` (its unresolved review threads). Sending stays a click.
 *   herdr-tools.next · prev · viewed · stage · full · refresh · close   the diff window's buttons, for keys.json
 *   herdr-tools.focus           (pane.go) give the diff window the keyboard: `focus` is called for it
 */
export function commands(cx, focus, act, panel) {
  cx.spawn(async (c) => {
    for (;;) {
      const cmd = String(await nextCommand());
      try {
        if (cmd === "focus") focus?.();
        else if (VIEWER_COMMANDS.includes(cmd)) act?.(cmd, c);
        else if (cmd === "follow") setShared(PIN, null);
        else if (cmd.startsWith("show:") && cmd.length > 5) {
          setShared(PIN, { cwd: cmd.slice(5), on: null });
          run("layout.select", { stack: "panel-body", child: "git" });
          run("layout.show", { id: "space-tools" });
        } else if (cmd.startsWith("view:")) {
          setShared(VIEW, cmd.slice(5));
        } else if (cmd.startsWith("pr:") || cmd.startsWith("ask:") || cmd.startsWith("stage:") || cmd.startsWith("unstage:") || cmd.startsWith("message:") || cmd.startsWith("tree:") || cmd.startsWith("branch:") || ["commit", "fetch", "pull", "push", "prune"].includes(cmd)) {
          panel?.(cmd, c);
        } else if (cmd.startsWith("diff:")) {
          const at = /@([0-9a-f]{40}|[0-9a-f]{64})$/.exec(cmd), sha = at?.[1] ?? null;
          const file = cmd.slice(5, at ? at.index : undefined), root = await findRoot(file.slice(0, file.lastIndexOf("/")) || "/", null);
          if (root && file.startsWith(root + "/")) {
            let commit = null;
            if (sha) {
              const one = (await run1(root, null, ["log", "-n", "1", `--format=${LOG_FORMAT}`, sha, "--"]).then(parseLog))[0];
              if (!one) throw new Error(`no commit ${sha}`);
              commit = { sha, parent: one.parents[0] ?? null, subject: one.subject };
            }
            setShared(OPEN, { root, on: null, path: file.slice(root.length + 1), n: Date.now(), ...(commit ? { commit } : {}) });
            if (hasBlock(DIFF_BLOCK)) run("layout.show", { id: DIFF_BLOCK });
          }
        }
      } catch (e) { console.log(`desk-git: ${cmd} failed: ${e}`); }
      c.notify();
    }
  });
}

/** Whether this mod's block for `role` ("diff" or the panel) is on screen: not hidden, and its stack shows it. */
export function shown(role) {
  if (appWindow()?.visible === false) return false;
  let found = null;
  const walk = (n, ok) => {
    if (found !== null || !n) return;
    const here = ok && !n.hidden;
    if (n.content?.mod === MOD && n.content.props?.part === PART && (n.content.props?.role ?? null) === (role ?? null)) { found = here; return; }
    for (const c of n.children ?? []) walk(c, here && (n.type !== "stack" || !n.active || n.active === c.id));
  };
  walk(layout(), true);
  return found ?? true;
}

/** Whether the layout has a block with this id. */
export function hasBlock(id) {
  const walk = (n) => Boolean(n) && (n.id === id || (n.children ?? []).some(walk));
  return walk(layout());
}

/**
 * Follows one repository for a view: a folder watch (local repositories) that notes when something changed, and
 * when the next read is due. A view calls follow() with the repository it shows, due() on its timer, and done()
 * after each read.
 */
export class Follow {
  constructor() { this.key = null; this.token = null; this.dirtyAt = 0; this.nextAt = 0; this.pollAt = 0; }
  follow(cx, root, on) {
    const key = root ? repoKey(root, on) : null;
    if (key === this.key && (this.token || on || !root)) return;
    this.stop();
    this.key = key;
    if (!root || on) return;
    const token = (this.token = {});
    cx.spawn(async () => {
      try {
        while (this.token === token) {
          const pending = (token.pending = watchFolder(root));
          const paths = await pending;
          if (this.token !== token || !paths.length) break;
          this.dirtyAt = Date.now();
          // A file marked as viewed that was written again is to be looked at again.
          const marks = shared(VIEWED), next = dropChanged(marks, on, root, paths);
          if (next !== marks) setShared(VIEWED, next);
        }
      } catch { /* the folder cannot be watched: the read every 10 s goes on without it */ }
      if (this.token === token) this.token = null;
    });
  }
  stop() { this.token?.pending?.cancel?.(); this.token = null; this.key = null; this.dirtyAt = 0; }
  /** A read is due: something changed (and the last read's cool-down is over), or the 10 s poll came round. */
  due(now = Date.now()) {
    if (this.dirtyAt && now - this.dirtyAt >= 300 && now >= this.nextAt) return true;
    return now >= this.pollAt;
  }
  /** After a read that began at `started` and took `ms`: a slow repository is read less often. */
  done(started, ms) {
    const now = Date.now(), delay = ms < 500 ? 0 : Math.min(60000, 5 * ms);
    if (this.dirtyAt <= started) this.dirtyAt = 0;
    this.nextAt = now + delay;
    this.pollAt = now + Math.max(10000, delay);
  }
}
