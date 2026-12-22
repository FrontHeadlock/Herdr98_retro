// The Git tab's PRs view: the repository's open pull requests (the checked out branch's first selected), and for
// the selected one its checks, review, unresolved threads and whether it can merge. A failed check or the open
// threads can be handed to an agent: the message is shown first, can be edited, and is sent only on Send.
// It reads through the GitHub CLI (`gh`, with its login) and never comments, merges or closes anything.
// It reads while the view is on screen: when HEAD moves, every 60 s, and every 20 s while checks are running.

import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState } from "gpui-base";
import { C, font, button, field, missing } from "../w98.js";
import { pulls, pull, recipients, deliver, browse } from "./repo.js";
import { plural } from "./git.js";
import { tallyText, reviewText, mergeText, fixCheckMessage, threadsMessage, ghProblem, ghMissing, GH_MISSING } from "./pr.js";

const AMBER = "#b07000";
// Having no GitHub remote is an ordinary state, not a failure: it is said in grey.
const tone = (error) => (/no GitHub remote/.test(error) ? C.dim : C.warnText);
const empty = (u, text, color) => div().p(u(6)).text_color(color ?? C.dim).child(text);
// A check's or a pull request's state as a small square: red failed, amber running, green passed, hollow none.
const dot = (u, state) => {
  const color = { fail: C.warn, pending: AMBER, pass: C.okText }[state];
  return div().flex_none().w(u(7)).h(u(7)).border(u(1)).border_color(color ?? C.gray).when(Boolean(color), (e) => e.bg(color));
};
const threadsTitle = (pr) => `${plural(pr.threads.length, "unresolved thread")} of #${pr.number}`;
const at = (s) => ({ root: s.root, branch: s.branch.name });
const STATE = { fail: "failed", pending: "running", pass: "passed", skip: "skipped" };

export class PullsView {
  constructor() {
    this.key = null; this.head = null; this.at = 0; this.list = null; this.sel = null; this.pr = null;
    this.loading = false; this.error = ""; this.missing = false; this.compose = null; this.notice = ""; this.sending = false;
    // A pull request asked for by number (herdr-tools.pr:<number>) before its repository's list was read.
    this.want = null;
    // Made here (init), not while drawing: the message an agent is about to get, which the person can edit.
    this.input = TextareaState.new({ value: "", rows: 6 });
    this.input.on("change", (_e, cx) => cx.notify());
  }

  /** Reads when the repository or HEAD changed, or the last read is old. Call it on a timer and after a click. */
  sync(cx, s, force = false) {
    if (!s) return;
    const key = JSON.stringify([s.on, s.root]);
    // Also while gh still answers for the repository before: its pull requests are not this one's.
    if (key !== this.key) Object.assign(this, { key, list: null, sel: null, pr: null, error: "", missing: false, compose: null, notice: "", at: 0 });
    const every = this.pr?.tally?.pending ? 20000 : 60000;
    if (this.loading || (!force && this.head === s.head && Date.now() - this.at < every)) return;
    this.head = s.head; this.loading = true;
    const want = this.want, before = want ?? this.sel;
    cx.spawn(async (c) => {
      let list = null, pr = null, sel = null, error = "", gone = false;
      try {
        list = await pulls(s.root, s.on);
        // One asked for by number is shown even when it is not among the newest open ones.
        sel = before !== null && (before === want || list.some((p) => p.number === before)) ? before : list.find((p) => p.head === s.branch.name)?.number ?? list[0]?.number ?? null;
        if (sel !== null) pr = await pull(s.root, s.on, sel);
      } catch (e) { error = ghProblem(e); gone = ghMissing(e); }
      this.loading = false;
      if (this.key !== key) { c.notify(); return; }
      this.at = Date.now();
      this.error = error; this.missing = gone;
      if (this.want === want) this.want = null;
      else this.at = 0; // one was asked for while this read ran: read again at once
      // The one asked for by number replaces whatever was selected before.
      if (want !== null) this.sel = want;
      if (list) {
        this.list = list;
        // Another pull request was chosen while this read ran: its own read fills it in, or the next one does.
        if (this.sel === before) { this.sel = sel; if (pr) this.pr = pr; else if (sel === null) this.pr = null; }
        else if (!this.pr || this.pr.number !== this.sel) this.at = 0;
      }
      c.notify();
    });
    cx.notify();
  }

