// The commands that change a repository or its remote. Everything else in this mod only reads.
//   stage     git add -- <files>                    (all: git add -A)
//   unstage   git restore --staged -- <files>       (before the first commit: git rm --cached)
//   commit    git commit -m <message>               what is staged, on the checked out branch
//   fetch     git fetch [<remote>]                  remote-tracking branches only
//   pull      git merge --ff-only --no-overwrite-ignore <commit>     the upstream commit that was shown:
//                                                   fast-forward or nothing, and no file is overwritten
//   push      git push [-u] <remote> refs/heads/<branch>:refs/heads/<branch>     never forced
//   remove    git worktree remove <folder>          a linked worktree with nothing uncommitted and no other worktree
//                                                   in it; never forced
//   prune     git worktree prune                    forgets worktrees whose folders are already gone
//   delete    git branch -D <branch>                a local branch that is checked out nowhere. Checked here first:
//                                                   the commits no other branch, tag or remote has are counted, and
//                                                   with any of them it is deleted only when that was agreed to
// Never here: commit -a, --amend, --no-verify, reset, checkout, clean, stash, rebase, a merge that makes a commit,
// push --force (or a "+" refspec), tags, deleting a branch on a remote. Hooks and signing run as they would in a terminal. The functions take the program runner (herdr's `exec`), so they run under `node --test`
// against real repositories (write.test.mjs).

import { parseStaged, parseIdent, commitText, plural } from "./git.js";
import { LOG_FORMAT, parseLog, oid, parseWorktrees } from "./history.js";

const QUOTE = ["-c", "core.quotePath=false"];
// A file's name is that file and nothing else: "app/[id]/page.tsx" is not a pattern.
const LITERAL = ["--literal-pathspecs"];

/**
 * `git status --porcelain=v1 -z --ignored` as `{ changed: [{ code, path }], ignored: [path] }`: what is uncommitted
 * in a checkout (untracked files too), and what git ignores there.
 */
export function parseDirty(text) {
  const changed = [], ignored = [], parts = String(text ?? "").split("\0");
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    const code = e.slice(0, 2), path = e.slice(3);
    // A rename or a copy is followed by the name it had.
    if (code[0] === "R" || code[0] === "C") i++;
    if (code === "!!") ignored.push(path); else changed.push({ code: code.trim() || "?", path });
  }
  return { changed, ignored };
}
// What git (or a hook) said when it refused, short enough to show: the last lines are the ones that say why.
const said = (r, what) => {
  const lines = `${r.stderr || ""}\n${r.stdout || ""}`.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  return lines.slice(-12).join("\n").slice(-1500) || `git ${what} failed`;
};

/** The staged files changed after the person was shown them: `staged` holds what is staged now. */
export class StagedChanged extends Error {
  constructor(staged) { super("The staged files changed. Check the list, then commit again."); this.staged = staged; }
}

/** Why a worktree with others in its folder is not removed: the dialog says it before, removeTree when it is asked anyway. */
export function holdsOthers({ path, inner }) {
  const names = inner.map((other) => other.slice(path.length + 1)).join(", ");
  return `${plural(inner.length, "other worktree is", "other worktrees are")} inside this folder and would be deleted with it. Remove ${inner.length === 1 ? "it" : "them"} first: ${names}`;
}

/** HEAD or the branch is not what the person was shown: read again, nothing was sent or merged. */
export class Moved extends Error {}

