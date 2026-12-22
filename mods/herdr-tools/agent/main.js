// desk-agent: the "New Agent" dialog of the Herdr98 and Herdr7 layouts, opened as an overlay by their menus, the
// Explorer and the Git tab (props: overlay, and optionally folder, cwd, space, on). It asks which agents (one or
// several), in which folder, with what first message, whether each gets a new worktree of the repository, and
// whether they open as tabs of the shown space or in a new space, in front or in the background. Start then
// checks the folder (and, for worktrees, every branch and folder) before anything is made, makes the worktrees
// (worktree.js: `git worktree add`, the only thing here that changes a repository), and runs Herdr's tab.new or
// space.new once for each agent. It starts nothing by itself and sends nothing to an agent that is already
// running. It also shows how much of its 5-hour limit each picked agent has used, read from the Usage panel's
// collector, and warns near the limit; the warning does not stop a start. What the choices mean is in plan.js.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState, Input, InputState } from "gpui-base";
import { spaces, focused, home, appHome, knownAgents, exec, run, readTextFile, closeOverlay, checking, props } from "herdr";
import { C, mac, unit, root, bevel, button, field, radio, titleBar, control, win98Icon, font } from "../w98.js";
import { expand, tilde, folders, jobs, summaryAll, usageLines } from "./plan.js";
import { worktrees, treesRoot, treePath, branchFor } from "./worktree.js";
import { checkedPaths } from "../usage/model.js";

const wt = worktrees(exec);
// What each skin calls Herdr's tabs and spaces (System 7: windows and folders).
const words = () => (mac() ? { tab: "window", space: "folder", path: "Where" } : { tab: "tab", space: "space", path: "Folder" });
const tick = (u) => (mac()
  ? div().text_size(u(11)).line_height(`${u(9)}px`).text_color(C.text).child("\u00d7")
  : svg("mods/herdr-desk/base/icons/check.svg").w(u(7)).h(u(7)).text_color(C.text));
const sleep = (cx, ms) => new Promise((r) => cx.timer.after(ms, () => r()));

export default class NewAgent extends View {
  init(p, cx) {
    this.p = props() ?? p ?? {}; this.kinds = null; this.picked = new Set(); this.place = "tab"; this.background = false; this.error = ""; this.busy = false; this.doing = "";
    const all = spaces(), s = all.find((x) => x.id === this.p.space) ?? all.find((x) => x.active) ?? null;
    // A folder on another machine than the shown space's cannot be a tab of that space.
    this.on = this.p.on !== undefined ? this.p.on ?? null : s?.machine ?? null;
    this.space = s && (s.machine ?? null) === this.on ? s : null;
    // The focused terminal belongs to the shown space: its folder is not offered for another one, or another machine.
    const here = (!this.p.space || Boolean(s?.active)) && !this.on;
    this.list = folders({ asked: this.p.folder, focused: here ? this.p.cwd ?? focused()?.cwd : null, spaces: all, on: this.on, home: this.on ? "" : home() });
    this.folder = InputState.new({ value: tilde(this.list[0]?.path ?? "", this.on ? "" : home()), placeholder: "/path/to/folder" });
    this.name = InputState.new({ value: "", placeholder: "its name (optional)" });
    this.branch = InputState.new({ value: "", placeholder: "branch name, e.g. fix-login" });
    this.task = TextareaState.new({ value: "", rows: 5, placeholder: "What should it do? (optional: without a message it just starts)" });
    for (const st of [this.folder, this.name, this.branch, this.task]) st.on("change", (_v, c) => { this.error = ""; c.notify(); });
    // repo: the repository the typed folder is in (undefined: not looked at yet, null: none); tree: the worktree box.
    this.repo = undefined; this.repoFor = null; this.probing = false; this.tree = false; this.treesRoot = null; this.report = null;
    if (checking()) return;
    cx.spawn(async (c) => {
      try {
        this.kinds = (await knownAgents({ on: this.on })).filter((a) => a.installed && a.run?.length);
        if (this.kinds[0]) this.picked.add(this.kinds[0].key);
      } catch (e) { this.kinds = []; this.error = `The installed agents could not be listed: ${String(e?.message ?? e)}`; }
      c.notify();
    });
    if (!this.on) {
      cx.spawn(async (c) => {
        try { this.treesRoot = treesRoot(await readTextFile(`${appHome()}/settings.json`), home()); } catch (e) { this.treesError = String(e?.message ?? e); }
        // The limits, as the Usage panel reads them. Without its collector the dialog just says nothing about them.
        try {
          let paths = { binary: `${home()}/.local/bin/usagebar`, configDir: `${home()}/.config/agent-usage` };
          try { paths = checkedPaths(paths, JSON.parse((await readTextFile(`${appHome()}/mods/herdr-tools/usage/local.json`)) ?? "{}")).paths; } catch {}
          const r = await exec("/usr/bin/env", [`HERDR_PLUGIN_CONFIG_DIR=${paths.configDir}`, paths.binary, "collect", "--format", "v1", "--all"], { on: null, timeout: 8000 });
          if (r.code === 0) this.report = JSON.parse(r.stdout);
        } catch {}
        c.notify();
      });
    }
    cx.timer.every(300, (c) => this.probe(c));
    this.probe(cx);
  }