  pick(cx, s, number) {
    if (this.sel === number) return;
    this.sel = number; this.pr = null; this.compose = null; this.notice = "";
    const key = this.key;
    cx.spawn(async (c) => {
      let pr = null, error = "";
      try { pr = await pull(s.root, s.on, number); } catch (e) { error = ghProblem(e); }
      if (this.sel !== number || this.key !== key) return;
      this.pr = pr; this.error = error;
      c.notify();
    });
    cx.notify();
  }

  /** Shows this pull request (herdr-tools.pr:<number>), now or once the list is read. */
  choose(cx, s, number) {
    if (s && this.list && this.key === JSON.stringify([s.on, s.root])) { this.pick(cx, s, number); return; }
    this.want = number; this.at = 0;
    cx.notify();
  }

  /** Opens the message about the shown pull request's first failed check ("check") or its open threads ("threads"). */
  askAbout(cx, s, what) {
    const pr = this.pr;
    if (!pr) return;
    if (what === "threads") { if (pr.threads?.length) this.ask(cx, s, threadsTitle(pr), threadsMessage(pr, pr.threads, at(s))); return; }
    const c = pr.checks.find((x) => x.state === "fail");
    if (c) this.ask(cx, s, `check "${c.name}" of #${pr.number}`, fixCheckMessage(pr, c, at(s)));
  }

  // Opens the box that hands something to an agent: who can take it, and the message, ready to edit.
  ask(cx, s, title, text) {
    const compose = (this.compose = { title, to: null, pick: null });
    this.notice = "";
    this.input.set_value(text);
    cx.spawn(async (c) => {
      let to = [];
      try { to = await recipients(s.root, s.on); } catch { /* nobody to offer: the view says so */ }
      if (this.compose !== compose) return;
      compose.to = to;
      // Only an agent already working in this repository is chosen ahead: any other one is the person's pick.
      compose.pick = to.find((x) => x.here)?.id ?? null;
      c.notify();
    });
    cx.notify();
  }

  send(cx, s) {
    const k = this.compose, to = k?.to?.find((x) => x.id === k.pick), text = this.input.value().trim();
    if (!to || !text || this.sending) return;
    this.sending = true;
    cx.spawn(async (c) => {
      let notice = "", failed = false;
      try { notice = await deliver(to, text, s.root); } catch (e) { notice = `Not sent: ${String(e?.message ?? e)}`; failed = true; }
      this.sending = false;
      this.notice = notice; this.failed = failed;
      if (!failed) this.compose = null;
      c.notify();
    });
    cx.notify();
  }

  status() {
    if (this.list === null) return this.loading ? "Asking GitHub..." : "";
    const bad = this.list.filter((p) => p.checks.state === "fail").length;
    return `${this.list.length} open${bad ? `, ${bad} failing` : ""}${this.loading ? " ..." : ""}`;
  }

  // ---- drawing: the parts of the page, top to bottom

  render(u, s) {
    // gh is not installed: an ordinary state, said as that and not as a red error.
    if (this.missing) return [missing(u, GH_MISSING).flex_none()];
    const only = (text, color) => [field(u, empty(u, text, color), { pad: [1, 1] }).flex_1().min_h(0)];
    if (this.list === null) return only(this.error || "Asking GitHub...", this.error ? tone(this.error) : C.dim);
    if (!this.list.length) return only(this.error || "No open pull requests in this repository.");

    const list = v_flex().id(`git-prs-${s.root}`).flex_1().min_h(0).overflow_y_scrollbar().children(this.list.map((p, i) => this.pullRow(u, s, p, i)));
    const parts = [field(u, list, { pad: [1, 1] }).flex_none().h(u(Math.min(5, this.list.length) * 18 + 4))];
    if (this.error) parts.push(div().flex_none().text_color(tone(this.error)).child(this.error));
    const { pr } = this;
    if (!pr) return [...parts, ...only(this.sel === null ? "" : "Asking GitHub...")];
    parts.push(this.details(u, pr), this.actions(u, s, pr));
    if (this.notice) parts.push(div().flex_none().text_color(this.failed ? C.warnText : C.okText).child(this.notice));
    return [...parts, ...(this.compose ? this.composer(u, s) : [this.checks(u, s, pr)])];
  }

