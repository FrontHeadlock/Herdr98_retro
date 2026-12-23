// The Git tab of the right panel: the repository the focused terminal is in and its branch, then one of four
// views (shared `desk-git.view`): Changes, the files that differ from HEAD with their lines added and removed;
// History and Branches (views.js); PRs, the repository's open pull requests on GitHub (pulls.js). A click on a file shows its change in the diff window
// (the layout's git-diff block, viewer.js); the box in front of a file marks it as viewed.
// Reads only. It reads while it is on screen and Herdr is the active app: when the folder watch reports a change
// (local repositories), and every 10 s.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, shared, setShared, checking, window as appWindow } from "herdr";
import { C, unit, button, group, radio, statusBar, page, win98Icon, own, checkMark } from "../w98.js";
import { OPEN, VIEWED, PIN, VIEW, DIFF_BLOCK, location, findRoot, scan, latest, shown, hasBlock, commands, Follow } from "./repo.js";
import { base, totals, branchLine, fileKey, isViewed, setViewed } from "./git.js";
import { HistoryView, BranchesView, fileRow, openTree } from "./views.js";
import { PullsView } from "./pulls.js";
import { ChangesView } from "./changes.js";
import { SyncBar } from "./syncbar.js";

const VIEWS = [["changes", "Changes"], ["history", "History"], ["branches", "Branches"], ["pulls", "PRs"]];
const view = () => (VIEWS.some((v) => v[0] === shared(VIEW)) ? shared(VIEW) : "changes");

const MOST_ROWS = 400;

export default class Panel {
  init(_p, cx) {
    this.loc = null; this.locKey = null; this.root = null; this.state = null; this.error = ""; this.loading = false;
    this.watch = new Follow();
    this.history = new HistoryView(); this.branches = new BranchesView(); this.pulls = new PullsView(); this.changes = new ChangesView(); this.bar = new SyncBar();
    if (checking()) return;
    cx.timer.every(500, (c) => this.tick(c));
    commands(cx, null, null, (cmd, c) => this.command(cmd, c));
  }

  // The block is closing: stop watching the repository.
  cleanup() { this.watch.stop(); }

  // herdr-tools.pr:<number>, ask:<check|threads>, stage:<file>, unstage:<file> and commit, which only the Git tab answers.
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
    // A pinned folder (the Pin button, herdr-tools.show:<folder>) is shown whatever terminal has the focus.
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
      if (this.root !== root) { this.read(c); return; } // the focus moved to another repository meanwhile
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

  // ---- drawing

  render(cx) {
    const u = unit();
    if (checking()) return page(u, div().size_full());
    // The first frame, and a tab shown again after a while: read now rather than at the next tick.
    if (this.locKey === null) cx.timer.after(1, (c) => this.tick(c));
    const s = this.state && this.state.root === this.root ? this.state : null, v = view();
    const shown = this.view(u, s, v);
    const body = v_flex().size_full().p(u(6)).gap(u(5))
      .child(group(u, this.header(u, s), { pad: [6, 6] }))
      .child(h_flex().flex_none().gap(u(7)).items_center().children(VIEWS.map(([id, name]) => radio(u, `git-view-${id}`, name, v === id, (_e, c) => {
        setShared(VIEW, id);
        c.timer.after(1, (cc) => this.past(cc));
        c.notify();
      }))))
      .child(this.toolbar(u).children(shown.tools ?? []))
      .children(shown.parts)
      .when(Boolean(this.error && s), (e) => e.child(div().flex_none().text_color(C.warnText).truncate().child(this.error)))
      .child(statusBar(u, [shown.count, [s ? branchLine(s.branch, "↑", "↓") : "", 110]]));
    return page(u, body);
  }

  // Which repository, which branch, and how far it is from its upstream.
  header(u, s) {
    const line = (label, value, tip) => h_flex().gap(u(4)).items_center()
      .child(div().flex_none().w(u(46)).text_color(C.dim).child(label))
      .child(div().flex_1().min_w(0).truncate().when(Boolean(tip), (e) => e.id(`git-${label}`).tooltip(tip)).child(value));
    const title = (icon, name) => h_flex().gap(u(4)).items_center().child(win98Icon(u, icon, 16)).child(div().flex_1().min_w(0).truncate().font_weight(700).child(name));
    const head = v_flex().gap(u(3)), cwd = this.loc?.cwd;
    if (!this.root) {
      head.child(title("folder", cwd ? base(cwd) || "/" : "No folder"))
        .child(div().text_color(C.dim).child(this.finding ? "Looking for a repository..." : cwd ? "This folder is not in a Git repository." : "Focus a terminal to see its repository."));
      return cwd ? head.child(line("Path", cwd, cwd)) : head;
    }
    head.child(title("folder-open", base(this.root)))
      .child(line("Path", this.root, this.root))
      .child(line("Branch", s ? branchLine(s.branch, "↑", "↓") || "(unknown)" : "...", s?.branch?.upstream && `Tracks ${s.branch.upstream}`));
    if (!s) return head;
    if (s.on) head.child(line("On", s.on));
    const sync = this.bar.render(u, s, (c) => this.read(c));
    return head.children([sync.row, sync.note].filter(Boolean));
  }

