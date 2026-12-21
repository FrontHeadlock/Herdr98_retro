// The Git tab of the right panel: the repository the focused terminal is in and its branch, then one of three
// views (shared `desk-git.view`): Changes, the files that differ from HEAD with their lines added and removed;
// History and Branches (views.js); PRs, the repository's open pull requests on GitHub (pulls.js). A click on a file shows its change in the diff window
// (the layout's git-diff block, viewer.js); the box in front of a file marks it as viewed.
// Reads only. It reads while it is on screen and Herdr is the active app: when the folder watch reports a change
// (local repositories), and every 10 s.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, shared, setShared, checking, window as appWindow } from "herdr";
import { C, mac, unit, button, field, group, radio, statusBar, page, win98Icon } from "../w98.js";
import { OPEN, VIEWED, PIN, VIEW, DIFF_BLOCK, location, findRoot, scan, latest, shown, hasBlock, commands, Follow } from "./repo.js";
import { totals, branchLine, fileKey, isViewed, setViewed } from "./git.js";
import { HistoryView, BranchesView, fileRow, openTree } from "./views.js";
import { PullsView } from "./pulls.js";
import { ChangesView } from "./changes.js";
import { SyncBar } from "./syncbar.js";

const VIEWS = [["changes", "Changes"], ["history", "History"], ["branches", "Branches"], ["pulls", "PRs"]];
const view = () => (VIEWS.some((v) => v[0] === shared(VIEW)) ? shared(VIEW) : "changes");

const MOST_ROWS = 400;
const GREEN = "#006000";
const base = (p) => String(p).split("/").pop();
// The mark in a ticked box: Win98's check, System 7's cross from corner to corner.
const tick = (u, color) => (mac()
  ? div().text_size(u(11)).line_height(`${u(9)}px`).text_color(color).child("\u00d7")
  : svg("mods/herdr-desk/base/icons/check.svg").w(u(7)).h(u(7)).text_color(color));
const dir = (p) => { const i = String(p).lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i + 1); };

export default class Panel {
  init(_p, cx) {
    this.loc = null; this.locKey = null; this.root = null; this.state = null; this.error = ""; this.loading = false;
    this.watch = new Follow();
    this.history = new HistoryView(); this.branches = new BranchesView(); this.pulls = new PullsView(); this.changes = new ChangesView(); this.bar = new SyncBar();
    if (checking()) return;
    cx.timer.every(500, (c) => this.tick(c));
    commands(cx, null, null, (cmd, c) => this.command(cmd, c));
  }

  // desk-git.pr:<number>, ask:<check|threads>, stage:<file>, unstage:<file> and commit, which only the Git tab answers.
  command(cmd, cx) {
    const s = this.state;
    if (cmd.startsWith("pr:")) {
      const n = Number(cmd.slice(3));
      if (!Number.isInteger(n) || n <= 0) return;
      setShared(VIEW, "pulls");
      this.pulls.choose(cx, s, n);
    } else if (cmd.startsWith("ask:")) { if (s && view() === "pulls") this.pulls.askAbout(cx, s, cmd.slice(4)); }
    else if (cmd.startsWith("message:")) { if (s) { setShared(VIEW, "changes"); this.changes.input.set_value(cmd.slice(8)); } }
    else if (cmd === "fetch") { if (s) this.bar.fetch(cx, s, (c) => this.read(c)); }
    else if (cmd === "pull" || cmd === "push") { if (s) this.bar.open(cmd, s); }
    else if (cmd === "commit") { if (s) { setShared(VIEW, "changes"); this.changes.ask(s); } }
    // tree:<folder> and prune open their dialogs, which do nothing until confirmed there
    else if (cmd.startsWith("branch:")) { if (s) { setShared(VIEW, "branches"); openTree("branch", s, null, cmd.slice(7)); } }
    else if (cmd.startsWith("tree:") || cmd === "prune") { if (s) { setShared(VIEW, "branches"); openTree(cmd === "prune" ? "prune" : "remove", s, cmd === "prune" ? null : cmd.slice(5)); } }
    else if (s) {
      // stage:<file> and unstage:<file>, an absolute path in the shown repository
      const stage = cmd.startsWith("stage:"), path = cmd.slice(stage ? 6 : 8), f = path.startsWith(s.root + "/") ? s.files.find((x) => x.path === path.slice(s.root.length + 1)) : null;
      if (f) this.changes[stage ? "stage" : "unstage"](cx, s, f, (c) => this.read(c));
    }
  }

