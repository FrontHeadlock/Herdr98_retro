// The Git tab's two views of the past, drawn by panel.js under its header:
//   HistoryView    a branch's commits, newest first (the ones not pushed yet marked), and under the list the files
//                  of the commit that was clicked; a click on a file shows what that commit changed in it
//   BranchesView   the local branches with their distance from upstream, and the repository's worktrees with how
//                  many terminals are in each; a branch shows its history, a worktree is pinned in the tab
// Both read only, and only when the repository's HEAD or branch moved since the last read (sync()).

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, setShared, openOverlay } from "herdr";
import { openAgent, C, unit, button, field, win98Icon } from "../w98.js";
import { MOD, PART, DONE, VIEWED, PIN, log, unpushed, commitFiles, refs, terminalsIn } from "./repo.js";
import { fileKey, isViewed } from "./git.js";
import { ago, stamp, track } from "./history.js";

const GREEN = "#005000", PAGE = 100;
const base = (p) => String(p).split("/").pop();
const dir = (p) => { const i = String(p).lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i + 1); };
const hover = () => "#dcdcf0";
const empty = (u, text, color) => div().p(u(6)).text_color(color ?? C.dim).child(text);

/**
 * One file of a list: status letter, name, folder, lines added and removed. o: { sel (shown in the diff window),
 * done (viewed), box (an element in front, the viewed box), onClick }.
 */
export function fileRow(u, id, f, o = {}) {
  const ink = (c) => (o.sel ? C.white : c);
  const letter = { M: C.navy, A: GREEN, D: C.warnText, U: C.warnText, "?": C.dim };
  let r = h_flex().id(id).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center().cursor_pointer()
    .tooltip(f.path)
    .when(Boolean(o.box), (e) => e.child(o.box))
    .child(div().flex_none().w(u(9)).text_color(ink(letter[f.status] ?? C.text)).child(f.status))
    .child(h_flex().flex_1().min_w(0).gap(u(4))
      .child(div().flex_shrink_0().max_w("70%").truncate().text_color(ink(o.done ? C.dim : C.text)).child(base(f.path)))
      .child(div().flex_1().min_w(0).truncate().text_color(ink(C.dim)).child(dir(f.path))))
    .child(div().flex_none().text_color(ink(GREEN)).child(f.fresh ? "new" : f.binary ? "bin" : f.add ? `+${f.add}` : ""))
    .child(div().flex_none().text_color(ink(C.warnText)).child(!f.fresh && !f.binary && f.del ? `-${f.del}` : ""))
    .when(Boolean(o.tail), (e) => e.child(o.tail));
  if (o.onClick) r = r.on_click((e, c) => o.onClick(e, c));
  return o.sel ? r.bg(C.navy) : r.hover((x) => x.bg(hover()));
}

export class HistoryView {
  constructor() { this.key = null; this.commits = []; this.more = false; this.ahead = new Set(); this.sel = null; this.files = null; this.loading = false; this.error = ""; this.branch = null; this.seen = shared(DONE)?.n ?? 0; }

  // What the list depends on: the repository, the branch shown, and where HEAD and the upstream are.
  keyOf(s) { return JSON.stringify([s.on, s.root, this.branch, s.head, s.branch.name, s.branch.ahead, s.branch.behind]); }

  /** Reads the list when the repository moved since it was read. Call it on a timer and after a click. */
  sync(cx, s, force = false) {
    if (!s || this.loading) return;
    // The branch that was shown has been deleted: back to the checked out one.
    const d = shared(DONE);
    if (d && d.n !== this.seen) { this.seen = d.n; if (d.kind === "tree" && d.gone && d.gone === this.branch) { this.branch = null; this.commits = []; this.sel = null; this.files = null; } }
    const key = this.keyOf(s);
    if (key === this.key && !force) return;
    const same = this.key !== null && JSON.parse(this.key)[1] === s.root && JSON.parse(this.key)[2] === this.branch;
    this.load(cx, s, key, same ? Math.max(PAGE, this.commits.length) : PAGE, 0);
  }

  load(cx, s, key, count, skip) {
    this.loading = true;
    const branch = this.branch;
    cx.spawn(async (c) => {
      let page = null, ahead = null, error = "";
      try {
        page = await log(s.root, s.on, { branch, skip, count });
        ahead = await unpushed(s.root, s.on, branch);
      } catch (e) { error = String(e?.message ?? e); }
      this.loading = false;
      if (branch !== this.branch) { c.notify(); return; }
      this.error = error;
      if (page) {
        this.commits = skip ? [...this.commits, ...page.commits] : page.commits;
        this.more = page.more;
        this.ahead = ahead ?? new Set();
        this.key = key;
        if (this.sel && !this.commits.some((x) => x.sha === this.sel)) { this.sel = null; this.files = null; }
      } else if (!skip) this.key = key; // a failed read is not tried again until something moves
      c.notify();
    });
    cx.notify();
  }

