// The diff window (role "diff", the layout's git-diff block, beside the terminal): what one file changed against
// HEAD, one line under the other, with the changed words marked and the unchanged lines git left out counted.
// What it shows is asked for through shared `desk-git.open` = { root, on, path, n, commit? } (panel.js writes it).
// With `commit` = { sha, parent, subject } it shows what that commit changed in the file against its first parent
// (the Git tab's History), and Prev / Next go through that commit's files.
//   Prev / Next   the file before and after it in the Git tab's list        (keys K and J)
//   Viewed        marks the file and goes to the next one not viewed yet    (key V)
//   Full / Split  hides or shows the terminal beside it: shared `desk-git.full`, which the layout's
//                 syncDocument (desk98, document.js) reads                (key F)
// The keys work while the window has the keyboard: click in it first. Reads only: nothing is staged or changed.
// It reads again when the folder watch reports a change (local repositories), and every 10 s while on screen.

import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { exec, run, shared, setShared, checking, window as appWindow } from "herdr";
import { C, unit, root, bevel, button, field, statusBar, titleBar, control, win98Icon } from "../w98.js";
import { OPEN, FULL, VIEWED, DIFF_BLOCK, scan, latest, fileDiff, commitFiles, commitDiff, shown, commands, Follow } from "./repo.js";
import * as diff from "./diff.js";
import { fileKey, isViewed, setViewed, neighbor, nextUnviewed, stageOf } from "./git.js";
import { writer } from "./write.js";

const git = writer(exec);

// Added and removed lines, and the changed words inside them.
const ADD = "#dcffdc", DEL = "#ffdcdc", ADD_MARK = "#9ee89e", DEL_MARK = "#ff9f9f", GREEN = "#005000";
const base = (p) => String(p).split("/").pop();
// What tells one request from another: the repository, the commit (none: what is not committed) and the file.
const keyOf = (r) => (r?.path ? JSON.stringify([r.on ?? null, r.root, r.commit?.sha ?? null, r.path]) : null);
// The fixed-width font: [family, size, line height, character width], in the skin's pixels.
const type = () => ["Herdr98 VGA", 16, 16, 8];

export default class Viewer {
  init(_p, cx) {
    this.req = null; this.reqKey = null; this.state = null; this.file = null; this.doc = null; this.rows = [];
    this.error = ""; this.notice = ""; this.loading = false; this.seq = 0; this.sum = null; this.wide = 0; this.digits = 3;
    this.watch = new Follow();
    this.handle = cx.focus_handle();
    if (checking()) return;
    cx.timer.every(500, (c) => this.tick(c));
    commands(cx, () => this.handle.focus(), (name, c) => this.act(name, c));
  }

  // The block is closing: stop watching the repository. (close() is the window's own Close button.)
  cleanup() { this.watch.stop(); }

  tick(cx) {
    if (!shown("diff")) return;
    if (appWindow()?.active === false && (this.idle = ((this.idle ?? 0) + 1) % 10) !== 1) return;
    this.retarget(cx);
    // A commit never changes: it is read once.
    if (this.req && !this.req.commit && !this.loading && this.watch.due()) this.load(cx);
  }

  // A button, a key, or a command sent as desk-git.<name> (keys.json, herdr-app do).
  act(name, cx) {
    if (name === "next") this.step(1);
    else if (name === "prev") this.step(-1);
    else if (name === "viewed") this.mark();
    else if (name === "full") setShared(FULL, shared(FULL) !== true);
    else if (name === "refresh") { this.notice = ""; this.load(cx); }
    else if (name === "close") this.close();
    else if (name === "stage") this.stage(cx);
  }

  // Stages the shown file as it is now, or takes it out of the index when all of it is staged. Only the index
  // changes, never the file. Not for a commit's file, and not for a file in conflict.
  stage(cx) {
    const s = this.state, f = this.file;
    if (!s || s.commit || !f || f.conflict || this.staging) return;
    const all = stageOf(f) === "all";
    this.staging = true;
    cx.spawn(async (c) => {
      try {
        await (all ? git.unstage(s.root, s.on, [f.path], s.hasHead) : git.stage(s.root, s.on, [f.path]));
        await scan(s.root, s.on);
        this.notice = all ? "Unstaged: left out of the next commit" : "Staged for the next commit";
      } catch (e) { this.notice = String(e?.message ?? e).split("\n").pop(); }
      this.staging = false;
      this.load(c);
      c.notify();
    });
  }