  tick(cx) {
    if (!shown(null)) return;
    // Behind another app the tab may still be in view (a second screen): it keeps up, ten times slower.
    if (appWindow()?.active === false && (this.idle = ((this.idle ?? 0) + 1) % 10) !== 1) return;
    // A pinned folder (the Pin button, desk-git.show:<folder>) is shown whatever terminal has the focus.
    const pin = shared(PIN);
    const loc = pin?.cwd ? { cwd: pin.cwd, on: pin.on ?? null, space: null, pinned: true } : location(this.loc?.pinned ? null : this.loc), key = JSON.stringify(loc);
    if (key !== this.locKey) { this.loc = loc; this.locKey = key; this.visit(cx); return; }
    if (!this.loading && this.root && this.watch.due()) this.read(cx);
    // The diff window read the status after it staged a file: show that at once.
    const newer = this.root ? latest(this.root, loc?.on ?? null) : null;
    if (newer && this.state && this.state.root === this.root && newer.at > this.state.at) { this.state = newer; cx.notify(); }
    const cur = this.state && this.state.root === this.root ? this.state : null;
    this.changes.sync(cx, cur, (c) => this.read(c));
    this.bar.sync(cx, cur, (c) => this.read(c));
    this.past(cx);
  }

  // History and Branches read again when the status read shows that HEAD or the branch moved.
  past(cx, force = false) {
    const s = this.state, v = view();
    if (!s || s.root !== this.root) return;
    if (v === "history") { this.history.sync(cx, s, force); this.history.follow(cx, s, shared(OPEN)); }
    else if (v === "branches") this.branches.sync(cx, s, force);
    else if (v === "pulls") this.pulls.sync(cx, s, force);
  }

  // The focused terminal moved to another folder: find its repository, and show what is known of it at once.
  visit(cx) {
    const loc = this.loc, key = this.locKey;
    this.error = "";
    if (!loc?.cwd) { this.root = null; this.state = null; this.watch.stop(); cx.notify(); return; }
    this.finding = true;
    cx.spawn(async (c) => {
      const root = await findRoot(loc.cwd, loc.on);
      if (this.locKey !== key) return;
      this.finding = false;
      if (root !== this.root) { this.root = root; this.state = root ? latest(root, loc.on) : null; }
      this.watch.follow(c, root, loc.on);
      if (root) this.read(c); else c.notify();
    });
    cx.notify();
  }

  read(cx) {
    const root = this.root, on = this.loc?.on ?? null;
    if (!root || this.loading) return;
    this.loading = true;
    const started = Date.now();
    this.watch.follow(cx, root, on);
    cx.spawn(async (c) => {
      let state = null, error = "";
      try { state = await scan(root, on); } catch (e) { error = String(e?.message ?? e); }
      this.loading = false;
      this.watch.done(started, Date.now() - started);
      if (this.root !== root) return;
      if (state) this.state = state;
      this.error = error;
      this.past(c);
      c.notify();
    });
  }

  // Shows a file in the diff window: what is not committed, or (commit) what that commit changed in it.
  open(f, commit) {
    const s = this.state;
    if (!s) return;
    setShared(OPEN, { root: s.root, on: s.on, path: f.path, n: Date.now(), ...(commit ? { commit: { sha: commit.sha, parent: commit.parents[0] ?? null, subject: commit.subject } } : {}) });
    if (hasBlock(DIFF_BLOCK)) run("layout.show", { id: DIFF_BLOCK });
  }

  toggle(f) {
    const s = this.state, key = fileKey(s.on, s.root, f.path), marks = shared(VIEWED) ?? {};
    setShared(VIEWED, setViewed(marks, key, f, !isViewed(marks, key, f)));
  }

