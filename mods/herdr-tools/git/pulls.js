// The Git tab's PRs view: the repository's open pull requests (the checked out branch's first selected), and for
// the selected one its checks, review, unresolved threads and whether it can merge. A failed check or the open
// threads can be handed to an agent: the message is shown first, can be edited, and is sent only on Send.
// It reads through the GitHub CLI (`gh`, with its login) and never comments, merges or closes anything.
// It reads while the view is on screen: when HEAD moves, every 60 s, and every 20 s while checks are running.

import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState } from "gpui-base";
import { C, font, button, field, missing } from "../w98.js";
import { pulls, pull, recipients, deliver, browse } from "./repo.js";
import { tallyText, reviewText, mergeText, fixCheckMessage, threadsMessage, ghProblem, ghMissing, GH_MISSING } from "./pr.js";

const GREEN = "#005000", AMBER = "#b07000";
const hover = () => "#dcdcf0";
// Having no GitHub remote is an ordinary state, not a failure: it is said in grey.
const tone = (error) => (/no GitHub remote/.test(error) ? C.dim : C.warnText);
const empty = (u, text, color) => div().p(u(6)).text_color(color ?? C.dim).child(text);
// A check's or a pull request's state as a small square: red failed, amber running, green passed, hollow none.
const dot = (u, state) => {
  const color = { fail: C.warn, pending: AMBER, pass: GREEN }[state];
  return div().flex_none().w(u(7)).h(u(7)).border(u(1)).border_color(color ?? C.gray).when(Boolean(color), (e) => e.bg(color));
};
const threadsTitle = (pr) => `${pr.threads.length} unresolved ${pr.threads.length === 1 ? "thread" : "threads"} of #${pr.number}`;
const at = (s) => ({ root: s.root, branch: s.branch.name });
const STATE = { fail: "failed", pending: "running", pass: "passed", skip: "skipped" };

export class PullsView {
  constructor() {
    this.key = null; this.head = null; this.at = 0; this.list = null; this.sel = null; this.pr = null;
    this.loading = false; this.error = ""; this.missing = false; this.compose = null; this.notice = ""; this.sending = false;
    // A pull request asked for by number (desk-git.pr:<number>) before its repository's list was read.
    this.want = null;
    // Made here (init), not while drawing: the message an agent is about to get, which the person can edit.
    this.input = TextareaState.new({ value: "", rows: 6 });
    this.input.on("change", (_e, cx) => cx.notify());
  }