  retarget(cx) {
    const r = shared(OPEN) ?? null, key = keyOf(r);
    if (key === this.reqKey) return;
    this.req = key ? r : null; this.reqKey = key;
    this.file = null; this.doc = null; this.rows = []; this.error = ""; this.notice = ""; this.sum = null; this.seq++;
    if (!key) this.watch.stop();
    else this.load(cx);
    cx.notify();
  }

  load(cx) {
    const req = this.req, key = this.reqKey;
    if (!req || this.loading) return;
    this.loading = true;
    const started = Date.now();
    const on = req.on ?? null;
    if (req.commit) this.watch.stop(); else this.watch.follow(cx, req.root, on);
    cx.spawn(async (c) => {
      let state = null, file = null, doc = null, error = "";
      try {
        if (req.commit) {
          state = { root: req.root, on, commit: req.commit, files: await commitFiles(req.root, on, req.commit) };
          file = state.files.find((f) => f.path === req.path) ?? null;
          if (file) doc = await commitDiff(req.root, on, req.commit, file);
        } else {
          state = latest(req.root, on, 1500) ?? (await scan(req.root, on));
          file = state.files.find((f) => f.path === req.path) ?? null;
          if (file) doc = await fileDiff(state, file);
        }
      } catch (e) { error = String(e?.message ?? e); }
      this.loading = false;
      this.watch.done(started, Date.now() - started);
      // Another file was asked for while this one was read.
      if (this.reqKey !== key) { if (this.req) this.load(c); return; }
      if (state) { this.state = state; this.file = file; }
      this.error = error;
      if (state && !error) this.show(doc, file);
      c.notify();
    });
  }

  // Makes the rows of a file's diff; a file that is no longer changed has none.
  show(doc, file) {
    this.doc = doc;
    if (!doc || !file) { this.rows = []; this.sum = null; return; }
    const rows = doc.raw ? doc.raw.map((text) => ({ kind: "raw", text })) : diff.unified(doc);
    let most = 0;
    for (const r of rows) most = Math.max(most, r.old ?? 0, r.next ?? 0);
    this.rows = rows;
    this.wide = diff.widest(rows);
    this.digits = Math.max(3, String(most).length);
    this.sum = diff.changes(doc);
    // A mark made before the file was edited again no longer holds; one made in the Git tab gets its number.
    const marks = shared(VIEWED) ?? {}, k = this.vkey(file), m = marks[k];
    if (m && !isViewed(marks, k, file, this.sum)) setShared(VIEWED, setViewed(marks, k, file, false));
    else if (m && (m[2] === null || m[2] === undefined)) setShared(VIEWED, setViewed(marks, k, file, true, this.sum));
  }

  // A file's mark: in a commit it is that commit's file, which never changes.
  vkey(f) { const s = this.state; return fileKey(s.on, s.root, s.commit ? `${s.commit.sha}:${f.path}` : f.path); }
  viewed(f) {
    const s = this.state;
    return Boolean(s && f) && isViewed(shared(VIEWED) ?? {}, this.vkey(f), f, f === this.file ? this.sum : null);
  }
  go(f) { const s = this.state; if (f && s) setShared(OPEN, { root: s.root, on: s.on, path: f.path, n: Date.now(), ...(s.commit ? { commit: s.commit } : {}) }); }
  step(n) { if (this.state && this.req) this.go(neighbor(this.state.files, this.req.path, n)); }
  mark() {
    const s = this.state, f = this.file;
    if (!s || !f) return;
    const k = this.vkey(f), marks = shared(VIEWED) ?? {}, on = !this.viewed(f);
    setShared(VIEWED, setViewed(marks, k, f, on, this.sum));
    // On to the next file not viewed yet, when there is one.
    if (on) this.go(nextUnviewed(s.files, f.path, (x) => this.viewed(x)));
  }
  close() {
    setShared(OPEN, null);
    if (shared(FULL)) setShared(FULL, false);
    run("layout.hide", { id: DIFF_BLOCK });
  }

