// The Git tab's Changes view: the files that differ from HEAD in two groups, "Staged" (what a commit would take)
// and "Not staged", with a button on each file and each group to move it across, and under the list the commit
// message and the Commit button. Commit opens the confirm dialog (commit.js): nothing is committed from here.
// Staging and unstaging change only the index, never a file, so they are done at once, without a question.

import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState } from "gpui-base";
import { exec, shared, openOverlay } from "herdr";
import { C, unit, font, button, field } from "../w98.js";
import { MOD, PART, DONE } from "./repo.js";
import { groups, commitText } from "./git.js";
import { writer } from "./write.js";

const git = writer(exec);
const GREEN = "#006000";
const keyOf = (s) => (s ? JSON.stringify([s.on ?? null, s.root]) : null);

// A 7 px plus or minus, drawn: the same in both skins and on a selected row.
const sign = (u, minus) => div().relative().flex_none().w(u(7)).h(u(7))
  .child(div().absolute().left(0).top(u(3)).w(u(7)).h(u(1)).bg(C.text))
  .when(!minus, (e) => e.child(div().absolute().left(u(3)).top(0).w(u(1)).h(u(7)).bg(C.text)));

export class ChangesView {
  constructor() {
    // Made here (init), not while drawing. One box; each repository's unfinished message is kept while the tab lives.
    this.input = TextareaState.new({ placeholder: "Commit message", value: "", rows: 3 });
    this.input.on("change", (_e, cx) => cx.notify());
    this.key = null; this.drafts = new Map(); this.busy = false; this.notice = ""; this.failed = false;
    this.seen = shared(DONE)?.n ?? 0;
  }

  /** On the timer: the message box follows the repository shown, and a commit made in the dialog is taken note of. */
  sync(cx, s, refresh) {
    const key = keyOf(s);
    if (key !== this.key) {
      if (this.key) this.drafts.set(this.key, this.input.value());
      this.key = key; this.notice = "";
      this.input.set_value(key ? this.drafts.get(key) ?? "" : "");
      cx.notify();
    }
    const d = shared(DONE);
    if (d && d.n !== this.seen && (d.kind ?? "commit") !== "commit") this.seen = d.n; // a pull or a push: the bar's (syncbar.js)
    else if (d && d.n !== this.seen) {
      this.seen = d.n;
      const dk = JSON.stringify([d.on ?? null, d.root]);
      this.drafts.delete(dk);
      if (dk === this.key) { this.input.set_value(""); this.notice = `Committed ${String(d.sha).slice(0, 7)} to ${d.branch}`; this.failed = false; }
      refresh(cx);
    }
  }

  // Runs one change to the index, then reads the repository again. What git refuses is shown under the list.
  run(cx, work, refresh) {
    if (this.busy) return;
    this.busy = true; this.notice = "";
    cx.spawn(async (c) => {
      try { await work(); this.failed = false; } catch (e) { this.notice = String(e?.message ?? e).split("\n").slice(-2).join(" "); this.failed = true; }
      this.busy = false;
      refresh(c);
      c.notify();
    });
    cx.notify();
  }

  stage(cx, s, f, refresh) { if (!f.conflict) this.run(cx, () => git.stage(s.root, s.on, [f.path]), refresh); }
  unstage(cx, s, f, refresh) { if (!f.conflict) this.run(cx, () => git.unstage(s.root, s.on, [f.path], s.hasHead), refresh); }

  /** Opens the confirm dialog for what is staged, with the message as typed. Nothing is committed until its button. */
  ask(s) {
    const text = commitText(this.input.value()).text;
    if (!s || !text || this.busy) return;
    openOverlay({ mod: MOD, kind: "dialog", modal: true, frame: "none", width: unit()(380),
      props: { part: PART, role: "commit", root: s.root, on: s.on ?? null, branch: s.branch.name, detached: Boolean(s.branch.detached), message: text } });
  }