  // The buttons every view has.
  toolbar(u) {
    const pinned = Boolean(shared(PIN)?.cwd);
    const refresh = (_e, c) => {
      if (this.root) {
        this.read(c);
        this.past(c, true);
      } else {
        this.locKey = null;
        this.tick(c);
      }
    };
    const pin = (_e, c) => {
      setShared(PIN, pinned || !this.root ? null : { cwd: this.root, on: this.loc?.on ?? null });
      this.tick(c);
      c.notify();
    };
    const tooltip = pinned ? "Pinned: click to follow the focused terminal again" : "Stay on this repository when the focus moves to another terminal";
    return h_flex().flex_none().gap(u(4)).items_center()
      .child(button(u, "git-refresh", "Refresh", refresh, { h: 22, pad: [0, 6] }).flex_none())
      .child(button(u, "git-pin", "Pin", pin, { h: 22, pad: [0, 6], toggled: pinned, disabled: !pinned && !this.root, tooltip }).flex_none());
  }

  // The view that is picked: { tools: what it adds to the toolbar, parts: the page under it, count: for the status bar }.
  view(u, s, v) {
    if (!s || v === "changes") return this.changesView(u, s);
    if (v === "history") return this.historyView(u, s);
    if (v === "pulls") return { parts: this.pulls.render(u, s), count: this.pulls.status() };
    const onBranch = (name, c) => {
      this.history.show(c, s, name);
      setShared(VIEW, "history");
    };
    return { parts: this.branches.render(u, s, { onBranch }), count: this.branches.status() };
  }

  // What the diff window shows, when it is on screen.
  opened() { return shared(OPEN) && hasBlock(DIFF_BLOCK) && shown("diff") ? shared(OPEN) : null; }

  historyView(u, s) {
    const h = this.history;
    const back = (_e, c) => {
      h.show(c, s, null);
      c.notify();
    };
    const tools = [div().flex_1().min_w(0).truncate().text_color(C.dim).child(h.branch ? `Branch ${h.branch}` : "Checked out branch")];
    if (h.branch) tools.push(button(u, "git-head", "Back to HEAD", back, { h: 22, pad: [0, 6] }).flex_none());
    return { tools, parts: h.render(u, s, { open: shared(OPEN), shows: Boolean(this.opened()), onFile: (commit, f) => this.open(f, commit) }), count: h.status() };
  }

  // The files that differ from HEAD.
  changesView(u, s) {
    const files = s?.files ?? [], marks = shared(VIEWED) ?? {}, opened = this.opened(), t = totals(files);
    const viewed = (f) => isViewed(marks, fileKey(s.on, s.root, f.path), f), seen = files.filter(viewed).length;
    // A file's row: the viewed box, the letter, the name, the counts, then the stage or unstage button (tail).
    const row = (f, id, tail) => {
      const done = viewed(f), sel = Boolean(opened) && !opened.commit && opened.root === s.root && (opened.on ?? null) === s.on && opened.path === f.path;
      const box = own(div().id(`git-v-${id}`).flex_none().w(u(11)).h(u(11)).border(u(1)).border_color(sel ? C.white : C.dark).bg(sel ? C.navy : C.white)
        .flex().items_center().justify_center().text_color(sel ? C.white : C.text)
        .tooltip(done ? "Viewed: click to clear" : "Mark as viewed")
        .when(done, (e) => e.child(checkMark(u, sel ? C.white : C.text)))
        .on_click((_e, c) => {
          this.toggle(f);
          c.notify();
        }));
      const onClick = (_e, c) => {
        this.open(f);
        c.notify();
      };
      return fileRow(u, `git-f-${id}`, f, { sel, done, box, tail, onClick });
    };
    const next = (_e, c) => {
      const f = files.find((x) => !viewed(x));
      if (f) this.open(f);
      c.notify();
    };
    const tools = [button(u, "git-next", "Next unviewed", next, { h: 22, pad: [0, 6], disabled: !s || seen >= files.length }).flex_none(), div().flex_1()];
    if (files.length) tools.push(div().flex_none().text_color(C.okText).child(`+${t.add}`), div().flex_none().text_color(C.warnText).child(`-${t.del}`));
    const note = !this.root ? "" : this.error || "Reading...";
    return {
      tools,
      parts: this.changes.render(u, s, { row, most: MOST_ROWS, note, refresh: (c) => this.read(c) }),
      count: s ? `${s.total} changed, ${seen} viewed` : this.loading || this.finding ? "Reading..." : "",
    };
  }
}
