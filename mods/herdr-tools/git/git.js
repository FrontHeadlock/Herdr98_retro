// What git prints about a working tree, as data: the branch line and the changed files of `git status`, the line
// counts of `git diff --numstat`, and the "viewed" marks kept per file. The status and numstat reading follows
// Herdr Desktop's shipped Changes mod (Apache-2.0, see NOTICE).
// Nothing here touches the app, so it runs under `node --test` (git.test.mjs).

/** The last part of a path. */
export const base = (path) => String(path).split("/").pop();
/** "1 commit", "2 commits"; `many` for a plural of its own. */
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The last line of an error: git's own reason, after whatever it printed before. */
export const lastLine = (e) => String(e?.message ?? e).split("\n").filter(Boolean).pop() ?? "";

// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie): the folder watch would see it,
// and every refresh would start the next one. A file's name is that file and nothing else: "app/[id]/page.tsx" is not
// a pattern.
export const READ = ["--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", "-c", "core.quotePath=false"];
export const STATUS = [...READ, "status", "--porcelain=v1", "-z", "-b", "--no-renames", "--untracked-files=all"];
/** The most changed files that are listed. */
export const MOST_FILES = 1000;

/**
 * The first entry of `git status -b`: { name, upstream, ahead, behind, gone, detached, unborn }.
 *   "## main...origin/main [ahead 1, behind 2]" · "## main" · "## HEAD (no branch)" · "## No commits yet on main"
 */
export function parseBranch(line) {
  const out = { name: "", upstream: null, ahead: 0, behind: 0, gone: false, detached: false, unborn: false };
  let s = String(line ?? "").replace(/^## /, "");
  const unborn = /^(?:No commits yet on|Initial commit on) (.*)$/.exec(s);
  if (unborn) { out.unborn = true; s = unborn[1]; }
  if (s === "HEAD (no branch)") { out.detached = true; out.name = "HEAD"; return out; }
  const track = / \[([^\]]*)\]$/.exec(s);
  if (track) {
    s = s.slice(0, track.index);
    out.gone = track[1] === "gone";
    out.ahead = Number(/ahead (\d+)/.exec(track[1])?.[1] ?? 0);
    out.behind = Number(/behind (\d+)/.exec(track[1])?.[1] ?? 0);
  }
  const dots = s.indexOf("...");
  if (dots >= 0) { out.upstream = s.slice(dots + 3); s = s.slice(0, dots); }
  out.name = s;
  return out;
}

/**
 * `git status --porcelain=v1 -z -b --no-renames`: { branch, files, total }. A file is { path, x, y (the index
 * and working tree letters), status: "M" | "A" | "D" | "U" | "?", staged, fresh (not tracked), conflict }.
 * `total` counts every changed file; `files` holds the first `most`, and of more than that the ones in the index
 * (staged, or in conflict) before the others: they decide what a commit takes, and whether there can be one.
 */
export function parseStatus(stdout, most = MOST_FILES) {
  const entries = String(stdout ?? "").split("\0").filter(Boolean);
  const branch = parseBranch(entries.find((entry) => entry.startsWith("## ")));
  let changed = entries.filter((entry) => entry.length >= 4 && !entry.startsWith("## ") && !entry.startsWith("!!"));
  const total = changed.length, indexed = (entry) => !" ?".includes(entry[0]);
  if (total > most) changed = [...changed.filter(indexed), ...changed.filter((entry) => !indexed(entry))].slice(0, most);
  const files = changed.map((entry) => {
    const x = entry[0], y = entry[1], path = entry.slice(3), fresh = x === "?";
    const conflict = x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D");
    const status = conflict ? "U" : fresh ? "?" : x === "D" || y === "D" ? "D" : x === "A" ? "A" : "M";
    return { path, x, y, status, fresh, conflict, staged: !conflict && !fresh && x !== " " };
  });
  return { branch, files, total };
}

/** `git diff --numstat -z --no-renames`, one or more outputs added up: { path: { add, del, binary } }. */
export function parseNumstat(...texts) {
  const out = {};
  for (const text of texts) {
    for (const entry of String(text ?? "").split("\0")) {
      const [a, d, ...parts] = entry.split("\t");
      if (!parts.length) continue;
      const path = parts.join("\t"), old = out[path] ?? { add: 0, del: 0, binary: false };
      out[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: old.binary || a === "-" };
    }
  }
  return out;
}

/** The files with their line counts. A file not tracked yet has none until it is read: add and del stay null. */
export function withStats(files, stats) {
  return files.map((f) => {
    const s = stats[f.path];
    return s ? { ...f, ...s } : { ...f, add: f.fresh ? null : 0, del: f.fresh ? null : 0, binary: false };
  });
}

/** Lines added and removed over a list of files: { add, del }. */
export function totals(files) {
  let add = 0, del = 0;
  for (const f of files) { add += f.add ?? 0; del += f.del ?? 0; }
  return { add, del };
}