  /**
   * The view's parts. `o.row(f, id, tail)` draws a file's row (the Git tab's own, with its viewed box) ending in
   * `tail`; `o.refresh(cx)` reads the repository again; `o.most` rows at the most; `o.note` says why there is no list.
   */
  render(u, s, o) {
    const list = v_flex().id(`git-files-${s?.root ?? ""}`).flex_1().min_h(0).overflow_y_scrollbar();
    if (!s) {
      if (o.note) list.child(div().p(u(6)).text_color(C.gray).child(o.note));
      return [field(u, list, { pad: [1, 1] }).flex_1().min_h(0)];
    }
    const files = s.files, g = groups(files), conflicts = files.filter((f) => f.conflict).length, off = this.busy;
    const small = (id, label, tip, fn, disabled) => button(u, id, label, (_e, c) => fn(c), { h: 16, pad: [0, 4], tooltip: tip, disabled: disabled || off }).flex_none();
    const move = (id, minus, tip, fn, disabled) => button(u, id, sign(u, minus), (_e, c) => fn(c), { w: 15, h: 14, pad: [0, 0], radius: 3, tooltip: tip, disabled: disabled || off }).flex_none();
    const head = (label, n, action) => h_flex().flex_none().h(u(20)).px(u(3)).gap(u(4)).items_center().border_b(u(1)).border_color(C.light)
      .child(div().flex_1().min_w(0).truncate().font_weight(700).child(`${label} (${n})`)).child(action);

    if (!files.length) list.child(div().p(u(6)).text_color(C.gray).child("No changes: the working tree matches HEAD."));
    else {
      let left = o.most;
      list.child(head("Staged", g.staged.length, small("git-unstage-all", "Unstage all", "Take every file out of the next commit (the files are not touched)",
        (c) => this.run(c, () => git.unstageAll(s.root, s.on, s.hasHead), o.refresh), !g.staged.length || conflicts > 0)));
      if (!g.staged.length) list.child(div().flex_none().px(u(3)).py(u(3)).text_color(C.gray).child("Nothing staged. Press + on a file to put it in the next commit."));
      g.staged.slice(0, left).forEach((f, i) => list.child(o.row(f, `s${i}`,
        move(`git-un-${i}`, true, f.y !== " " ? "Unstage (it was changed again after it was staged)" : "Unstage: leave it out of the next commit", (c) => this.unstage(c, s, f, o.refresh)))));
      left -= Math.min(left, g.staged.length);
      list.child(head("Not staged", g.rest.length, small("git-stage-all", "Stage all", conflicts ? "Resolve the conflicts first" : "Put every change, new files included, in the next commit",
        (c) => this.run(c, () => git.stageAll(s.root, s.on), o.refresh), !g.rest.length || conflicts > 0)));
      g.rest.slice(0, left).forEach((f, i) => list.child(o.row(f, `r${i}`,
        move(`git-st-${i}`, false, f.conflict ? "In conflict: resolve it in a terminal, then stage it there" : f.x !== " " && !f.fresh ? "Stage the newer changes too" : "Stage: put it in the next commit",
          (c) => this.stage(c, s, f, o.refresh), f.conflict))));
      left -= Math.min(left, g.rest.length);
      const drawn = o.most - left, all = g.staged.length + g.rest.length + (s.total - files.length);
      if (all > drawn) list.child(div().flex_none().p(u(4)).text_color(C.gray).child(`... and ${all - drawn} more`));
    }

    // ---- the message and the way to the confirm dialog
    const m = commitText(this.input.value());
    const why = off ? "Working..." : conflicts ? `${conflicts} in conflict: resolve first` : !g.staged.length ? "Nothing staged" : !m.text ? "Write a message to commit" : "";
    const say = this.notice || why || `${g.staged.length} staged for the commit`;
    return [
      field(u, list, { pad: [1, 1] }).flex_1().min_h(0),
      field(u, Textarea.new(this.input).size_full().font_family(font()).text_size(u(11)).line_height(`${u(14)}px`).text_color(C.text).bg(C.white), { pad: 3 }).flex_none().h(u(56)),
      h_flex().flex_none().gap(u(4)).items_center()
        .child(div().id("git-commit-say").flex_1().min_w(0).truncate().text_color(this.notice ? (this.failed ? C.warn : GREEN) : C.gray).tooltip(say).child(say))
        .child(button(u, "git-commit", "Commit...", () => this.ask(s), { h: 22, pad: [0, 8], bold: true, disabled: Boolean(why),
          tooltip: why || `Commit ${g.staged.length} staged ${g.staged.length === 1 ? "file" : "files"} to ${s.branch.name || "HEAD"}: you are asked to confirm` }).flex_none()),
    ];
  }
}