  close() { closeOverlay(props()?.overlay ?? this.p.overlay); }

  typed() { return expand(this.folder.value(), this.on ? "" : home()); }

  // Looks up the repository of the folder in the box, a moment after it stopped changing.
  probe(cx) {
    const folder = this.typed();
    if (this.probing || this.busy || folder === this.repoFor) return;
    this.repoFor = folder; this.probing = true;
    cx.spawn(async (c) => {
      let repo = null;
      if (folder.startsWith("/")) { try { repo = await wt.repoOf(folder, this.on); } catch {} }
      this.probing = false;
      // The box may have changed meanwhile: then this answer is for other text, and the next tick asks again.
      // The worktree tick stays as the person set it; Start refuses a folder that is not a repository.
      if (this.typed() === folder) this.repo = repo; else this.repoFor = null;
      c.notify();
    });
  }

  agents() { return (this.kinds ?? []).filter((a) => this.picked.has(a.key)); }

  // The worktree box counts where it can be used: ticked, and the folder in the box is known to be a repository here.
  wantTree() { return this.tree && Boolean(this.repo) && !this.on && Boolean(this.treesRoot); }

  // The worktree of each picked agent, as planned from what is typed: { key: { branch, path } }; null without the box.
  trees(repo = this.repo) {
    if (!this.tree || !repo || !this.treesRoot) return null;
    const list = this.agents(), out = {};
    for (const a of list) {
      // `several` stays once a start with several agents began: the ones left keep the names they were shown with.
      const branch = branchFor(this.branch.value(), a.key, list.length > 1 || Boolean(this.several));
      out[a.key] = { branch, path: branch ? treePath(this.treesRoot, repo.name, branch) : "" };
    }
    return out;
  }

  form(repo = this.repo) {
    const trees = this.trees(repo);
    return { agents: this.agents(), folder: this.typed(), task: this.task.value(), place: this.space ? this.place : "space", space: this.space?.id ?? null,
      name: this.name.value(), background: this.background, on: this.on, worktree: trees ? { trees } : null, several: Boolean(this.several) };
  }

  // The space a start just made: the one that was not there before, in that folder.
  async made(cx, before, folder, first) {
    const same = (a, b) => expand(a, "") === expand(b, "");
    for (let i = 0; i < 60; i++) {
      const s = spaces().find((x) => !before.has(x.id) && same(x.folder, folder));
      if (s) return s.id;
      await sleep(cx, 100);
    }
    // Whether the first agent runs is not known here: nothing is taken off the list on a guess.
    const e = new Error(`The new space did not appear. Look in Sessions: if ${first} is running there, untick it before you start the others.`);
    e.unsure = true;
    throw e;
  }

  start(cx) {
    if (this.busy) return;
    let form = this.form();
    // As it was shown when Start was pressed: a box that was greyed out is not a wish for a worktree.
    const tree = this.wantTree();
    if (tree && !this.branch.value().trim()) { this.error = "Type a branch name for the worktree."; cx.notify(); return; }
    try { jobs(form); } catch (e) { this.error = e.message; cx.notify(); return; }
    this.busy = true; this.error = ""; this.doing = "Checking...";
    cx.spawn(async (c) => {
      const done = [];
      let now = null;
      try {
        // Everything is looked at before anything is made: a terminal that starts in a missing folder ends at once,
        // and a worktree that cannot be made should not leave the first agent running alone.
        const there = await exec("/bin/test", ["-d", form.folder], { on: this.on, timeout: 8000 });
        if (there.code !== 0) throw new Error(`There is no folder ${form.folder}${this.on ? ` on ${this.on}` : ""}.`);
        let repo = null;
        if (tree) {
          repo = await wt.repoOf(form.folder, this.on);
          if (!repo) throw new Error("This folder is not in a Git repository, so no worktree can be made of it.");
          form = this.form(repo);
        }
        const list = jobs(form);
        if (list.length > 1) this.several = true;
        for (const j of list) if (j.tree) Object.assign(j, await wt.check(repo, this.on, j.tree.branch, j.tree.path));
        const before = new Set(spaces().map((x) => x.id));
        let shared = null;
        for (const j of list) {
          now = j.agent;
          if (j.tree) {
            this.doing = `Making the worktree ${j.tree.branch}...`; c.notify();
            const made = await wt.add(repo, this.on, j.tree.branch, j.tree.path, j.exists, j.from);
            if (made.path !== j.tree.path && j.args.folder === j.tree.path) j.args.folder = made.path;
          }
          this.doing = `Starting ${j.agent.name}...`; c.notify();
          if (j.wait) j.args.space = shared ??= await this.made(c, before, list[0].args.folder, list[0].agent.name);
          await run(j.command, j.args);
          done.push(j.agent);
        }
        this.close();
        return;
      } catch (e) {
        // What started stays started: those agents leave the list, so a second Start does not start them twice.
        const told = String(e?.message ?? e);
        if (e?.unsure) this.error = told;
        else {
          for (const a of done) this.picked.delete(a.key);
          this.error = done.length ? `Started: ${done.map((a) => a.name).join(", ")}. ${now ? `${now.name}: ` : ""}${told}` : told;
        }
      }
      this.busy = false; this.doing = "";
      c.notify();
    });
    cx.notify();
  }