/** A branch as one short line: "main ↑1 ↓2", "main (no upstream)", "HEAD (detached)". */
export function branchLine(b, up = "+", down = "-") {
  if (!b?.name) return "";
  if (b.detached) return "HEAD (detached)";
  let s = b.name;
  if (b.unborn) s += " (no commits yet)";
  else if (!b.upstream) s += " (no upstream)";
  else if (b.gone) s += " (upstream gone)";
  else if (b.ahead || b.behind) s += ` ${up}${b.ahead} ${down}${b.behind}`;
  return s;
}

// ---- viewed marks: { key: [add, del, sum] }, newest last. A mark holds as long as the file's line counts are
// what they were; `sum` (diff.js changes(), known once the diff was read) catches an edit that kept the counts.

/** The most marks that are kept, of all repositories together: as many files as one of them lists. */
export const VIEWED_MOST = MOST_FILES;
export const fileKey = (on, root, path) => JSON.stringify([on ?? null, root, path]);
const sig = (f) => [f.fresh ? -1 : f.add ?? 0, f.fresh ? -1 : f.del ?? 0];

/** Whether `marks` has a mark for the file that still holds. `sum`: the diff's number, when it is known. */
export function isViewed(marks, key, file, sum) {
  const m = marks?.[key];
  if (!m) return false;
  const [a, d] = sig(file);
  if (m[0] !== a || m[1] !== d) return false;
  return sum === undefined || sum === null || m[2] === null || m[2] === undefined || m[2] === sum;
}

/** The marks with the file's mark set or removed (a new object, at most VIEWED_MOST marks). */
export function setViewed(marks, key, file, on, sum = null) {
  const next = { ...(marks ?? {}) };
  delete next[key];
  if (on) next[key] = [...sig(file), sum];
  const keys = Object.keys(next);
  for (const k of keys.slice(0, Math.max(0, keys.length - VIEWED_MOST))) delete next[k];
  return next;
}

/**
 * The marks without those of files that changed on disk: `paths` are absolute, as a folder watch reports them.
 * Returns the same object when nothing was removed.
 */
export function dropChanged(marks, on, root, paths) {
  if (!marks) return marks;
  let next = null;
  const base = root.endsWith("/") ? root : root + "/";
  for (const p of paths ?? []) {
    if (!p.startsWith(base)) continue;
    const key = fileKey(on, root, p.slice(base.length));
    if ((next ?? marks)[key]) { next ??= { ...marks }; delete next[key]; }
  }
  return next ?? marks;
}

/** The file after (step 1) or before (step -1) `path` in the list, going round; null for an empty list. */
export function neighbor(files, path, step) {
  if (!files.length) return null;
  const i = files.findIndex((f) => f.path === path);
  if (i < 0) return files[0];
  return files[(i + step + files.length) % files.length];
}

/** The next file after `path` that has no mark, or null when all are viewed. */
export function nextUnviewed(files, path, viewed) {
  const i = Math.max(0, files.findIndex((f) => f.path === path));
  for (let k = 1; k <= files.length; k++) {
    const f = files[(i + k) % files.length];
    if (f.path !== path && !viewed(f)) return f;
  }
  return null;
}

// ---- staging and committing (write.js runs the commands; this is the reading of what they print)

/** How much of a file's change is in the index: "all", "part" (staged, then changed again), "none" or "conflict". */
export function stageOf(f) {
  if (f.conflict) return "conflict";
  if (f.fresh || f.x === " ") return "none";
  return f.y === " " ? "all" : "part";
}

/** The changed files as two lists: `staged` (what a commit would take) and `rest`. A partly staged file is in both. */
export function groups(files) {
  const staged = [], rest = [];
  for (const f of files) {
    const s = stageOf(f);
    if (s === "all" || s === "part") staged.push(f);
    if (s !== "all") rest.push(f);
  }
  return { staged, rest };
}

// A short number for a text: equal texts give equal numbers (cyrb53).
function print(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/**
 * `git diff --cached --raw --no-abbrev -z --no-renames`: what the index holds that HEAD does not, as
 * { files: [{ status, path }], print }. `print` changes whenever a staged file's content, mode or name does:
 * a commit is made only when it still is what the person was shown.
 */
export function parseStaged(text) {
  const parts = String(text ?? "").split("\0"), files = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    if (!parts[i].startsWith(":")) break;
    files.push({ status: parts[i].split(" ")[4]?.[0] ?? "M", path: parts[i + 1] });
  }
  return { files, print: print(String(text ?? "")) };
}

/** A commit message as typed, tidied the way git would: { text, subject, body }. Empty text: nothing to commit with. */
export function commitText(typed) {
  const lines = String(typed ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, ""));
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return { text: lines.join("\n"), subject: lines[0] ?? "", body: lines.slice(1).join("\n").replace(/^\n+/, "") };
}

/** `git var GIT_AUTHOR_IDENT` ("Kim <kim@example.com> 1700000000 +0900") as { name, email }, or null. */
export function parseIdent(text) {
  const m = /^(.*?) <([^>]*)> \d+ [+-]\d{4}\s*$/.exec(String(text ?? "").trim());
  return m && m[1] && m[2] ? { name: m[1], email: m[2] } : null;
}
