// The confirm dialog of a pull or a push (role "remote", opened by the Git tab's sync bar as an overlay).
//   pull   fetches, lists the commits the upstream has, and on Pull fast-forwards to the commit that was listed.
//          Not offered when the branches have diverged: that needs a merge or a rebase, in a terminal.
//   push   lists the commits the remote lacks and where they go, and on Push sends them when HEAD still is what
//          was listed. Never forced. A branch without an upstream is published under its own name.
// What cannot be done is said in words, and the dialog then only closes.

import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { exec, setShared, closeOverlay, checking } from "herdr";
import { C, unit, root } from "../w98.js";
import { frame, headline, fact, line, commitList, errorBox, buttons } from "./dialog.js";
import { DONE } from "./repo.js";
import { writer, Moved } from "./write.js";

const git = writer(exec);
const base = (p) => String(p).split("/").pop();
const last = (e) => String(e?.message ?? e).split("\n").filter(Boolean).pop() ?? "";
const n = (count, one, many) => `${count} ${count === 1 ? one : many ?? `${one}s`}`;

export default class RemoteDialog {
  init(p, cx) {
    this.p = p; this.info = null; this.t = null; this.block = null; this.calm = false; this.warn = ""; this.note = ""; this.error = ""; this.busy = false;
    this.step = p?.kind === "pull" ? "Fetching..." : "Checking the remote...";
    if (checking() || !p?.root) return;
    this.load(cx);
  }

  // Reads what the action would do. `block`: null while reading, "" when it can go ahead, else why it cannot.
  load(cx) {
    const { root, on, kind, branch } = this.p;
    this.info = null; this.block = null; this.calm = false; this.warn = "";
    cx.spawn(async (c) => {
      try {
        const stale = (e, from) => `Could not fetch${from ? ` from ${from}` : ""} (${last(e)}). The list is from the last fetch.`;
        if (kind === "pull") {
          try { await git.fetch(root, on); } catch (e) { this.warn = stale(e); }
          const inc = await git.incoming(root, on), under = await git.doing(root, on);
          this.info = inc;
          if (under) this.block = `A ${under} is under way in this checkout. Finish or abort it in a terminal first.`;
          else if (!branch) this.block = "HEAD is detached: there is no branch to pull into.";
          else if (!inc.upstream) this.block = `${branch} has no upstream branch. Push it first, or set one in a terminal.`;
          else if (!inc.behind) { this.block = `Already up to date with ${inc.upstream}.`; this.calm = true; }
          else if (inc.ahead) this.block = `${branch} and ${inc.upstream} have diverged (${inc.ahead} ahead, ${inc.behind} behind): a fast-forward is not possible. Merge or rebase in a terminal.`;
          else this.block = "";
        } else {
          let t = await git.target(root, on, branch);
          try { await git.fetch(root, on, t.remote); t = await git.target(root, on, branch); } catch (e) { this.warn = stale(e, t.remote); }
          const out = await git.outgoing(root, on, t);
          this.t = t; this.info = out;
          if (!out.ahead) { this.block = `Nothing to push: ${t.remote}/${t.branch} has every commit of ${branch}.`; this.calm = true; }
          else if (out.behind) this.block = `${t.remote}/${t.branch} has ${n(out.behind, "commit")} that ${branch} does not: the push would be refused. Pull first.`;
          else this.block = "";
        }
      } catch (e) { this.block = String(e?.message ?? e); }
      c.notify();
    });
  }

  close() { closeOverlay(this.p.overlay); }

  confirm(cx) {
    const p = this.p, info = this.info, t = this.t;
    if (this.busy || this.block !== "" || !info) return;
    this.busy = true; this.error = ""; this.note = "";
    cx.spawn(async (c) => {
      try {
        let text;
        if (p.kind === "pull") {
          await git.pull(p.root, p.on, info.sha, p.branch || undefined);
          text = `Pulled ${n(info.behind, "commit")} from ${info.upstream}`;
        } else {
          await git.push(p.root, p.on, t, info.head);
          text = t.kind === "publish" ? `Published ${t.local} to ${t.remote}` : `Pushed ${n(info.ahead, "commit")} to ${t.remote}/${t.branch}`;
        }
        setShared(DONE, { kind: p.kind, root: p.root, on: p.on ?? null, branch: p.branch, text, n: Date.now() });
        this.close();
        return;
      } catch (e) {
        this.busy = false;
        if (e instanceof Moved) { this.note = e.message; this.load(c); }
        else this.error = String(e?.message ?? e);
      }
      c.notify();
    });
    cx.notify();
  }

  render() {
    const u = unit(), p = this.p ?? {};
    if (checking() || !p.root) return root(u, div().size_full());
    const pull = p.kind === "pull", info = this.info, t = this.t, verb = pull ? "Pull" : t?.kind === "publish" ? "Publish" : "Push";
    const count = pull ? info?.behind ?? 0 : info?.ahead ?? 0, commits = info?.commits ?? [];
    let title, sub;
    if (pull) {
      title = info?.upstream && count ? `Pull ${n(count, "commit")} into ${p.branch}?` : `Pull into ${p.branch || "HEAD"}`;
      sub = info?.upstream ? `from ${info.upstream}, fast-forward only` : base(p.root);
    } else if (t?.kind === "publish") {
      title = `Publish ${t.local} to ${t.remote}?`;
      sub = `${n(count, "commit")}, as a new branch that becomes its upstream`;
    } else {
      title = t && count ? `Push ${n(count, "commit")} to ${t.remote}/${t.branch}?` : `Push ${p.branch || "HEAD"}`;
      sub = "not forced: the remote refuses what is not a fast-forward";
    }
    const url = pull ? info?.url : t?.url;
    const body = v_flex().p(u(10)).gap(u(7))
      .child(headline(u, title, sub))
      .child(fact(u, "Folder", `${p.root}${p.on ? `  (on ${p.on})` : ""}`))
      .when(Boolean(url), (e) => e.child(fact(u, "Remote", url)))
      .child(commitList(u, "gr-commits", commits, count, this.block === null ? this.step : ""))
      .when(pull && this.block === "" && p.dirty > 0, (e) => e.child(line(u, `${n(p.dirty, "uncommitted file")} ${p.dirty === 1 ? "is" : "are"} kept. The pull stops if it would overwrite one.`)))
      .when(!pull && this.block === "" && Boolean(t?.isDefault), (e) => e.child(line(u, `${t.branch} is the remote's main branch: this goes straight to it, not through a pull request.`, true)))
      .when(Boolean(this.warn), (e) => e.child(line(u, this.warn, true)))
      .when(Boolean(this.note), (e) => e.child(line(u, this.note, true)))
      .when(Boolean(this.block), (e) => e.child(line(u, this.block, !this.calm)))
      .when(Boolean(this.error), (e) => e.child(errorBox(u, "gr-error", this.error)))
      .child(buttons(u, this.busy ? (pull ? "Pulling..." : "Pushing...") : this.block === null ? this.step : "",
        { label: verb, onClick: (_e, c) => this.confirm(c), disabled: this.block !== "" || this.busy },
        { label: this.block ? "Close" : "Cancel", onClick: () => this.close(), disabled: this.busy }));
    return frame(u, verb, () => { if (!this.busy) this.close(); }, body);
  }
}