  /** Shows another branch's commits (a short name), or the checked out one's (null). */
  show(cx, s, branch) {
    if (branch === this.branch) return;
    this.branch = branch; this.commits = []; this.more = false; this.sel = null; this.files = null; this.key = null; this.error = "";
    this.sync(cx, s);
  }

  pick(cx, s, commit) {
    if (this.sel === commit.sha) { this.sel = null; this.files = null; cx.notify(); return; }
    this.sel = commit.sha; this.files = null; this.fileError = "";
    cx.spawn(async (c) => {
      let files = null, error = "";
      try { files = await commitFiles(s.root, s.on, { sha: commit.sha, parent: commit.parents[0] ?? null }); } catch (e) { error = String(e?.message ?? e); }
      if (this.sel !== commit.sha) return;
      this.files = files ?? []; this.fileError = error;
      c.notify();
    });
    cx.notify();
  }

  /** Selects the commit the diff window was asked to show (once for each request), so the list says where it is. */
  follow(cx, s, open) {
    const sha = open?.commit?.sha;
    if (!sha || open.n === this.followed || open.root !== s.root) return;
    const c = this.commits.find((x) => x.sha === sha);
    if (!c) return;
    this.followed = open.n;
    if (this.sel !== sha) this.pick(cx, s, c);
  }

  status() {
    if (!this.key) return this.loading ? "Reading..." : "";
    const n = this.commits.filter((c) => this.ahead.has(c.sha)).length;
    return `${this.commits.length}${this.more ? "+" : ""} commits${n ? `, ${n} not pushed` : ""}`;
  }