  pullRow(u, s, p, i) {
    const sel = this.sel === p.number, here = p.head === s.branch.name, ink = (x) => (sel ? C.white : x);
    const review = { APPROVED: ["A", C.okText], CHANGES_REQUESTED: ["C", C.warnText], REVIEW_REQUIRED: ["R", C.dim] }[p.review];
    const row = h_flex().id(`git-pr-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center().cursor_pointer()
      .tooltip(`#${p.number}  ${p.head}  by ${p.author}\nChecks: ${tallyText(p.checks)}\nReview: ${reviewText(p.review)}${here ? "\nThis is the checked out branch" : ""}`)
      .child(dot(u, p.checks.state))
      .child(div().flex_none().text_color(ink(C.dim)).child(`#${p.number}`))
      .child(div().flex_1().min_w(0).truncate().when(here, (e) => e.font_weight(700)).text_color(ink(C.text)).child(p.title))
      .when(p.draft, (e) => e.child(div().flex_none().text_color(ink(C.dim)).child("draft")))
      .when(Boolean(review), (e) => e.child(div().flex_none().w(u(8)).text_color(ink(review[1])).child(review[0])))
      .on_click((_e, cx) => this.pick(cx, s, p.number));
    return sel ? row.bg(C.navy) : row.hover((x) => x.bg(C.hover));
  }

  // The selected pull request: its title, branches and size, then one line a fact.
  details(u, pr) {
    const merge = mergeText(pr), open = pr.threads?.length;
    const fact = (label, value, color) => h_flex().flex_none().gap(u(4))
      .child(div().flex_none().w(u(46)).text_color(C.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(color || C.text).child(value));
    const approvals = pr.reviews.filter((r) => r.state === "APPROVED").map((r) => r.author);
    const review = reviewText(pr.reviewDecision) + (approvals.length ? ` (${approvals.join(", ")})` : "") + (pr.waiting.length ? `, waiting for ${pr.waiting.join(", ")}` : "");
    return v_flex().flex_none().gap(u(2))
      .child(div().id(`git-pr-title-${pr.number}`).flex_none().max_h(u(26)).overflow_hidden().font_weight(700).cursor_pointer().tooltip("Open on GitHub")
        .child(`#${pr.number} ${pr.title}`).on_click(() => browse(pr.url)))
      .child(h_flex().flex_none().gap(u(5))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(`${pr.headRefName} -> ${pr.baseRefName}${pr.isDraft ? "  (draft)" : ""}`))
        .child(div().flex_none().text_color(C.okText).child(`+${pr.additions}`))
        .child(div().flex_none().text_color(C.warnText).child(`-${pr.deletions}`))
        .child(div().flex_none().text_color(C.dim).child(plural(pr.changedFiles, "file"))))
      .child(fact("Checks", tallyText(pr.tally), pr.tally.fail ? C.warnText : pr.tally.pending && C.midText))
      .child(fact("Review", review, pr.reviewDecision === "CHANGES_REQUESTED" && C.warnText))
      .child(fact("Threads", !pr.threads ? "Could not be read" : open ? `${open} unresolved` : "None unresolved", open && C.warnText))
      .child(fact("Merge", merge.text, merge.bad && C.warnText));
  }

  actions(u, s, pr) {
    const threads = pr.threads ?? [];
    return h_flex().flex_none().gap(u(4))
      .child(button(u, "git-pr-open", "Open on GitHub", () => browse(pr.url), { h: 22, pad: [0, 6] }).flex_none())
      .child(button(u, "git-pr-threads", "Threads to agent...", (_e, cx) => this.ask(cx, s, threadsTitle(pr), threadsMessage(pr, threads, at(s))),
        { h: 22, pad: [0, 6], disabled: !threads.length, tooltip: "Write a message with the unresolved review threads for an agent" }).flex_none());
  }

  // The checks, failed first.
  checks(u, s, pr) {
    const row = (c, i) => {
      const failed = c.state === "fail";
      const fix = (_e, cx) => this.ask(cx, s, `check "${c.name}" of #${pr.number}`, fixCheckMessage(pr, c, at(s)));
      return h_flex().id(`git-pr-check-${i}`).flex_none().h(u(failed ? 22 : 18)).px(u(3)).gap(u(4)).items_center().cursor_pointer().hover((x) => x.bg(C.hover))
        .tooltip(`${c.workflow ? `${c.workflow} / ` : ""}${c.name}: ${STATE[c.state]}\nClick to open its page`)
        .child(dot(u, c.state))
        .child(div().flex_shrink_0().max_w("60%").truncate().text_color(c.state === "skip" ? C.dim : C.text).child(c.name))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(c.workflow))
        .when(failed, (e) => e.child(button(u, `git-pr-fix-${i}`, "Fix...", fix, { h: 18, pad: [0, 5], tooltip: "Write a message about this failure for an agent" }).flex_none()))
        .on_click(() => browse(c.url || pr.url));
    };
    const list = v_flex().id(`git-pr-checks-${pr.number}`).flex_1().min_h(0).overflow_y_scrollbar();
    if (pr.checks.length) list.children(pr.checks.map(row));
    else list.child(empty(u, "This pull request has no checks."));
    return field(u, list, { pad: [1, 1] }).flex_1().min_h(0);
  }