// "refs/remotes/<remote>/<branch>" as { remote, branch }; a remote's name may hold a slash, so the names decide.
function splitRef(full, names) {
  const rest = String(full).replace(/^refs\/remotes\//, "");
  const remote = names.filter((n) => rest.startsWith(`${n}/`)).sort((a, b) => b.length - a.length)[0];
  return remote && full.startsWith("refs/remotes/") ? { remote, branch: rest.slice(remote.length + 1) } : null;
}

export function writer(exec) {
  const git = async (root, on, args, timeout = 20000) => {
    const r = await exec("git", [...QUOTE, ...args], { cwd: root, on: on ?? null, timeout });
    if (r.code !== 0) throw new Error(said(r, args[0]));
    return r.stdout;
  };
  const ok = async (root, on, args) => {
    try { return (await exec("git", args, { cwd: root, on: on ?? null, timeout: 20000 })).code === 0; } catch { return false; }
  };

  /** What a commit would take now: { files: [{ status, path }], print }. */
  const staged = async (root, on) => parseStaged(await git(root, on, ["diff", "--cached", "--raw", "--no-abbrev", "-z", "--no-renames"]));

  /** What is under way in this checkout: "merge", "rebase", "cherry-pick", "revert", or "" for nothing. */
  const doing = async (root, on) => {
    const [merge, pick, revert, dir] = await Promise.all([
      ok(root, on, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]),
      ok(root, on, ["rev-parse", "-q", "--verify", "CHERRY_PICK_HEAD"]),
      ok(root, on, ["rev-parse", "-q", "--verify", "REVERT_HEAD"]),
      git(root, on, ["rev-parse", "--absolute-git-dir"]).then((s) => s.trim(), () => ""),
    ]);
    const has = async (name) => { try { return (await exec("test", ["-d", `${dir}/${name}`], { cwd: root, on: on ?? null, timeout: 20000 })).code === 0; } catch { return false; } };
    if (dir && ((await has("rebase-merge")) || (await has("rebase-apply")))) return "rebase";
    return merge ? "merge" : pick ? "cherry-pick" : revert ? "revert" : "";
  };

  const out = async (root, on, args) => (await git(root, on, args)).trim();
  // Is HEAD on this branch (a short name; null: on no branch)? The full name is compared: a tag may share the short one.
  const onBranch = async (root, on, name) => {
    let head = null;
    try { head = (await out(root, on, ["symbolic-ref", "-q", "HEAD"])) || null; } catch { /* it fails when HEAD is on no branch: head stays null */ }
    return name === null ? head === null : head === `refs/heads/${name}`;
  };
  const MOVED = "Another branch is checked out now. Check again.";
  const maybe = async (root, on, args) => { try { return (await out(root, on, args)) || null; } catch { return null; } };
  const remotes = async (root, on) => (await git(root, on, ["remote"])).split("\n").filter(Boolean);
  // The commits in `to` that `from` does not have: how many, and the newest 50.
  const range = async (root, on, spec) => ({
    count: Number(await out(root, on, ["rev-list", "--count", ...spec])),
    commits: parseLog(await git(root, on, ["log", "-n", "50", `--format=${LOG_FORMAT}`, ...spec, "--"])),
  });

  return {
    staged,
    doing,

    /** Updates the remote-tracking branches (of `remote`, or of the branch's own remote). Nothing local moves. */
    fetch: (root, on, remote) => git(root, on, ["fetch", ...(remote ? [remote] : [])], 120000),

    /**
     * What a pull would bring: { upstream ("origin/main", null without one), sha, remote, url, ahead, behind,
     * commits (the newest 50 of those behind) }. From the remote-tracking branch as it is: fetch first.
     */
    async incoming(root, on) {
      const up = await maybe(root, on, ["rev-parse", "--symbolic-full-name", "@{upstream}"]);
      if (!up) return { upstream: null };
      const sha = await out(root, on, ["rev-parse", `${up}^{commit}`]);
      const sp = splitRef(up, await remotes(root, on));
      const behind = await range(root, on, [`HEAD..${sha}`]);
      return {
        upstream: up.replace(/^refs\/(remotes|heads)\//, ""), sha, remote: sp?.remote ?? null,
        url: sp ? await maybe(root, on, ["remote", "get-url", sp.remote]) : null,
        ahead: Number(await out(root, on, ["rev-list", "--count", `${sha}..HEAD`])), behind: behind.count, commits: behind.commits,
      };
    },

    /**
     * Fast-forwards the checked out branch to `sha` (the upstream commit that was shown), or does nothing: no
     * merge commit, no rebase. Git keeps uncommitted work, and refuses when a file of it would be overwritten, one
     * it ignores too (by itself it replaces those without a word).
     * Throws Moved when `branch` (a short name) is given and is not the one checked out.
     */
    async pull(root, on, sha, branch) {
      if (!oid(sha)) throw new Error("Not a commit id.");
      // `branch`: the one that was named to the person; another one is not fast-forwarded in its place.
      if (branch !== undefined && !(await onBranch(root, on, branch))) throw new Moved(MOVED);
      const under = await doing(root, on);
      if (under) throw new Error(`A ${under} is under way in this checkout. Finish or abort it in a terminal first.`);
      await git(root, on, ["merge", "--ff-only", "--no-overwrite-ignore", sha], 120000);
      return { sha: await out(root, on, ["rev-parse", "HEAD"]) };
    },

    /**
     * Where a push of `branch` (the checked out one) goes: { kind: "push" | "publish", local, remote, branch, dest,
     * ref (its remote-tracking ref, null when the remote has no such branch yet), url, isDefault }. "publish":
     * the branch has no upstream; it is pushed under its own name and that becomes its upstream.
     * Throws, in words for a person, when there is no single answer.
     */
    async target(root, on, branch) {
      if (!branch) throw new Error("HEAD is detached: check out a branch to push.");
      const names = await remotes(root, on);
      if (!names.length) throw new Error("This repository has no remote.");
      const push = await maybe(root, on, ["rev-parse", "--symbolic-full-name", "@{push}"]);
      let kind = "push", remote, to, ref;
      if (push) {
        const sp = splitRef(push, names);
        if (!sp) throw new Error("This branch is pushed to another local branch. Push it in a terminal.");
        remote = sp.remote; to = sp.branch; ref = push;
      } else {
        if (await maybe(root, on, ["rev-parse", "--symbolic-full-name", "@{upstream}"])) throw new Error("Git cannot tell where this branch is pushed (see push.default). Push it in a terminal.");
        remote = (await maybe(root, on, ["config", `branch.${branch}.pushRemote`])) || (await maybe(root, on, ["config", "remote.pushDefault"])) || (names.includes("origin") ? "origin" : names.length === 1 ? names[0] : null);
        if (!remote || !names.includes(remote)) throw new Error("There are several remotes and none is called origin. Push this branch once in a terminal.");
        kind = "publish"; to = branch;
        ref = (await maybe(root, on, ["rev-parse", "--verify", "-q", `refs/remotes/${remote}/${branch}`])) ? `refs/remotes/${remote}/${branch}` : null;
      }
      const main = await maybe(root, on, ["symbolic-ref", "-q", `refs/remotes/${remote}/HEAD`]);
      return {
        kind, local: branch, remote, branch: to, dest: `refs/heads/${to}`, ref,
        url: await maybe(root, on, ["remote", "get-url", "--push", remote]),
        isDefault: main ? main === `refs/remotes/${remote}/${to}` : /^(main|master)$/.test(to),
      };
    },

    /** What a push to `t` (from `target`) would send: { head, ahead, behind, commits (the newest 50 of those ahead) }. */
    async outgoing(root, on, t) {
      const head = await out(root, on, ["rev-parse", "HEAD"]);
      const ahead = await range(root, on, t.ref ? [`${t.ref}..HEAD`] : ["HEAD", "--not", `--remotes=${t.remote}`]);
      return { head, ahead: ahead.count, commits: ahead.commits, behind: t.ref ? Number(await out(root, on, ["rev-list", "--count", `HEAD..${t.ref}`])) : 0 };
    },

    /**
     * Pushes the checked out branch to `t`, when HEAD still is `head` (what was shown). Never forced: the remote
     * refuses a push that is not a fast-forward, and that refusal is what this throws. Throws Moved when HEAD or
     * the branch changed.
     */
    async push(root, on, t, head) {
      if (!oid(head) || !t?.local || !t.remote || !String(t.dest).startsWith("refs/heads/")) throw new Error("Nothing to push.");
      if (!(await onBranch(root, on, t.local))) throw new Moved(MOVED);
      if ((await out(root, on, ["rev-parse", "HEAD"])) !== head) throw new Moved("The branch moved since the list was shown. Check the list, then push again.");
      // Both sides are full ref names: no "+" can start the refspec, and no option forces the push.
      await git(root, on, ["push", ...(t.kind === "publish" ? ["-u"] : []), t.remote, `refs/heads/${t.local}:${t.dest}`], 180000);
      return { head };
    },

    /** Stages files as they are now (a deleted file: its removal). `paths` are relative to the repository. */
    stage: (root, on, paths) => git(root, on, [...LITERAL, "add", "--", ...paths]),
    /** Stages every change, new files included (ignored files are not). */
    stageAll: (root, on) => git(root, on, ["add", "-A"]),
    /** Takes files out of the index; the files themselves are not touched. */
    // Before the first commit there is nothing to restore from: the entry is dropped from the index (-f: also
    // when the file was edited after it was staged; --cached: the file itself stays).
    unstage: (root, on, paths, hasHead) => git(root, on, [...LITERAL, ...(hasHead ? ["restore", "--staged", "--", ...paths] : ["rm", "--cached", "-f", "-q", "--", ...paths])]),
    unstageAll: (root, on, hasHead) => git(root, on, hasHead ? ["restore", "--staged", "--", "."] : ["rm", "--cached", "-r", "-f", "-q", "--", "."]),

    /** Who a commit would be by: { name, email }, or null when git has no name or email. */
    async identity(root, on) {
      try { return parseIdent(await git(root, on, ["var", "GIT_AUTHOR_IDENT"])); } catch { return null; }
    },

    /**
     * Commits what is staged, when it still is what was shown (`print`, from `staged`). Returns { sha, files }.
     * Throws StagedChanged when the index moved, and what git or a hook said when the commit is refused.
     * Refuses while a merge, rebase, cherry-pick or revert is under way.
     */
    async commit(root, on, message, print, branch) {
      const { text } = commitText(message);
      if (!text) throw new Error("The message is empty.");
      // `branch`: the one that was named to the person (null: no branch); the commit goes nowhere else.
      if (branch !== undefined && !(await onBranch(root, on, branch))) throw new Moved(MOVED);
      // A commit now would conclude or derail it: that is done in a terminal, by someone who sees the whole of it.
      const under = await doing(root, on);
      if (under) throw new Error(`A ${under} is under way in this checkout. Finish or abort it in a terminal first.`);
      const now = await staged(root, on);
      if (!now.files.length) throw new StagedChanged(now);
      if (print !== undefined && now.print !== print) throw new StagedChanged(now);
      // Hooks may take their time (tests, formatters): five minutes.
      await git(root, on, ["commit", "-q", "-m", text], 300000);
      return { sha: (await git(root, on, ["rev-parse", "HEAD"])).trim(), files: now.files };
    },

    /** Every checkout of the repository, the main one first: [{ path, branch, detached, bare, locked, prunable }]. */
    async trees(root, on) { return parseWorktrees(await git(root, on, ["--no-optional-locks", "worktree", "list", "--porcelain"])); },

    /**
     * One worktree as it is now: `{ found, main, mainPath, path (as git spells it), sha, branch, detached, locked,
     * prunable, inner, changed, ignored, only }`. inner: the folders of other worktrees inside this one (they would
     * go with it, what is uncommitted in them too); changed: what is uncommitted in it (lost if the folder went);
     * ignored: what git ignores there (deleted with the folder without a word from git); only: for a worktree on no
     * branch, the commits that nothing else keeps.
     */
    async tree(root, on, path) {
      const list = await this.trees(root, on), asked = String(path).length > 1 ? String(path).replace(/\/+$/, "") : String(path);
      let at = list.findIndex((t) => t.path === asked);
      if (at < 0) {
        // Another spelling of the folder (through a link): git says which checkout's top it is.
        const real = (await maybe(asked, on, ["rev-parse", "--show-toplevel", "--show-prefix"]))?.split("\n") ?? [];
        if (real.length === 1) at = list.findIndex((t) => t.path === real[0]);
      }
      const t = list[at];
      const inner = t ? list.filter((other) => !other.prunable && other.path.startsWith(`${t.path}/`)).map((other) => other.path) : [];
      const res = { found: at >= 0, main: at === 0, mainPath: list[0]?.path ?? root, path: t?.path ?? asked, sha: t?.sha ?? null, branch: t?.branch ?? null, detached: Boolean(t?.detached), locked: Boolean(t?.locked), prunable: Boolean(t?.prunable), inner, changed: [], ignored: [], only: { count: 0, commits: [] } };
      if (!t || t.bare) return res;
      // On no branch, its commits are kept by this worktree alone unless a branch, a tag or a remote has them too.
      if (t.detached && oid(t.sha)) res.only = await range(root, on, [t.sha, "--not", "--branches", "--remotes", "--tags"]);
      if (t.prunable) return res;
      // Untracked files are asked for by name: status.showUntrackedFiles=no would hide them, here and from git's own check.
      const dirty = parseDirty(await git(t.path, on, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal", "--ignored"]));
      return { ...res, ...dirty };
    },

    /**
     * Removes a linked worktree: its folder is deleted, its branch and commits stay. Refused for the main checkout,
     * a locked worktree, one whose folder is gone (that is `prune`), one with another worktree inside, one with
     * anything uncommitted (git itself also refuses that, and it is never forced here), and one on no branch whose
     * commits nothing else keeps.
     */
    async removeTree(root, on, path) {
      const t = await this.tree(root, on, path);
      if (!t.found) throw new Error("This folder is not a worktree of the repository (any more).");
      if (t.main) throw new Error("This is the repository's main checkout: it is not removed here.");
      if (t.prunable) throw new Error("Its folder is already gone: forget it instead.");
      if (t.locked) throw new Error("This worktree is locked. Unlock it in a terminal first (git worktree unlock).");
      if (t.inner.length) throw new Error(holdsOthers(t));
      if (t.changed.length) throw new Error(`${t.changed.length} uncommitted ${t.changed.length === 1 ? "change" : "changes"} would be lost. Commit them, or discard them in a terminal, then try again.`);
      if (t.only.count) throw new Error(`${t.only.count} ${t.only.count === 1 ? "commit is" : "commits are"} on no branch and would be lost. Give them one first: git branch <name> ${t.sha.slice(0, 7)}`);
      // From the main checkout: the folder being removed may be the one this was asked from.
      await git(t.mainPath, on, ["worktree", "remove", t.path], 120000);
      return { path: t.path, branch: t.branch };
    },

    /** The worktrees whose folders are gone, each with `only`: the commits that nothing else would keep. */
    async goneTrees(root, on) {
      const gone = (await this.trees(root, on)).filter((t) => t.prunable);
      for (const t of gone) t.only = t.detached && oid(t.sha) ? await range(root, on, [t.sha, "--not", "--branches", "--remotes", "--tags"]) : { count: 0, commits: [] };
      return gone;
    },

    /**
     * Forgets the worktrees whose folders are gone; nothing on disk is deleted. Returns the ones forgotten.
     * Refused while one of them, on no branch, has commits that nothing else keeps.
     */
    async pruneTrees(root, on) {
      const gone = await this.goneTrees(root, on);
      if (!gone.length) return [];
      const lone = gone.find((t) => t.only.count);
      if (lone) throw new Error(`${lone.only.count} ${lone.only.count === 1 ? "commit" : "commits"} of ${lone.path} are on no branch and would be lost. Give them one first: git branch <name> ${lone.sha.slice(0, 7)}`);
      await git(root, on, ["worktree", "prune"]);
      return gone;
    },

    /**
     * A local branch as it is now: `{ found, name, sha, held, only: { count, commits } }`. held: the folder of the
     * worktree that has it checked out, or null. only: the commits that nothing else keeps (no other branch, no
     * tag, no remote branch, not HEAD): deleting the branch loses them.
     */
    async branch(root, on, name) {
      const ref = `refs/heads/${name}`, none = { found: false, name, sha: null, held: null, only: { count: 0, commits: [] } };
      // The name as it is written, letter for letter: "feature" is not "Feature", though a disk may say so.
      const listed = (await git(root, on, ["for-each-ref", "--format=%(refname)", "refs/heads"])).split("\n");
      if (!listed.includes(ref)) return none;
      const sha = await maybe(root, on, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
      if (!sha) return none;
      const held = (await this.trees(root, on)).find((t) => t.branch === name)?.path ?? null;
      const head = await maybe(root, on, ["rev-parse", "-q", "--verify", "HEAD^{commit}"]);
      const only = await range(root, on, [ref, "--not", ...(head ? [head] : []), `--exclude=${name}`, "--branches", "--remotes", "--tags"]);
      return { found: true, name, sha, held, only };
    },

    /**
     * Deletes a local branch; nothing on a remote changes. Refused when it is checked out in a worktree, when it
     * moved from `sha` (what was shown; throws Moved), and when it has more commits that nothing else keeps than
     * `lose` (how many of them were shown and agreed to). Returns { name, sha, lost }: `git branch <name> <sha>`
     * brings it back.
     */
    async deleteBranch(root, on, name, sha, lose = 0) {
      const b = await this.branch(root, on, name);
      if (!b.found) throw new Error(`There is no branch ${name} (any more).`);
      if (b.held) throw new Error(`${name} is checked out in ${b.held}. Remove that worktree, or switch it to another branch, first.`);
      if (sha && b.sha !== sha) throw new Moved(`${name} moved since this was shown. Check it again.`);
      if (b.only.count > (Number(lose) || 0)) throw new Moved(`${b.only.count} ${b.only.count === 1 ? "commit is" : "commits are"} only on ${name} now. Check the list.`);
      // -D: what -d would check (merged into the upstream or HEAD) was checked above, against every ref.
      await git(root, on, ["branch", "-D", "--", name]);
      return { name, sha: b.sha, lost: b.only.count };
    },
  };
}