  /** Reads when the repository or HEAD changed, or the last read is old. Call it on a timer and after a click. */
  sync(cx, s, force = false) {
    if (!s || this.loading) return;
    const key = JSON.stringify([s.on, s.root]);
    if (key !== this.key) { this.list = null; this.sel = null; this.pr = null; this.error = ""; this.missing = false; this.compose = null; this.notice = ""; this.at = 0; }
    const every = this.pr?.tally?.pending ? 20000 : 60000;
    if (!force && key === this.key && this.head === s.head && Date.now() - this.at < every) return;
    this.key = key; this.head = s.head; this.loading = true;
    const want = this.want, before = want ?? this.sel;
    cx.spawn(async (c) => {
      let list = null, pr = null, sel = null, error = "", gone = false;
      try {
        list = await pulls(s.root, s.on);
        // One asked for by number is shown even when it is not among the newest open ones.
        sel = before !== null && (before === want || list.some((p) => p.number === before)) ? before : list.find((p) => p.head === s.branch.name)?.number ?? list[0]?.number ?? null;
        if (sel !== null) pr = await pull(s.root, s.on, sel);
      } catch (e) { error = ghProblem(e); gone = ghMissing(e); }
      this.loading = false; this.at = Date.now();
      if (this.key !== key) { c.notify(); return; }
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

  /** Shows this pull request (desk-git.pr:<number>), now or once the list is read. */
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
    this.compose = { title, to: null, pick: null };
    this.notice = "";
    this.input.set_value(text);
    cx.spawn(async (c) => {
      let to = [];
      try { to = await recipients(s.root, s.on); } catch { /* nobody to offer: the view says so */ }
      if (!this.compose) return;
      this.compose.to = to;
      // Only an agent already working in this repository is chosen ahead: any other one is the person's pick.
      this.compose.pick = to.find((x) => x.here)?.id ?? null;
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

  render(u, s) {
    // gh is not installed: an ordinary state, said as that and not as a red error.
    if (this.missing) return [missing(u, GH_MISSING).flex_none()];
    if (this.list === null) return [field(u, empty(u, this.error || "Asking GitHub...", this.error ? tone(this.error) : C.dim), { pad: [1, 1] }).flex_1().min_h(0)];
    if (!this.list.length) return [field(u, empty(u, this.error || "No open pull requests in this repository."), { pad: [1, 1] }).flex_1().min_h(0)];

    // ---- the open pull requests
    const row = (p, i) => {
      const sel = this.sel === p.number, here = p.head === s.branch.name, ink = (x) => (sel ? C.white : x);
      const review = { APPROVED: ["A", GREEN], CHANGES_REQUESTED: ["C", C.warnText], REVIEW_REQUIRED: ["R", C.dim] }[p.review];
      const r = h_flex().id(`git-pr-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center().cursor_pointer()
        .tooltip(`#${p.number}  ${p.head}  by ${p.author}\nChecks: ${tallyText(p.checks)}\nReview: ${reviewText(p.review)}${here ? "\nThis is the checked out branch" : ""}`)
        .child(dot(u, p.checks.state))
        .child(div().flex_none().text_color(ink(C.dim)).child(`#${p.number}`))
        .child(div().flex_1().min_w(0).truncate().when(here, (e) => e.font_weight(700)).text_color(ink(C.text)).child(p.title))
        .when(p.draft, (e) => e.child(div().flex_none().text_color(ink(C.dim)).child("draft")))
        .when(Boolean(review), (e) => e.child(div().flex_none().w(u(8)).text_color(ink(review[1])).child(review[0])))
        .on_click((_e, cx) => this.pick(cx, s, p.number));
      return sel ? r.bg(C.navy) : r.hover((x) => x.bg(hover()));
    };
    const list = v_flex().id(`git-prs-${s.root}`).flex_1().min_h(0).overflow_y_scrollbar();
    this.list.forEach((p, i) => list.child(row(p, i)));
    const parts = [field(u, list, { pad: [1, 1] }).flex_none().h(u(Math.min(5, this.list.length) * 18 + 4))];
    if (this.error) parts.push(div().flex_none().text_color(tone(this.error)).child(this.error));

    const pr = this.pr;
    if (!pr) { parts.push(field(u, empty(u, this.sel === null ? "" : "Asking GitHub..."), { pad: [1, 1] }).flex_1().min_h(0)); return parts; }

    // ---- the selected one
    const merge = mergeText(pr), threads = pr.threads ?? [];
    const fact = (label, value, color) => h_flex().flex_none().gap(u(4))
      .child(div().flex_none().w(u(46)).text_color(C.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(color ?? C.text).child(value));
    const approvals = pr.reviews.filter((r) => r.state === "APPROVED").map((r) => r.author);
    const reviewLine = reviewText(pr.reviewDecision) + (approvals.length ? ` (${approvals.join(", ")})` : "") + (pr.waiting.length ? `, waiting for ${pr.waiting.join(", ")}` : "");
    parts.push(v_flex().flex_none().gap(u(2))
      .child(div().id(`git-pr-title-${pr.number}`).flex_none().max_h(u(26)).overflow_hidden().font_weight(700).cursor_pointer().tooltip("Open on GitHub")
        .child(`#${pr.number} ${pr.title}`).on_click(() => browse(pr.url)))
      .child(h_flex().flex_none().gap(u(5))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(`${pr.headRefName} -> ${pr.baseRefName}${pr.isDraft ? "  (draft)" : ""}`))
        .child(div().flex_none().text_color(GREEN).child(`+${pr.additions}`)).child(div().flex_none().text_color(C.warnText).child(`-${pr.deletions}`))
        .child(div().flex_none().text_color(C.dim).child(`${pr.changedFiles} ${pr.changedFiles === 1 ? "file" : "files"}`)))
      .child(fact("Checks", tallyText(pr.tally), pr.tally.fail ? C.warnText : pr.tally.pending ? C.midText : undefined))
      .child(fact("Review", reviewLine, pr.reviewDecision === "CHANGES_REQUESTED" ? C.warnText : undefined))
      .child(fact("Threads", !pr.threads ? "Could not be read" : threads.length ? `${threads.length} unresolved` : "None unresolved", threads.length ? C.warnText : undefined))
      .child(fact("Merge", merge.text, merge.bad ? C.warnText : undefined)));
    parts.push(h_flex().flex_none().gap(u(4))
      .child(button(u, "git-pr-open", "Open on GitHub", () => browse(pr.url), { h: 22, pad: [0, 6] }).flex_none())
      .child(button(u, "git-pr-threads", "Threads to agent...", (_e, cx) => this.ask(cx, s, threadsTitle(pr), threadsMessage(pr, threads, at(s))),
        { h: 22, pad: [0, 6], disabled: !threads.length, tooltip: "Write a message with the unresolved review threads for an agent" }).flex_none()));
    if (this.notice) parts.push(div().flex_none().text_color(this.failed ? C.warnText : GREEN).child(this.notice));

    const k = this.compose;
    if (k) {
      // ---- the message for an agent: who gets it, what it says
      const who = v_flex().id("git-pr-to").flex_1().min_h(0).overflow_y_scrollbar();
      if (!k.to) who.child(empty(u, "Looking for agents..."));
      else if (!k.to.length) who.child(empty(u, "No agent is running and none can be started here."));
      else k.to.forEach((t, i) => {
        const on = k.pick === t.id;
        who.child(h_flex().id(`git-pr-to-${i}`).flex_none().h(u(18)).px(u(3)).gap(u(5)).items_center().cursor_pointer().hover((x) => x.bg(hover()))
          .child(div().flex_none().w(u(11)).h(u(11)).rounded(u(6)).border(u(1)).border_color(C.dark).bg(C.white).flex().items_center().justify_center()
            .when(on, (e) => e.child(div().w(u(5)).h(u(5)).rounded(u(3)).bg(C.dark))))
          .child(div().flex_shrink_0().max_w("55%").truncate().when(t.here, (e) => e.font_weight(700)).child(t.name))
          .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(t.here ? `${t.where}, in this repository` : t.where))
          .on_click((_e, cx) => { k.pick = t.id; cx.notify(); }));
      });
      const ready = Boolean(k.to?.some((t) => t.id === k.pick)) && Boolean(this.input.value().trim()) && !this.sending;
      parts.push(div().flex_none().text_color(C.dim).child(`To an agent: ${k.title}`));
      parts.push(field(u, who, { pad: [1, 1] }).flex_none().h(u(Math.min(4, Math.max(1, k.to?.length ?? 1)) * 18 + 4)));
      parts.push(field(u, Textarea.new(this.input).size_full().font_family(font()).text_size(u(11)).line_height(`${u(14)}px`).text_color(C.text).bg(C.white), { pad: 3 }).flex_1().min_h(u(70)));
      parts.push(h_flex().flex_none().gap(u(4))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(k.to?.length && !k.pick ? "Choose who gets it." : "Sent only on Send."))
        .child(button(u, "git-pr-cancel", "Cancel", (_e, cx) => { this.compose = null; cx.notify(); }, { h: 22, pad: [0, 8] }).flex_none())
        .child(button(u, "git-pr-send", this.sending ? "Sending..." : "Send", (_e, cx) => this.send(cx, s), { h: 22, pad: [0, 10], bold: true, disabled: !ready }).flex_none()));
      return parts;
    }

    // ---- its checks, failed first
    const checks = v_flex().id(`git-pr-checks-${pr.number}`).flex_1().min_h(0).overflow_y_scrollbar();
    if (!pr.checks.length) checks.child(empty(u, "This pull request has no checks."));
    pr.checks.forEach((c, i) => {
      const r = h_flex().id(`git-pr-check-${i}`).flex_none().h(u(c.state === "fail" ? 22 : 18)).px(u(3)).gap(u(4)).items_center().cursor_pointer().hover((x) => x.bg(hover()))
        .tooltip(`${c.workflow ? `${c.workflow} / ` : ""}${c.name}: ${STATE[c.state]}\nClick to open its page`)
        .child(dot(u, c.state))
        .child(div().flex_shrink_0().max_w("60%").truncate().text_color(c.state === "skip" ? C.dim : C.text).child(c.name))
        .child(div().flex_1().min_w(0).truncate().text_color(C.dim).child(c.workflow))
        .when(c.state === "fail", (e) => e.child(button(u, `git-pr-fix-${i}`, "Fix...", (_e, cx) => this.ask(cx, s, `check "${c.name}" of #${pr.number}`, fixCheckMessage(pr, c, at(s))),
          { h: 18, pad: [0, 5], tooltip: "Write a message about this failure for an agent" }).flex_none()))
        .on_click(() => browse(c.url || pr.url));
      checks.child(r);
    });
    parts.push(field(u, checks, { pad: [1, 1] }).flex_1().min_h(0));
    return parts;
  }
}