  // The message for an agent: who gets it, what it says.
  composer(u, s) {
    const { title, to, pick } = this.compose;
    const ready = Boolean(to?.some((t) => t.id === pick)) && Boolean(this.input.value().trim()) && !this.sending;
    const cancel = (_e, cx) => {
      this.compose = null;
      cx.notify();
    };
    const who = v_flex().id("git-pr-to").flex_1().min_h(0).overflow_y_scrollbar();
    if (!to) who.child(empty(u, "Looking for agents..."));
    else if (!to.length) who.child(empty(u, "No agent is running and none can be started here."));
    else who.children(to.map((t, i) => this.recipientRow(u, t, i)));
    const text = Textarea.new(this.input).size_full().font_family(font()).text_size(u(11)).line_height(`${u(14)}px`).text_color(C.text).bg(C.white);
    return [
      div().flex_none().text_color(C.dim).child(`To an agent: ${title}`),
      field(u, who, { pad: [1, 1] }).flex_none().h(u(Math.min(4, Math.max(1, to?.length ?? 1)) * 18 + 4)),
      field(u, text, { pad: 3 }).flex_1().min_h(u(70)),
      h_flex().flex_none().gap(u(4))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(to?.length && !pick ? "Choose who gets it." : "Sent only on Send."))
        .child(button(u, "git-pr-cancel", "Cancel", cancel, { h: 22, pad: [0, 8] }).flex_none())
        .child(button(u, "git-pr-send", this.sending ? "Sending..." : "Send", (_e, cx) => this.send(cx, s), { h: 22, pad: [0, 10], bold: true, disabled: !ready }).flex_none()),
    ];
  }

  recipientRow(u, t, i) {
    const { compose } = this;
    const mark = div().flex_none().w(u(11)).h(u(11)).rounded(u(6)).border(u(1)).border_color(C.dark).bg(C.white).flex().items_center().justify_center()
      .when(compose.pick === t.id, (e) => e.child(div().w(u(5)).h(u(5)).rounded(u(3)).bg(C.dark)));
    return h_flex().id(`git-pr-to-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(5)).items_center().cursor_pointer().hover((x) => x.bg(C.hover))
      .child(mark)
      .child(div().flex_shrink_0().max_w("55%").truncate().when(t.here, (e) => e.font_weight(700)).child(t.name))
      .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(t.here ? `${t.where}, in this repository` : t.where))
      .on_click((_e, cx) => {
        compose.pick = t.id;
        cx.notify();
      });
  }
}