  render() {
    const u = unit(), w = words(), h = this.on ? "" : home();
    if (checking()) return root(u, div().size_full());
    const label = (text) => div().flex_none().w(u(52)).pt(u(2)).child(text);
    const row = (text, el) => h_flex().flex_none().gap(u(6)).items_start().child(label(text)).child(el);
    const input = (state, grow = true) => {
      const f = field(u, Input.new(state).w_full().h(u(17)).px(u(2)).bg(C.white).text_color(C.text), { pad: [1, 1] }).h(u(23));
      return grow ? f.flex_1().min_w(0) : f;
    };
    const box = (on, off) => bevel(u, "field", div().w(u(9)).h(u(9)).flex().items_center().justify_center().when(Boolean(on), (e) => e.child(tick(u))), { pad: [1, 1], bg: off ? C.face : C.white }).flex_none();
    const check = (id, on, text, onClick, off = false) => {
      let c = h_flex().id(id).flex_none().h(u(17)).gap(u(5)).items_center().child(box(on, off)).child(div().when(off, (e) => e.text_color(C.gray)).child(text))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
      if (!off) c = c.on_click((_e, cx) => { onClick(); this.error = ""; cx.notify(); });
      return c;
    };

    // Agents: the installed ones, most picked first; any number of them.
    const picked = this.agents();
    const agents = h_flex().flex_1().min_w(0).flex_wrap().gap_x(u(12)).gap_y(u(1));
    if (this.kinds === null) agents.child(div().pt(u(2)).text_color(C.gray).child("Looking for installed agents..."));
    else if (!this.kinds.length) agents.child(div().pt(u(2)).text_color(C.warn).child(`No agent is installed${this.on ? ` on ${this.on}` : ""}.`));
    else this.kinds.forEach((a) => agents.child(check(`na-kind-${a.key}`, this.picked.has(a.key), a.name, () => { if (this.picked.has(a.key)) this.picked.delete(a.key); else this.picked.add(a.key); })));
    const limits = usageLines(this.report, picked);

    // Folders at hand: a click puts one into the box above.
    const typed = this.typed();
    const picks = v_flex().id("na-folders").size_full().overflow_y_scrollbar();
    this.list.forEach((f, i) => {
      const sel = f.path === typed;
      picks.child(h_flex().id(`na-folder-${i}`).flex_none().h(u(16)).px(u(3)).gap(u(5)).items_center()
        .when(sel, (e) => e.bg(C.navy).text_color(C.white))
        .child(win98Icon(u, "folder", 16).flex_none())
        .child(div().flex_none().child(f.label))
        .child(div().flex_1().min_w(0).truncate().text_color(sel ? C.white : C.gray).child(tilde(f.path, h)))
        .on_mouse_down("left", (_e, c) => c.stop_propagation())
        .on_click((_e, c) => { this.folder.set_value(tilde(f.path, h)); this.error = ""; c.notify(); }));
    });

    // Worktree: only for a folder in a repository on this computer.
    const canTree = Boolean(this.repo) && !this.on && Boolean(this.treesRoot);
    const several = picked.length > 1;
    const trees = this.trees();
    const why = this.on ? "Worktrees are made on this computer only." : this.treesError ? this.treesError : this.repo === undefined || this.probing ? "Looking at the folder..." : !this.repo ? "This folder is not in a Git repository." : "";
    const treeBox = v_flex().flex_1().min_w(0).gap(u(3))
      .child(h_flex().gap(u(8)).items_center()
        .child(check("na-tree", this.tree && canTree, canTree ? `${several ? "A new worktree for each" : "In a new worktree"} of ${this.repo.name}` : "In a new worktree", () => { this.tree = !this.tree; if (this.tree && this.place === "tab") this.place = "space"; }, !canTree))
        .when(this.tree && canTree, (e) => e.child(input(this.branch))))
      .when(!canTree && Boolean(why), (e) => e.child(div().text_color(C.gray).child(why)))
      // One line for each worktree: its branch and where its folder will be.
      .when(Boolean(trees), (e) => {
        const made = picked.map((a) => trees[a.key]).filter((t) => t?.path);
        if (!made.length) return e.child(div().text_color(C.gray).child(`A new branch from this folder's HEAD${several ? ", one for each agent: the agent's name is added to it" : ""}. A branch that exists is checked out as it is.`));
        return e.children(made.map((t, i) => h_flex().id(`na-tree-${i}`).gap(u(5)).tooltip(t.path)
          .child(div().flex_none().child(t.branch))
          .child(div().flex_1().min_w(0).truncate().text_color(C.gray).child(`in ${tilde(t.path, h)}`))));
      })
      .when(several && !(this.tree && canTree) && Boolean(this.repo), (e) => e.child(div().text_color(C.warn).child("They will change the same files in one folder. Give each a worktree to keep their work apart.")));

    const place = v_flex().flex_1().min_w(0).gap(u(2));
    const spaceName = this.space ? (this.space.name === "~" ? "Home" : this.space.name || `this ${w.space}`) : "";
    if (this.space) place.child(radio(u, "na-place-tab", `${several ? `A new ${w.tab} each` : `A new ${w.tab}`} in ${spaceName}`, this.place === "tab", (_e, c) => { this.place = "tab"; c.notify(); }));
    const asSpace = this.place === "space" || !this.space;
    place.child(h_flex().gap(u(6)).items_center()
      .child(radio(u, "na-place-space", several ? (this.tree && canTree ? `A new ${w.space} each` : `Together in a new ${w.space}`) : `A new ${w.space}`, asSpace, (_e, c) => { this.place = "space"; c.notify(); }))
      .when(asSpace, (e) => e.child(input(this.name))));

    const form = this.form();
    const ready = picked.length > 0 && Boolean(typed) && !(this.tree && canTree && !this.branch.value().trim());
    const foot = this.busy ? this.doing || "Starting..." : ready ? `${summaryAll(form, spaceName, h, w)}.` : !picked.length ? "Choose an agent." : this.tree && canTree ? "Type a branch name for the worktree." : "Choose a folder.";
    const body = v_flex().p(u(10)).gap(u(8))
      .child(h_flex().flex_none().gap(u(10)).items_center()
        .child(mac() ? image("mods/mac7/icons/note.png").flex_none().w(u(32)).h(u(32)) : win98Icon(u, "dos", 32))
        .child(v_flex().flex_1().min_w(0).gap(u(2)).child(div().font_weight(700).child(several ? `Start ${picked.length} new agents` : "Start a new agent"))
          .child(div().text_color(C.gray).child(`${several ? "Each runs" : "It runs"} in a terminal of its own${this.on ? ` on ${this.on}` : ""}; the message is the first thing ${several ? "each" : "it"} is told.`))))
      .child(row("Agent", v_flex().flex_1().min_w(0).gap(u(2)).child(agents)
        .children(limits.map((l) => div().flex_none().text_color(l.warn ? C.warn : C.gray).child(l.text)))))
      .child(row(w.path, v_flex().flex_1().min_w(0).gap(u(3))
        .child(input(this.folder))
        .when(this.list.length > 0, (e) => e.child(field(u, picks, { pad: [1, 1] }).flex_none().h(u(Math.min(4, this.list.length) * 16 + 4))))))
      .child(row("Worktree", treeBox))
      .child(row("Message", field(u, Textarea.new(this.task).size_full().font_family(font()).text_size(u(11)).line_height(`${u(14)}px`).text_color(C.text).bg(C.white), { pad: 3 }).flex_1().min_w(0).h(u(84))))
      .child(row("Open as", place))
      .child(row("", check("na-bg", this.background, `Start in the background: stay on the ${w.tab} I am looking at`, () => { this.background = !this.background; })))
      .when(Boolean(this.error), (e) => e.child(div().flex_none().text_color(C.warn).child(this.error)))
      .child(div().flex_none().text_color(C.gray).child(foot))
      .child(h_flex().flex_none().gap(u(6)).items_center().justify_end()
        .child(button(u, "na-ok", "Start", (_e, c) => this.start(c), { w: 76, h: 23, bold: true, disabled: !ready || this.busy }).flex_none())
        .child(button(u, "na-cancel", "Cancel", () => this.close(), { w: 76, h: 23, disabled: this.busy }).flex_none()));

    return root(u, bevel(u, "window",
      v_flex().child(titleBar(u, { id: "na-title", title: "New Agent", right: control(u, "na-x", "close", () => { if (!this.busy) this.close(); }, "Cancel") })).child(body), { pad: mac() ? 0 : 2, bg: C.face }));
  }
}
