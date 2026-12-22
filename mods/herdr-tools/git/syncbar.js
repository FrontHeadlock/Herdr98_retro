// The Git tab's sync bar, under the branch line: Fetch, Pull and Push for the shown repository.
//   Fetch     at once: it only updates the remote-tracking branches.
//   Pull...   opens the confirm dialog (remote.js): fast-forward only.
//   Push...   opens the confirm dialog: never forced.
// Nothing is fetched on a timer: the arrows beside the branch are as of the last fetch.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, shared, openOverlay } from "herdr";
import { C, unit, button } from "../w98.js";
import { MOD, PART, DONE } from "./repo.js";
import { writer } from "./write.js";

const git = writer(exec);
const GREEN = "#005000";
const keyOf = (s) => (s ? JSON.stringify([s.on ?? null, s.root]) : null);

export class SyncBar {
  constructor() { this.key = null; this.busy = false; this.notice = ""; this.failed = false; this.seen = shared(DONE)?.n ?? 0; }

  /** On the timer: what a dialog did (a pull, a push) is said here, and the repository is read again. */
  sync(cx, s, refresh) {
    const key = keyOf(s);
    if (key !== this.key) { this.key = key; this.notice = ""; cx.notify(); }
    const d = shared(DONE);
    if (!d || d.n === this.seen) return;
    this.seen = d.n;
    if ((d.kind ?? "commit") === "commit") { if (JSON.stringify([d.on ?? null, d.root]) === key) this.notice = ""; return; }
    if (JSON.stringify([d.on ?? null, d.root]) === key) { this.notice = d.text ?? ""; this.failed = false; }
    refresh(cx);
  }

  fetch(cx, s, refresh) {
    if (this.busy || !s) return;
    this.busy = true; this.notice = ""; this.failed = false;
    const key = keyOf(s);
    cx.spawn(async (c) => {
      let notice, failed = false;
      try {
        await git.fetch(s.root, s.on);
        const inc = await git.incoming(s.root, s.on);
        notice = !inc.upstream ? "Fetched" : inc.behind ? `Fetched: ${inc.behind} to pull from ${inc.upstream}` : `Fetched: up to date with ${inc.upstream}`;
      } catch (e) { notice = `Fetch failed: ${String(e?.message ?? e).split("\n").filter(Boolean).pop() ?? ""}`; failed = true; }
      this.busy = false;
      if (this.key === key) { this.notice = notice; this.failed = failed; }
      refresh(c);
      c.notify();
    });
    cx.notify();
  }

  /** Opens the confirm dialog of a pull or a push. Nothing is pulled or pushed until its button. */
  open(kind, s) {
    if (!s || !s.hasHead) return;
    openOverlay({ mod: MOD, kind: "dialog", modal: true, frame: "none", width: unit()(400),
      props: { part: PART, role: "remote", kind, root: s.root, on: s.on ?? null, branch: s.branch.detached ? "" : s.branch.name, dirty: s.total } });
  }

  /** The row of buttons, and the line that says what happened (null when there is nothing to say). */
  render(u, s, refresh) {
    const b = s.branch, off = !s.hasHead || b.detached;
    const row = h_flex().flex_none().gap(u(4)).items_center()
      .child(button(u, "git-fetch", this.busy ? "Fetching..." : "Fetch", (_e, c) => this.fetch(c, s, refresh), { h: 20, pad: [0, 6], disabled: this.busy,
        tooltip: "Ask the remote what is new. Nothing local changes." }).flex_none())
      .child(button(u, "git-pull", "Pull...", () => this.open("pull", s), { h: 20, pad: [0, 6], bold: b.behind > 0, disabled: off || !b.upstream,
        tooltip: off ? "No branch is checked out" : !b.upstream ? "This branch has no upstream" : `Fast-forward ${b.name} to ${b.upstream}: you are asked to confirm` }).flex_none())
      .child(button(u, "git-push", "Push...", () => this.open("push", s), { h: 20, pad: [0, 6], bold: b.ahead > 0 || (!off && !b.upstream), disabled: off,
        tooltip: off ? "No branch is checked out" : !b.upstream ? `Publish ${b.name} to the remote: you are asked to confirm` : `Push ${b.name} to ${b.upstream}, not forced: you are asked to confirm` }).flex_none());
    const note = this.notice ? div().id("git-sync-say").flex_none().truncate().text_color(this.failed ? C.warnText : GREEN).tooltip(this.notice).child(this.notice) : null;
    return { row, note };
  }
}
