// The confirm dialog for tidying worktrees (role "tree", opened from the Branches view's worktree rows).
//   remove   one linked worktree: its folder is deleted, its branch and commits stay. Shown first: what is
//            uncommitted in it (then it is not removed: that work would be lost, and nothing is forced here), the
//            terminals that are in it (close them first), and what git ignores there, which goes with the folder.
//   prune    forgets the worktrees whose folders are already gone; nothing on disk is deleted.
//   branch   deletes one local branch that is checked out nowhere. The commits nothing else keeps are listed, and
//            with any of them the box "Delete it and lose them" has to be ticked first.
// The main checkout and a locked worktree are never removed. What cannot be done is said in words, and the dialog
// then only closes.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, shared, setShared, closeOverlay, checking } from "herdr";
import { C, mac, unit, root, field, bevel } from "../w98.js";
import { frame, headline, fact, line, commitList, errorBox, buttons } from "./dialog.js";
import { DONE, PIN, terminalsIn } from "./repo.js";
import { writer, Moved } from "./write.js";

const git = writer(exec);
const base = (p) => String(p).split("/").filter(Boolean).pop() ?? String(p);
const n = (count, one, many) => `${count} ${count === 1 ? one : many ?? `${one}s`}`;
const inside = (path, folder) => path === folder || String(path).startsWith(`${folder}/`);

export default class TreeDialog {
  init(p, cx) {
    this.p = p; this.info = null; this.gone = null; this.b = null; this.lose = false; this.note = ""; this.error = ""; this.busy = false;
    if (checking() || !p?.root) return;
    this.load(cx);
  }

  load(cx) {
    const { root, on, kind, path, name } = this.p;
    cx.spawn(async (c) => {
      try {
        if (kind === "branch") { this.b = await git.branch(root, on, name); this.lose = false; }
        else if (kind === "prune") this.gone = await git.goneTrees(root, on);
        else this.info = await git.tree(root, on, path);
      } catch (e) { this.error = String(e?.message ?? e); }
      c.notify();
    });
  }

  close() { closeOverlay(this.p.overlay); }

  // Why it cannot be done now ("" when it can; null while the worktree is still being read). `calm`: not a problem.
  blocked() {
    const p = this.p;
    if (p.kind === "branch") {
      const b = this.b;
      if (!b) return this.error ? { text: "" } : null;
      if (!b.found) return { text: `There is no branch ${p.name} (any more).`, calm: true };
      if (b.held) return { text: `It is checked out in ${b.held}. Remove that worktree, or switch it to another branch, first.` };
      // With commits that would be lost, the box decides.
      return { text: "", ok: !b.only.count || this.lose };
    }
    if (p.kind === "prune") {
      if (this.gone === null) return this.error ? { text: "" } : null;
      if (!this.gone.length) return { text: "No worktree has lost its folder: there is nothing to forget.", calm: true };
      const lone = this.gone.find((t) => t.only.count);
      if (lone) return { text: `${n(lone.only.count, "commit")} of ${base(lone.path)} ${lone.only.count === 1 ? "is" : "are"} on no branch and would be lost. Give them one first, in a terminal: git branch <name> ${lone.sha.slice(0, 7)}` };
      return { text: "", ok: true };
    }
    const t = this.info;
    if (!t) return this.error ? { text: "" } : null;
    if (!t.found) return { text: "This folder is not a worktree of the repository (any more).", calm: true };
    if (t.main) return { text: "This is the repository's main checkout: it is not removed here." };
    if (t.prunable) return { text: "Its folder is already gone. Use Forget on its row instead." };
    if (t.locked) return { text: "This worktree is locked. Unlock it in a terminal first (git worktree unlock)." };
    if (t.only.count) return { text: `${n(t.only.count, "commit is", "commits are")} on no branch here and would be lost. Give them one first, in a terminal: git branch <name> ${t.sha.slice(0, 7)}` };
    const open = terminalsIn(t.path, p.on);
    if (open) return { text: `${n(open, "terminal is", "terminals are")} in this folder. Close ${open === 1 ? "it" : "them"} first: an agent whose folder is deleted under it breaks.` };
    if (t.changed.length) return { text: `${n(t.changed.length, "uncommitted change")} would be lost. Commit ${t.changed.length === 1 ? "it" : "them"}, or discard ${t.changed.length === 1 ? "it" : "them"} in a terminal, then try again.` };
    return { text: "", ok: true };
  }

  confirm(cx) {
    const p = this.p;
    if (this.busy || !this.blocked()?.ok) return;
    this.busy = true; this.error = ""; this.note = "";
    cx.spawn(async (c) => {
      try {
        let text, gone = null;
        if (p.kind === "branch") {
          const done = await git.deleteBranch(p.root, p.on, p.name, this.b.sha, this.lose ? this.b.only.count : 0);
          text = `Deleted branch ${done.name} (was ${done.sha.slice(0, 7)})`;
          gone = done.name;
        } else if (p.kind === "prune") {
          const gone = await git.pruneTrees(p.root, p.on);
          text = `Forgot ${n(gone.length, "worktree")} whose ${gone.length === 1 ? "folder was" : "folders were"} gone`;
        } else {
          const done = await git.removeTree(p.root, p.on, p.path);
          text = `Removed the worktree ${base(done.path)}${done.branch ? `; branch ${done.branch} stays` : ""}`;
          // The tab does not stay pinned to a folder that is gone.
          const pin = shared(PIN);
          if (pin?.cwd && inside(pin.cwd, done.path)) setShared(PIN, null);
        }
        setShared(DONE, { kind: "tree", root: p.root, on: p.on ?? null, text, gone, n: Date.now() });
        this.close();
        return;
      } catch (e) {
        this.busy = false;
        if (e instanceof Moved) this.note = e.message; else this.error = String(e?.message ?? e);
        // What it looks like now, after git refused.
        this.load(c);
      }
      c.notify();
    });
    cx.notify();
  }

