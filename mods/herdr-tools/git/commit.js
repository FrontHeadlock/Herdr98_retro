// The confirm dialog of a commit (role "commit", opened by the Changes view as an overlay): which repository and
// branch, who the commit is by, the message, and the staged files as they are when it opens. Commit makes the
// commit when the index still is what the list shows; if it moved, the list is read again and nothing is done.
// A commit is not made while a merge, rebase, cherry-pick or revert is under way, or without a name and email.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, setShared, closeOverlay, checking } from "herdr";
import { C, unit, root, field } from "../w98.js";
import { frame, headline, fact, line, errorBox, buttons } from "./dialog.js";
import { DONE } from "./repo.js";
import { commitText } from "./git.js";
import { writer, StagedChanged } from "./write.js";

const git = writer(exec);
const GREEN = "#005000";
const base = (p) => String(p).split("/").pop();
const LETTER = () => ({ M: C.navy, A: GREEN, D: C.warnText });

export default class CommitDialog {
  init(p, cx) {
    this.p = p; this.staged = null; this.who = undefined; this.doing = ""; this.error = ""; this.note = ""; this.busy = false;
    if (checking() || !p?.root) return;
    this.load(cx);
  }

  load(cx) {
    const { root, on } = this.p;
    cx.spawn(async (c) => {
      try {
        const [staged, who, doing] = await Promise.all([git.staged(root, on), git.identity(root, on), git.doing(root, on)]);
        this.staged = staged; this.who = who; this.doing = doing;
      } catch (e) { this.error = String(e?.message ?? e); }
      c.notify();
    });
  }

  close() { closeOverlay(this.p.overlay); }

  // Why no commit can be made now ("" when one can; null while what is staged is still being read).
  blocked() {
    if (this.staged === null) return this.error ? "" : null;
    if (this.doing) return `A ${this.doing} is under way in this checkout. Finish or abort it in a terminal first.`;
    if (!this.staged.files.length) return "Nothing is staged now.";
    if (this.who === null) return "Git has no name and email for you. Set user.name and user.email (git config), then try again.";
    return "";
  }

  commit(cx) {
    const p = this.p, shown = this.staged;
    if (this.busy || !shown || this.blocked() !== "") return;
    this.busy = true; this.error = ""; this.note = "";
    cx.spawn(async (c) => {
      try {
        const done = await git.commit(p.root, p.on, p.message, shown.print, p.detached ? null : p.branch);
        setShared(DONE, { kind: "commit", root: p.root, on: p.on ?? null, sha: done.sha, branch: p.detached ? "no branch" : p.branch, n: Date.now() });
        this.close();
        return;
      } catch (e) {
        if (e instanceof StagedChanged) { this.staged = e.staged; this.note = e.message; }
        else this.error = String(e?.message ?? e);
      }
      this.busy = false;
      c.notify();
    });
    cx.notify();
  }

  render() {
    const u = unit(), p = this.p ?? {};
    if (checking() || !p.root) return root(u, div().size_full());
    const m = commitText(p.message), files = this.staged?.files ?? [], n = files.length, letter = LETTER();
    // When no commit can be made the dialog only closes.
    const block = this.blocked();

    const list = v_flex().id("gc-files").flex_1().min_h(0).overflow_y_scrollbar();
    if (this.staged === null) list.child(div().p(u(4)).text_color(C.dim).child(this.error ? "" : "Reading what is staged..."));
    files.forEach((f) => list.child(h_flex().flex_none().h(u(16)).px(u(3)).gap(u(4)).items_center()
      .child(div().flex_none().w(u(9)).text_color(letter[f.status] ?? C.text).child(f.status))
      .child(div().flex_1().min_w(0).truncate().child(f.path))));

    const text = v_flex().id("gc-message").size_full().overflow_y_scrollbar().px(u(4)).py(u(3)).gap(u(4))
      .child(div().flex_none().font_weight(700).child(m.subject))
      .when(Boolean(m.body), (e) => e.child(div().flex_none().text_color(C.text).child(m.body)));

    const title = this.staged === null ? "Commit to " : `Commit ${n} ${n === 1 ? "file" : "files"} to `;
    const body = v_flex().p(u(10)).gap(u(7))
      .child(headline(u, `${title}${p.detached ? "a detached HEAD" : p.branch}?`, `${base(p.root)}${p.on ? ` on ${p.on}` : ""}`))
      .child(fact(u, "Folder", p.root))
      .child(fact(u, "Author", this.who ? `${this.who.name} <${this.who.email}>` : this.who === null ? "(not set)" : "..."))
      .child(field(u, text, { pad: [1, 1] }).flex_none().h(u(m.body ? 74 : 26)))
      .child(field(u, list, { pad: [1, 1] }).flex_none().h(u(Math.min(8, Math.max(2, n)) * 16 + 4)))
      .when(Boolean(p.detached), (e) => e.child(line(u, "HEAD is detached: this commit will be on no branch.", true)))
      .when(Boolean(this.note), (e) => e.child(line(u, this.note, true)))
      .when(Boolean(block), (e) => e.child(line(u, block, true)))
      .when(Boolean(this.error), (e) => e.child(errorBox(u, "gc-error", this.error)))
      .child(buttons(u, this.busy ? "Committing (hooks may run)..." : "Only staged files are committed.",
        { label: "Commit", onClick: (_e, c) => this.commit(c), disabled: block !== "" || this.busy || Boolean(this.error && !this.staged) },
        { label: block ? "Close" : "Cancel", onClick: () => this.close(), disabled: this.busy }));
    return frame(u, "Commit", () => { if (!this.busy) this.close(); }, body);
  }
}