  // One row of the diff. Line numbers before and after, the sign, then the text in pieces where words changed.
  row(r, u, t) {
    const [, , lh, cw] = t, h = u(lh), gutter = u(this.digits * cw + 6);
    if (r.kind === "hunk" || r.kind === "gap") {
      const text = r.kind === "gap" ? `... ${r.count} unchanged ${r.count === 1 ? "line" : "lines"} ...` : `@@ -${r.old} +${r.next} @@ ${r.note ?? ""}`;
      return div().w_full().h(h).flex_none().px(u(6)).truncate().bg(C.light).text_color(C.dim).child(text);
    }
    if (r.kind === "raw") return div().w_full().h(h).flex_none().px(u(6)).whitespace_nowrap().child(r.text || " ");
    if (r.pieces === undefined) r.pieces = r.kind === " " ? null : diff.pieces(r.text, diff.words(r.text, r.pair));
    const num = (n) => div().flex_none().w(gutter).h_full().pr(u(3)).text_right().text_color(C.dim).child(n === undefined ? "" : String(n));
    const mark = r.kind === "+" ? ADD_MARK : DEL_MARK;
    const text = !r.pieces || r.pieces.length < 2
      ? div().flex_none().whitespace_nowrap().child(r.text || " ")
      : h_flex().flex_none().children(r.pieces.map((p) => div().flex_none().whitespace_nowrap().when(p.mark, (e) => e.bg(mark)).child(p.text)));
    return h_flex().w_full().h(h).flex_none().when(r.kind === "+", (e) => e.bg(ADD)).when(r.kind === "-", (e) => e.bg(DEL))
      .child(num(r.old)).child(num(r.next).border_r(u(1)).border_color(C.light))
      .child(div().flex_none().w(u(cw * 2)).h_full().flex().justify_center().text_color(r.kind === "+" ? GREEN : r.kind === "-" ? C.warnText : C.dim).child(r.kind === " " ? " " : r.kind))
      .child(text);
  }