  render(cx) {
    const u = unit();
    if (checking()) return page(u, div().size_full());
    // The first frame, and a tab shown again after a while: read now rather than at the next tick.
    if (this.locKey === null) cx.timer.after(1, (c) => this.tick(c));
    const s = this.state && this.state.root === this.root ? this.state : null, files = s?.files ?? [], marks = shared(VIEWED) ?? {}, open = shared(OPEN);
    const own = (el) => el.on_mouse_down("left", (_e, c) => c.stop_propagation());
    const viewed = (f) => isViewed(marks, fileKey(s.on, s.root, f.path), f);
    const seen = s ? files.filter(viewed).length : 0;
    const t = totals(files), pinned = Boolean(shared(PIN)?.cwd), v = view();
    const shows = Boolean(open) && hasBlock(DIFF_BLOCK) && shown("diff");

    // ---- which repository, which branch
    const line = (label, value, o = {}) => h_flex().gap(u(4)).items_center()
      .child(div().flex_none().w(u(46)).text_color(C.gray).child(label))
      .child(div().flex_1().min_w(0).truncate().when(Boolean(o.bold), (e) => e.font_weight(700)).when(Boolean(o.tip), (e) => e.id(`git-${label}`).tooltip(o.tip)).child(value));
    const head = v_flex().gap(u(3));
    if (this.root) {
      head.child(h_flex().gap(u(4)).items_center().child(win98Icon(u, "folder-open", 16)).child(div().flex_1().min_w(0).truncate().font_weight(700).child(base(this.root))))
        .child(line("Path", this.root, { tip: this.root }))
        .child(line("Branch", s ? branchLine(s.branch, "\u2191", "\u2193") || "(unknown)" : "...", { tip: s?.branch?.upstream ? `Tracks ${s.branch.upstream}` : undefined }));
      if (s?.on) head.child(line("On", s.on));
      if (s) {
        const sync = this.bar.render(u, s, (c) => this.read(c));
        head.child(sync.row);
        if (sync.note) head.child(sync.note);
      }
    } else {
      head.child(h_flex().gap(u(4)).items_center().child(win98Icon(u, "folder", 16)).child(div().flex_1().min_w(0).truncate().font_weight(700).child(this.loc?.cwd ? base(this.loc.cwd) || "/" : "No folder")))
        .child(div().text_color(C.gray).child(this.finding ? "Looking for a repository..." : this.loc?.cwd ? "This folder is not in a Git repository." : "Focus a terminal to see its repository."));
      if (this.loc?.cwd) head.child(line("Path", this.loc.cwd, { tip: this.loc.cwd }));
    }

    const modes = h_flex().flex_none().gap(u(7)).items_center()
      .children(VIEWS.map(([id, name]) => radio(u, `git-view-${id}`, name, v === id, (_e, c) => { setShared(VIEW, id); c.timer.after(1, (cc) => this.past(cc)); c.notify(); })));
    const refresh = button(u, "git-refresh", "Refresh", (_e, c) => { if (this.root) { this.read(c); this.past(c, true); } else { this.locKey = null; this.tick(c); } }, { h: 22, pad: [0, 6] }).flex_none();
    const pin = button(u, "git-pin", "Pin", (_e, c) => { setShared(PIN, pinned ? null : this.root ? { cwd: this.root, on: this.loc?.on ?? null } : null); this.tick(c); c.notify(); },
      { h: 22, pad: [0, 6], toggled: pinned, disabled: !pinned && !this.root, tooltip: pinned ? "Pinned: click to follow the focused terminal again" : "Stay on this repository when the focus moves to another terminal" }).flex_none();
    const bar = h_flex().flex_none().gap(u(4)).items_center().child(refresh).child(pin);
    // Elements are single-use: the bar and the view's parts are complete before they go into the page.
    const parts = [];
    let count = !s ? (this.loading || this.finding ? "Reading..." : "") : "";

    if (!s || v === "changes") {
      // ---- the files that differ from HEAD
      // A file's row: the viewed box, the letter, the name, the counts, then the stage or unstage button.
      const row = (f, id, tail) => {
        const sel = shows && Boolean(s) && !open.commit && open.root === s.root && (open.on ?? null) === s.on && open.path === f.path;
        const done = viewed(f);
        const box = own(div().id(`git-v-${id}`).flex_none().w(u(11)).h(u(11)).border(u(1)).border_color(sel ? C.white : C.dark).bg(sel ? C.navy : C.white)
          .flex().items_center().justify_center().text_color(sel ? C.white : C.text)
          .tooltip(done ? "Viewed: click to clear" : "Mark as viewed")
          .when(done, (e) => e.child(tick(u, sel ? C.white : C.text)))
          .on_click((_e, c) => { this.toggle(f); c.notify(); }));
        return fileRow(u, `git-f-${id}`, f, { sel, done, box, tail, onClick: (_e, c) => { this.open(f); c.notify(); } });
      };
      const note = !this.root ? "" : this.error || "Reading...";
      parts.push(...this.changes.render(u, s, { row, most: MOST_ROWS, note, refresh: (c) => this.read(c) }));
      bar.child(button(u, "git-next", "Next unviewed", (_e, c) => { const f = files.find((x) => !viewed(x)); if (f) this.open(f); c.notify(); }, { h: 22, pad: [0, 6], disabled: !s || seen >= files.length }).flex_none())
        .child(div().flex_1())
        .when(Boolean(s && files.length), (e) => e.child(div().flex_none().text_color(GREEN).child(`+${t.add}`)).child(div().flex_none().text_color(C.warn).child(`-${t.del}`)));
      if (s) count = `${s.total} changed, ${seen} viewed`;
    } else if (v === "history") {
      const h = this.history;
      bar.child(div().flex_1().min_w(0).truncate().text_color(C.gray).child(h.branch ? `Branch ${h.branch}` : "Checked out branch"))
        .when(Boolean(h.branch), (e) => e.child(button(u, "git-head", "Back to HEAD", (_e, c) => { h.show(c, s, null); c.notify(); }, { h: 22, pad: [0, 6] }).flex_none()));
      parts.push(...h.render(u, s, { open, shows, onFile: (c, f) => this.open(f, c) }));
      count = h.status();
    } else if (v === "pulls") {
      parts.push(...this.pulls.render(u, s));
      count = this.pulls.status();
    } else {
      const b = this.branches;
      parts.push(...b.render(u, s, { onBranch: (name, c) => { this.history.show(c, s, name); setShared(VIEW, "history"); } }));
      count = b.status();
    }

    const body = v_flex().size_full().p(u(6)).gap(u(5)).child(group(u, head, { pad: [6, 6] })).child(modes).child(bar).children(parts)
      .when(Boolean(this.error && s), (e) => e.child(div().flex_none().text_color(C.warn).truncate().child(this.error)))
      .child(statusBar(u, [count, [s ? branchLine(s.branch, "\u2191", "\u2193") : "", 110]]));
    return page(u, body);
  }
}
