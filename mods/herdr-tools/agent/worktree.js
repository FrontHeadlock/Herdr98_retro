// The one command of this mod that changes a repository: `git worktree add`, a new checkout of the repository in
// a folder of its own, on a new branch that starts from the folder's HEAD (or on a branch that exists and is
// checked out nowhere). Nothing is removed, reset or pushed here. The functions take the program runner (herdr's
// `exec`), so they run under `node --test` against real repositories (worktree.test.mjs).
// Git may speak another language than English: only exit codes and porcelain output are read, never its messages.
// Where a worktree goes follows Herdr's own worktree mod: <worktrees folder>/<repository>/<branch as a folder name>.

const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false"];

/** A branch name as one folder name (the rule of Herdr's worktree mod, so both find the same folder). */
export function slug(branch) {
  const normalized = String(branch).normalize("NFC");
  const name = normalized.replace(/[^\p{L}\p{M}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "");
  if (name) return name;
  let hash = 2166136261;
  for (const char of normalized) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
  return `branch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export const treePath = (root, repoName, branch) => `${String(root).replace(/\/+$/, "")}/${repoName}/${slug(branch)}`;

/** The branch of one agent: the name typed, with the agent's key after it when several agents start at once. */
export const branchFor = (typed, agentKey, several) => {
  const base = String(typed ?? "").trim();
  return several && base ? `${base}-${agentKey}` : base;
};

/** The worktrees folder from Herdr's settings.json text (`worktrees.directory`, default ~/.herdr/worktrees). */
export function treesRoot(settingsText, home) {
  let directory = "~/.herdr/worktrees";
  try { const d = JSON.parse(settingsText || "{}")?.worktrees?.directory; if (typeof d === "string" && d.trim()) directory = d.trim(); } catch { /* not JSON: the default folder */ }
  let path = directory;
  if (path === "~" || path.startsWith("~/")) path = String(home).replace(/\/+$/, "") + path.slice(1);
  if (!path.startsWith("/")) throw new Error("worktrees.directory in Herdr's settings must be a full path or start with ~/.");
  return path.replace(/\/+$/, "") || "/";
}

/** `git worktree list --porcelain` as [{ path, branch }] (branch null when detached or bare). */
export function parseTrees(text) {
  const out = [];
  for (const block of String(text).split(/\n\n+/)) {
    const lines = block.split("\n").filter(Boolean), path = lines.find((l) => l.startsWith("worktree "))?.slice(9);
    if (!path) continue;
    const ref = lines.find((l) => l.startsWith("branch "))?.slice(7) ?? null;
    out.push({ path, branch: ref ? ref.replace(/^refs\/heads\//, "") : null });
  }
  return out;
}

const said = (r, what) => {
  const lines = `${r.stderr || ""}\n${r.stdout || ""}`.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  return lines.slice(-8).join("\n").slice(-900) || `git ${what} failed`;
};

export function worktrees(exec) {
  const git = (cwd, on, args, timeout = 20000) => exec("git", args, { cwd, on: on ?? null, timeout });

  /** The repository a folder is in: `{ top, main, name }` (main: its first checkout, whose folder names it); null outside git. */
  async function repoOf(folder, on) {
    let top, common;
    try {
      [top, common] = await Promise.all([
        git(folder, on, [...READ, "rev-parse", "--show-toplevel"]),
        git(folder, on, [...READ, "rev-parse", "--path-format=absolute", "--git-common-dir"]),
      ]);
    } catch { return null; }
    if (top.code !== 0 || common.code !== 0 || !top.stdout.trim()) return null;
    const dir = common.stdout.trim(), main = dir.endsWith("/.git") ? dir.slice(0, -5) : dir;
    const parts = main.split("/"), name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
    return { top: top.stdout.trim(), main, name: name || "repository" };
  }

  /**
   * Whether a worktree for `branch` can be made at `path`: `{ exists, from }` (exists: the branch is there already
   * and will be checked out as it is; from: "origin/<branch>" when only a remote has it, and the new branch
   * starts there), or an Error that says why not. Nothing is changed.
   */
  async function check(repo, on, branch, path) {
    if (!branch) throw new Error("Type a branch name for the worktree.");
    if (branch.startsWith("-")) throw new Error(`"${branch}" is not a branch name.`);
    const valid = await git(repo.top, on, ["check-ref-format", "--branch", branch]);
    if (valid.code !== 0) throw new Error(`"${branch}" is not a branch name git accepts.`);
    const list = await git(repo.top, on, [...READ, "worktree", "list", "--porcelain"]);
    if (list.code !== 0) throw new Error(said(list, "worktree list"));
    // Capitals do not tell two branches apart on a disk that ignores them: "Main" would be a second checkout of "main".
    const low = branch.toLowerCase();
    const held = parseTrees(list.stdout).find((t) => t.branch && t.branch.toLowerCase() === low);
    if (held) throw new Error(`Branch ${held.branch} is already checked out in ${held.path}.`);
    const there = await exec("/bin/test", ["-e", path], { on: on ?? null, timeout: 8000 });
    if (there.code === 0) throw new Error(`There already is something at ${path}.`);
    const refs = await git(repo.top, on, [...READ, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"]);
    if (refs.code !== 0) throw new Error(said(refs, "for-each-ref"));
    const names = refs.stdout.split("\n").filter(Boolean), exists = names.includes(`refs/heads/${branch}`);
    const near = exists ? null : names.find((n) => n.startsWith("refs/heads/") && n.slice(11).toLowerCase() === low);
    if (near) throw new Error(`There is a branch ${near.slice(11)}: a name that differs from it only in capitals cannot be told apart on this disk.`);
    // No such branch here, but a remote has it: the worktree starts from that one, not from this folder's HEAD.
    const far = exists ? [] : names.filter((n) => n.startsWith("refs/remotes/") && n.endsWith(`/${branch}`) && n.split("/").length === 3 + branch.split("/").length);
    if (far.length > 1) throw new Error(`Several remotes have a branch ${branch}. Make this worktree in a terminal.`);
    return { exists, from: far.length ? far[0].slice("refs/remotes/".length) : null };
  }

  /**
   * Makes the worktree: a new branch from the folder's HEAD (or from `from`, a remote's branch of that name), or
   * the branch that exists. Returns { path, branch, warned }. Throws with what git said when there is no worktree
   * afterwards. warned: git made it and then failed (a post-checkout hook, a timeout): what it said.
   */
  async function add(repo, on, branch, path, exists, from) {
    if (!branch || branch.startsWith("-") || !String(path).startsWith("/")) throw new Error("A worktree needs a branch name and a full path.");
    const args = exists ? ["worktree", "add", path, branch] : from ? ["worktree", "add", "--track", "-b", branch, path, from] : ["worktree", "add", "-b", branch, path, "HEAD"];
    const trees = async () => { try { const l = await git(repo.top, on, [...READ, "worktree", "list", "--porcelain"]); return l.code === 0 ? parseTrees(l.stdout) : []; } catch { return []; } };
    const before = new Set((await trees()).map((t) => t.path));
    let r, failed = "";
    try { r = await git(repo.top, on, args, 600000); if (r.code !== 0) failed = said(r, "worktree add"); } catch (e) { failed = String(e?.message ?? e); }
    if (!failed) return { path, branch, warned: "" };
    // A worktree that was not there before and has this branch is the one just made, whatever git said after.
    const made = (await trees()).find((t) => !before.has(t.path) && t.branch === branch && !t.prunable) ?? null;
    if (!made) throw new Error(failed);
    return { path: made.path, branch, warned: failed };
  }

  return { repoOf, check, add };
}