  render(cx) {
    const u = unit();
    if (checking()) return root(u, div().size_full().bg(C.face));
    if (keyOf(shared(OPEN) ?? null) !== this.reqKey) cx.timer.after(1, (c) => this.retarget(c));
    const s = this.state, f = this.file, req = this.req, t = type(), full = shared(FULL) === true;
    const files = s?.files ?? [], seen = files.filter((x) => this.viewed(x)).length, done = this.viewed(f);
    const btn = (id, label, fn, o = {}) => button(u, `gd-${id}`, label, (_e, c) => { fn(c); c.notify(); }, { h: 22, pad: [0, 6], ...o }).flex_none();
    const bar = h_flex().flex_none().gap(u(2)).px(u(2)).py(u(2)).items_center()
      .child(btn("prev", "< Prev", (c) => this.act("prev", c), { disabled: files.length < 2, tooltip: "Previous file (K)" }))
      .child(btn("next", "Next >", (c) => this.act("next", c), { disabled: files.length < 2, tooltip: "Next file (J)" }))
      .child(btn("viewed", "Viewed", (c) => this.act("viewed", c), { toggled: done, disabled: !f, tooltip: "Mark as viewed and go to the next file (V)" }))
      .child(btn("stage", f && !s?.commit && stageOf(f) === "all" ? "Unstage" : "Stage", (c) => this.act("stage", c),
        { disabled: !f || Boolean(s?.commit) || Boolean(f?.conflict) || Boolean(this.staging), tooltip: s?.commit ? "A commit's file cannot be staged" : f?.conflict ? "In conflict: resolve it in a terminal" : "Put this file in the next commit, or take it out (S)" }))
      .child(btn("full", full ? "Split" : "Full", (c) => this.act("full", c), { tooltip: full ? "Show the terminal beside the diff (F)" : "Hide the terminal for a wider diff (F)" }))
      .child(btn("refresh", "Refresh", (c) => this.act("refresh", c), { tooltip: "Read the file again (R)" }))
      .child(btn("copy", "Copy Path", (c) => { if (req) { c.write_to_clipboard(`${req.root}/${req.path}`); this.notice = "Copied the path"; } }, { disabled: !req }));

    let body;
    const message = (text, color) => div().size_full().p(u(8)).bg(C.white).text_color(color ?? C.dim).child(text);
    if (!req) body = message("Click a file in the Git tab to see what changed in it.");
    else if (this.error) body = message(this.error, C.warnText);
    else if (!s || (this.loading && !this.doc && !f)) body = message("Reading...");
    else if (!f) body = message(req.commit ? `${req.path} was not changed by commit ${req.commit.sha.slice(0, 7)}.` : `${req.path} has no changes now: it matches HEAD.`);
    else if (!this.rows.length) body = message(this.doc?.note ?? "Nothing to show.");
    else {
      const [fam, size, lh, cw] = t, rows = this.rows, list = `gd-rows-${this.seq}`;
      const width = u(2 * (this.digits * cw + 6) + cw * 2 + this.wide * cw + 16);
      body = div().size_full().min_h(0).relative().bg(C.white).font_family(fam).text_size(u(size)).line_height(`${u(lh)}px`).text_color(C.text)
        .child(div().id(`gd-x-${this.seq}`).size_full().overflow_x_scrollbar()
          .child(div().w_full().min_w(width).h_full().child(v_virtual_list(list, rows.length, u(lh), (i) => String(i),
            (range) => rows.slice(range.start, range.end).map((r) => this.row(r, u, t))).size_full())))
        .child(Scrollbar.vertical(list).viewport_from_layout().absolute().inset_0());
    }
    const note = this.doc?.note && this.rows.length ? div().flex_none().px(u(4)).py(u(2)).text_color(C.warnText).child(this.doc.note) : null;
    const cut = this.doc?.cut ? div().flex_none().px(u(4)).py(u(2)).text_color(C.dim).child(`Only the first ${diff.MOST} lines are shown.`) : null;
    // A file git does not track has no line counts in the list: they come from what was read.
    const n = f?.fresh && this.doc ? diff.counts(this.doc) : f;
    const counts = n ? `+${n.add ?? 0} -${n.del ?? 0}` : "";
    const status = statusBar(u, [this.notice || (req ? (req.commit ? `${req.commit.sha.slice(0, 7)}  ${req.commit.subject ?? ""}  -  ${req.path}` : req.path) : ""), [files.length ? `${seen} / ${files.length} viewed` : "", 100], [counts, 80]]);
    const title = req ? `${base(req.path)}${req.commit ? ` @ ${req.commit.sha.slice(0, 7)}` : ""} - Git Diff` : "Git Diff";
    const inner = v_flex().size_full().min_h(0)
      .child(titleBar(u, { id: "gd-title", title, icon: win98Icon(u, "documents", 16), right: control(u, "gd-close", "close", () => this.close(), "Close") }))
      .child(bar)
      .when(Boolean(note), (e) => e.child(note))
      .child(v_flex().flex_1().min_h(0).px(u(2)).child(field(u, body, { pad: [0, 0] }).flex_1().min_h(0)))
      .when(Boolean(cut), (e) => e.child(cut))
      .child(div().flex_none().pt(u(2)).child(status));
    const keys = { j: "next", k: "prev", v: "viewed", f: "full", r: "refresh", s: "stage" };
    return root(u, div().size_full().bg(C.face)
      .track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, c) => {
        const m = e.modifiers ?? {};
        if (m.control || m.platform || m.alt || !keys[e.key]) return;
        this.act(keys[e.key], c);
        c.stop_propagation();
        c.notify();
      })
      .child(bevel(u, "window", inner, { pad: 2, bg: C.face }).size_full()));
  }
}
