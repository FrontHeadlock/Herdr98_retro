// What git prints about a repository's past, as data: the commits of `git log`, the files of one commit, the
// branches of `git for-each-ref` and the checkouts of `git worktree list`.
// Nothing here touches the app, so it runs under `node --test` (history.test.mjs).

/** One commit a record: fields split by 0x1f, records ended by 0x1e. Used with `git log --decorate=full`. */
export const LOG_FORMAT = "%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e";
/** One branch a line, fields split by 0x1f. Used with `git for-each-ref refs/heads`. */
export const REF_FORMAT = "%(HEAD)%1f%(refname:lstrip=2)%1f%(upstream:short)%1f%(upstream:track,nobracket)%1f%(committerdate:unix)%1f%(objectname)%1f%(contents:subject)";

/** A full commit id and nothing else: what may be given to git as a revision. */
export const oid = (s) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s || "");

// "HEAD -> refs/heads/main, refs/remotes/origin/main, tag: refs/tags/v1" as [{ name, kind, head }].
function decorations(text) {
  const out = [];
  for (let part of String(text ?? "").split(", ")) {
    if (!part) continue;
    let head = false;
    if (part.startsWith("HEAD -> ")) { head = true; part = part.slice(8); }
    else if (part === "HEAD") { out.push({ name: "HEAD", kind: "head", head: true }); continue; }
    if (part.startsWith("tag: ")) part = part.slice(5);
    const m = /^refs\/(heads|remotes|tags)\/(.+)$/.exec(part);
    if (!m) continue;
    if (m[1] === "remotes" && m[2].endsWith("/HEAD")) continue;
    out.push({ name: m[2], kind: m[1] === "heads" ? "branch" : m[1] === "remotes" ? "remote" : "tag", head });
  }
  return out;
}

/** `git log --decorate=full --format=LOG_FORMAT`: [{ sha, parents, author, at (seconds), refs, subject }]. */
export function parseLog(text) {
  const out = [];
  for (const rec of String(text ?? "").split("\x1e")) {
    const f = rec.replace(/^\n/, "").split("\x1f");
    if (f.length < 6 || !oid(f[0])) continue;
    out.push({ sha: f[0], parents: f[1] ? f[1].split(" ") : [], author: f[2], at: Number(f[3]) || 0, refs: decorations(f[4]), subject: f.slice(5).join("\x1f") });
  }
  return out;
}

/** `--name-status -z` (without renames): [{ path, status }], in git's order. */
export function parseNameStatus(text) {
  const f = String(text ?? "").split("\0"), out = [];
  for (let i = 0; i + 1 < f.length; i += 2) if (f[i]) out.push({ status: f[i][0] === "T" ? "M" : f[i][0], path: f[i + 1] });
  return out;
}

/** `git for-each-ref --format=REF_FORMAT refs/heads`: [{ name, current, upstream, ahead, behind, gone, at, sha, subject }]. */
export function parseRefs(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const f = line.split("\x1f");
    if (f.length < 7 || !f[1]) continue;
    const track = f[3];
    out.push({
      name: f[1], current: f[0] === "*", upstream: f[2] || null, gone: track === "gone",
      ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0), behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
      at: Number(f[4]) || 0, sha: f[5], subject: f.slice(6).join("\x1f"),
    });
  }
  return out;
}

/** `git worktree list --porcelain`: [{ path, sha, branch (short name or null), detached, bare, locked, prunable }]. */
export function parseWorktrees(text) {
  const out = [];
  for (const block of String(text ?? "").split(/\n\n+/)) {
    let w = null;
    for (const line of block.split("\n")) {
      const sp = line.indexOf(" "), key = sp < 0 ? line : line.slice(0, sp), value = sp < 0 ? "" : line.slice(sp + 1);
      if (key === "worktree") w = { path: value, sha: null, branch: null, detached: false, bare: false, locked: false, prunable: false };
      else if (!w) continue;
      else if (key === "HEAD") w.sha = value;
      else if (key === "branch") w.branch = value.replace(/^refs\/heads\//, "");
      else if (key === "detached" || key === "bare" || key === "locked" || key === "prunable") w[key] = true;
    }
    if (w) out.push(w);
  }
  return out;
}

/** How long ago, in a few characters: "now", "5m", "3h", "2d", "4w", "7mo", "2y". Times in seconds. */
export function ago(at, now) {
  const s = Math.max(0, now - at);
  if (!at) return "";
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 14 * 86400) return `${Math.floor(s / 86400)}d`;
  if (s < 60 * 86400) return `${Math.floor(s / (7 * 86400))}w`;
  if (s < 365 * 86400) return `${Math.floor(s / (30 * 86400))}mo`;
  return `${Math.floor(s / (365 * 86400))}y`;
}

/** A date and time as "2026-12-18 23:05", in the local time zone. */
export function stamp(at) {
  if (!at) return "";
  const d = new Date(at * 1000), p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A branch's distance from its upstream in a few characters: "↑1 ↓2", "gone", "local" (no upstream), "" (level). */
export function track(b, up = "+", down = "-") {
  if (!b.upstream) return "local";
  if (b.gone) return "gone";
  return [b.ahead ? `${up}${b.ahead}` : "", b.behind ? `${down}${b.behind}` : ""].filter(Boolean).join(" ");
}