  /** o: { open: the shared diff request, onFile(commit, file), shows: whether the diff window is on screen }. */
  render(u, s, o) {
    const now = Date.now() / 1000, marks = shared(VIEWED) ?? {};
    const chip = (r) => div().flex_none().max_w(u(84)).truncate().px(u(2)).border(u(1))
      .when(r.head, (e) => e.border_color(C.navy).bg(C.navy).text_color(C.white))
      .when(!r.head, (e) => e.border_color(C.gray).bg(C.white).text_color(r.kind === "tag" ? C.midText : C.dim))
      .child(r.name);
    const row = (c, i) => {
      const sel = this.sel === c.sha, up = this.ahead.has(c.sha), ink = (x) => (sel ? C.white : x);
      let r = h_flex().id(`git-c-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center().cursor_pointer()
        .tooltip(`${c.sha.slice(0, 7)}  ${c.author}  ${stamp(c.at)}${up ? "  (not pushed)" : ""}${c.parents.length > 1 ? "  (merge)" : ""}`)
        .child(div().flex_none().w(u(8)).text_color(ink(GREEN)).child(up ? "\u2191" : ""))
        .children(c.refs.filter((x) => x.kind !== "head").slice(0, 2).map(chip))
        .child(div().flex_1().min_w(0).truncate().text_color(ink(c.parents.length > 1 ? C.dim : C.text)).child(c.subject || "(no message)"))
        .child(div().flex_none().text_color(ink(C.dim)).child(ago(c.at, now)))
        .on_click((_e, cx) => this.pick(cx, s, c));
      return sel ? r.bg(C.navy) : r.hover((x) => x.bg(hover()));
    };
    const list = v_flex().id(`git-log-${s.root}-${this.branch ?? ""}`).flex_1().min_h(0).overflow_y_scrollbar();
    if (this.error && !this.commits.length) list.child(empty(u, this.error, C.warnText));
    else if (!this.key) list.child(empty(u, "Reading..."));
    else if (!this.commits.length) list.child(empty(u, "No commits yet."));
    else {
      this.commits.forEach((c, i) => list.child(row(c, i)));
      if (this.more) list.child(h_flex().id("git-log-more").flex_none().h(u(20)).px(u(3)).items_center().cursor_pointer().text_color(C.navy)
        .hover((x) => x.bg(hover())).child(this.loading ? "Reading..." : `Show ${PAGE} more...`)
        .on_click((_e, cx) => { if (!this.loading) this.load(cx, s, this.key, PAGE, this.commits.length); }));
    }
    const parts = [field(u, list, { pad: [1, 1] }).flex_1().min_h(0)];
    const c = this.sel ? this.commits.find((x) => x.sha === this.sel) : null;
    if (c) {
      const files = v_flex().id(`git-cf-${c.sha}`).flex_1().min_h(0).overflow_y_scrollbar();
      if (!this.files) files.child(empty(u, "Reading..."));
      else if (this.fileError) files.child(empty(u, this.fileError, C.warnText));
      else if (!this.files.length) files.child(empty(u, c.parents.length > 1 ? "A merge with nothing changed against its first parent." : "No files changed."));
      else this.files.slice(0, 400).forEach((f, i) => {
        const sel = Boolean(o.shows && o.open?.commit?.sha === c.sha && o.open.root === s.root && o.open.path === f.path);
        files.child(fileRow(u, `git-cf-${i}`, f, { sel, done: isViewed(marks, fileKey(s.on, s.root, `${c.sha}:${f.path}`), f), onClick: (_e, cx) => { o.onFile(c, f); cx.notify(); } }));
      });
      const add = (this.files ?? []).reduce((n, f) => n + (f.add ?? 0), 0), del = (this.files ?? []).reduce((n, f) => n + (f.del ?? 0), 0);
      parts.push(v_flex().flex_none().h(u(200)).gap(u(3))
        .child(h_flex().flex_none().gap(u(5)).items_center()
          .child(div().flex_none().font_weight(700).child(c.sha.slice(0, 7)))
          .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(`${c.author}, ${stamp(c.at)}`))
          .when(Boolean(this.files?.length), (e) => e.child(div().flex_none().text_color(GREEN).child(`+${add}`)).child(div().flex_none().text_color(C.warnText).child(`-${del}`))))
        .child(div().id(`git-cs-${c.sha}`).flex_none().max_h(u(39)).overflow_hidden().tooltip(c.subject).child(c.subject || "(no message)"))
        .child(field(u, files, { pad: [1, 1] }).flex_1().min_h(0)));
    }
    return parts;
  }
}

/**
 * Opens the dialog that tidies worktrees (tree.js); it does nothing until its button is pressed.
 * kind "remove": the linked worktree at `path`; "prune": every worktree whose folder is gone; "branch": the local
 * branch `name`.
 */
export function openTree(kind, s, path, name) {
  return openOverlay({ mod: MOD, kind: "dialog", modal: true, frame: "none", width: unit()(400),
    props: { part: PART, role: "tree", kind, root: s.root, on: s.on ?? null, path: path ?? null, name: name ?? null } });
}

export class BranchesView {
  constructor() { this.key = null; this.branches = []; this.worktrees = []; this.loading = false; this.error = ""; this.seen = shared(DONE)?.n ?? 0; }

  sync(cx, s, force = false) {
    if (!s || this.loading) return;
    // A worktree was removed or forgotten: HEAD did not move, so the list is read again on that word.
    const d = shared(DONE);
    if (d && d.n !== this.seen) { this.seen = d.n; if (d.kind === "tree") force = true; }
    const key = JSON.stringify([s.on, s.root, s.head, s.branch.name, s.branch.ahead, s.branch.behind]);
    if (key === this.key && !force) return;
    this.loading = true;
    cx.spawn(async (c) => {
      let got = null, error = "";
      try { got = await refs(s.root, s.on); } catch (e) { error = String(e?.message ?? e); }
      this.loading = false; this.key = key; this.error = error;
      if (got) { this.branches = got.branches; this.worktrees = got.worktrees; }
      c.notify();
    });
  }

  status() {
    if (!this.key) return this.loading ? "Reading..." : "";
    const trees = this.worktrees.length;
    return `${this.branches.length} ${this.branches.length === 1 ? "branch" : "branches"}${trees ? `, ${trees} ${trees === 1 ? "worktree" : "worktrees"}` : ""}`;
  }

  /** o: { onBranch(name or null for the checked out one) }. */
  render(u, s, o) {
    const now = Date.now() / 1000, pin = shared(PIN);
    const caption = (text) => div().flex_none().text_color(C.dim).child(text);
    // A branch that a worktree has checked out cannot be deleted: the small button says where it is.
    const held = new Map(this.worktrees.filter((w) => w.branch).map((w) => [w.branch, w.path]));
    const branch = (b, i) => {
      const t = track(b, "\u2191", "\u2193"), at = held.get(b.name);
      return h_flex().id(`git-b-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center().cursor_pointer().hover((x) => x.bg(hover()))
        .tooltip(`${b.sha.slice(0, 7)}  ${b.subject}${b.upstream ? `\nTracks ${b.upstream}` : "\nNo upstream"}`)
        .child(div().flex_none().w(u(8)).flex().items_center().when(b.current, (e) => e.child(div().w(u(5)).h(u(5)).rounded(u(3)).bg(C.text))))
        .child(div().flex_1().min_w(0).truncate().when(b.current, (e) => e.font_weight(700)).child(b.name))
        .child(div().flex_none().text_color(b.gone ? C.warnText : t === "local" ? C.dim : GREEN).child(t))
        .child(div().flex_none().w(u(24)).text_right().text_color(C.dim).child(ago(b.at, now)))
        .child(button(u, `git-b-del-${i}`, div().w(u(7)).h(u(1)).bg(at || b.current ? C.gray : C.text), () => openTree("branch", s, null, b.name),
          { w: 15, h: 14, pad: [0, 0], radius: 3, disabled: Boolean(at) || b.current, tooltip: b.current ? "Checked out here: it cannot be deleted" : at ? `Checked out in ${at}: it cannot be deleted` : "Delete this branch..." }).flex_none())
        .on_click((_e, cx) => { o.onBranch(b.current ? null : b.name, cx); cx.notify(); });
    };
    const tree = (w, i) => {
      const here = w.path === s.root, n = terminalsIn(w.path, s.on), pinned = pin?.cwd === w.path;
      return h_flex().id(`git-w-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center().cursor_pointer().hover((x) => x.bg(hover()))
        .tooltip(`${w.path}${here ? "\nShown now" : "\nClick to show this worktree and stay on it"}`)
        .child(win98Icon(u, here ? "folder-open" : "folder", 16))
        .child(div().flex_shrink_0().max_w("45%").truncate().when(here, (e) => e.font_weight(700)).child(base(w.path)))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(w.bare ? "(bare)" : w.detached ? `(detached ${String(w.sha ?? "").slice(0, 7)})` : w.branch ?? ""))
        .when(w.locked, (e) => e.child(div().flex_none().text_color(C.dim).child("locked")))
        .when(w.prunable, (e) => e.child(div().flex_none().text_color(C.warnText).child("missing")))
        .child(div().flex_none().text_color(n ? C.text : C.dim).child(n ? `${n} term.` : ""))
        .when(!w.bare && !w.prunable, (e) => e.child(button(u, `git-w-agent-${i}`, "Agent...", () => openAgent({ folder: w.path, on: s.on ?? null }), { h: 16, pad: [0, 4], tooltip: "Start an agent in this worktree..." }).flex_none()))
        // The first one listed is the main checkout: it is never removed.
        .when(i > 0 && !w.bare && !w.prunable, (e) => e.child(button(u, `git-w-remove-${i}`, "Remove...", () => openTree("remove", s, w.path), { h: 16, pad: [0, 4], disabled: w.locked, tooltip: w.locked ? "Locked: unlock it in a terminal first" : "Delete this worktree's folder (its branch stays)..." }).flex_none()))
        .when(Boolean(w.prunable), (e) => e.child(button(u, `git-w-forget-${i}`, "Forget...", () => openTree("prune", s), { h: 16, pad: [0, 4], tooltip: "Its folder is gone: forget this worktree..." }).flex_none()))
        .on_click((_e, cx) => { if (!w.bare && !w.prunable) setShared(PIN, pinned ? null : { cwd: w.path, on: s.on }); cx.notify(); });
    };
    const blist = v_flex().id(`git-branches-${s.root}`).flex_1().min_h(0).overflow_y_scrollbar();
    if (this.error) blist.child(empty(u, this.error, C.warnText));
    else if (!this.key) blist.child(empty(u, "Reading..."));
    else if (!this.branches.length) blist.child(empty(u, "No branches yet."));
    else this.branches.forEach((b, i) => blist.child(branch(b, i)));
    const wlist = v_flex().id(`git-trees-${s.root}`).flex_1().min_h(0).overflow_y_scrollbar();
    // A repository always has one, its own checkout: an empty list means git's answer could not be read (repo.js, refs).
    if (this.key && !this.error && !this.worktrees.length) wlist.child(empty(u, "The worktrees could not be read."));
    this.worktrees.forEach((w, i) => wlist.child(tree(w, i)));
    const rows = Math.min(6, Math.max(1, this.worktrees.length));
    return [
      caption("Branches (click one to see its commits, \u2212 to delete it)"),
      field(u, blist, { pad: [1, 1] }).flex_1().min_h(0),
      caption("Worktrees (click one to stay on it)"),
      field(u, wlist, { pad: [1, 1] }).flex_none().h(u(rows * 18 + 4)),
    ];
  }
}