  render() {
    const u = unit(), p = this.p ?? {};
    if (checking() || !p.root) return root(u, div().size_full());
    const block = this.blocked(), prune = p.kind === "prune", branch = p.kind === "branch", t = this.info;
    const rows = (id, items, tone) => {
      const list = v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar();
      items.forEach(([lead, text]) => list.child(h_flex().flex_none().h(u(16)).px(u(3)).gap(u(5)).items_center()
        .when(Boolean(lead), (e) => e.child(div().flex_none().w(u(14)).text_color(tone).child(lead)))
        .child(div().flex_1().min_w(0).truncate().child(text))));
      return field(u, list, { pad: [1, 1] }).flex_none().h(u(Math.min(6, Math.max(1, items.length)) * 16 + 4));
    };
    let body;
    if (branch) {
      const b = this.b, only = b?.only ?? { count: 0, commits: [] }, can = Boolean(b?.found) && !b.held;
      const tick = mac() ? div().text_size(u(11)).line_height(`${u(9)}px`).text_color(C.text).child("\u00d7") : svg("mods/herdr-desk/base/icons/check.svg").w(u(7)).h(u(7)).text_color(C.text);
      const box = h_flex().id("gt-lose").flex_none().h(u(17)).gap(u(5)).items_center().cursor_pointer()
        .child(bevel(u, "field", div().w(u(9)).h(u(9)).flex().items_center().justify_center().when(this.lose, (e) => e.child(tick)), { pad: [1, 1], bg: C.white }).flex_none())
        .child(div().child(`Delete it and lose ${only.count === 1 ? "this commit" : `these ${only.count} commits`}`))
        .on_click((_e, c) => { if (!this.busy) this.lose = !this.lose; c.notify(); });
      body = v_flex().p(u(10)).gap(u(7))
        .child(headline(u, `Delete the branch ${p.name}?`, "the local branch only: nothing on a remote changes"))
        .child(fact(u, "Folder", `${p.root}${p.on ? `  (on ${p.on})` : ""}`))
        .child(fact(u, "Tip", b?.sha ? b.sha.slice(0, 7) : b ? "" : "..."))
        .when(can && only.count === 0, (e) => e.child(line(u, "Every commit on it is also on another branch, a tag or a remote: nothing is lost.")))
        .when(can && only.count > 0, (e) => e
          .child(line(u, `${n(only.count, "commit is", "commits are")} on no other branch, tag or remote, and would be lost:`, true))
          .child(commitList(u, "gt-only", only.commits, only.count, ""))
          .child(box))
        .when(Boolean(this.note), (e) => e.child(line(u, this.note, true)));
    } else if (prune) {
      const gone = this.gone ?? [];
      body = v_flex().p(u(10)).gap(u(7))
        .child(headline(u, gone.length ? `Forget ${n(gone.length, "worktree")}?` : "Forget lost worktrees", "their folders are already gone; nothing on disk is deleted, the branches stay"))
        .child(fact(u, "Folder", `${p.root}${p.on ? `  (on ${p.on})` : ""}`))
        .when(gone.length > 0, (e) => e.child(rows("gt-gone", gone.map((g) => [null, `${base(g.path)}${g.branch ? ` (${g.branch})` : ""}   ${g.path}`]), C.gray)));
    } else {
      const changed = t?.changed ?? [], ignored = t?.ignored ?? [];
      body = v_flex().p(u(10)).gap(u(7))
        .child(headline(u, `Remove the worktree ${base(p.path)}?`, t?.branch ? `its folder is deleted; branch ${t.branch} stays, with its commits` : "its folder is deleted; it is on no branch"))
        .child(fact(u, "Folder", `${p.path}${p.on ? `  (on ${p.on})` : ""}`))
        .child(fact(u, "Branch", t ? (t.branch ?? (t.detached ? "(detached HEAD)" : "")) : "..."))
        .when(changed.length > 0, (e) => e.child(line(u, "Not committed in it:")).child(rows("gt-changed", changed.map((c) => [c.code, c.path]), C.warn)))
        .when(block?.ok && ignored.length > 0, (e) => e
          .child(line(u, `Deleted with the folder, and in no commit (${n(ignored.length, "ignored entry", "ignored entries")}):`, true))
          .child(rows("gt-ignored", ignored.map((x) => [null, x]), C.gray)));
    }
    body = body
      .when(Boolean(block?.text), (e) => e.child(line(u, block.text, !block.calm)))
      .when(Boolean(this.error), (e) => e.child(errorBox(u, "gt-error", this.error)))
      .child(buttons(u, this.busy ? (branch ? "Deleting..." : prune ? "Forgetting..." : "Removing...") : block === null ? "Reading..." : block.ok && !prune && !branch ? "Never forced." : "",
        { label: branch ? "Delete" : prune ? "Forget" : "Remove", onClick: (_e, c) => this.confirm(c), disabled: !block?.ok || this.busy },
        { label: block && !block.ok && !(branch && this.b?.only.count && !this.b.held) ? "Close" : "Cancel", onClick: () => this.close(), disabled: this.busy }));
    return frame(u, branch ? "Delete Branch" : prune ? "Forget Worktrees" : "Remove Worktree", () => { if (!this.busy) this.close(); }, body);
  }
}
