// Sessions: every space as a folder, and under it one row per pane that has a real terminal (mods such as the
// Viewer or Notepad never show here). agents() and terminals() are matched by terminal address. A row is called
// what the person named its pane or tab, else what the agent in it says it is working on (name.js), else the
// program; Claude Code and Codex get their brand icons, others DOS. A name longer than its column ends in "...",
// and the row's tip has all of it. Click a row to show that terminal.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, agents, terminals, run } from "herdr";
import { C, unit, root, bevel, statusBar, titleBar, brand, win98Icon } from "../w98.js";
import { TAB_NAMES } from "../desk98/startmenu.js";
import { rowName } from "./name.js";

// [word, fill, icon] of each state. The states that matter are a filled tag (white bold words on the state's
// color), so a glance down the column tells working from finished from waiting; the quiet ones are an icon and gray
// words on the list's white. A tag stands still but for the one that needs you, whose words blink in steps: a fade
// redraws the window on every frame for as long as it lasts, which was most of what the app spent drawing.
const STATE = {
  working: ["Working", "#008000", "hourglass"],
  blocked: ["Needs you", "#c00000", "warn-badge"],
  error: ["Error", "#c00000", "error"],
  done: ["Done", "#000080", "check-badge"],
  idle: ["Idle", null, "idle"],
  shell: ["Shell", null, "prompt"],
  unknown: ["Unknown", null, "idle"],
};
const BLINK = [["Needs you", "Needs you", "Needs you", ""], 350];
const STATUS_W = 80;
const BRANDS = ["claude", "codex"];

const spaceName = (space) => (space.name === "~" ? "Home" : space.name);

function stateOf(pane, agent, terminal) {
  if (/^(error|failed|crashed)$/.test(terminal?.state ?? "")) return "error";
  const state = agent?.status ?? pane.status ?? (pane.program?.shell ? "shell" : "unknown");
  return state in STATE ? state : "unknown";
}

function programIcon(u, program) {
  if (!BRANDS.includes(program?.key) || !program.icon) return win98Icon(u, "dos", 16);
  if (!program.tint) return brand(program.icon, u(16));
  return div().flex_none().w(u(16)).h(u(16)).bg(program.tile ?? C.navy).flex().items_center().justify_center()
    .child(svg(program.icon).w(u(12)).h(u(12)).text_color(program.color ?? C.white));
}

export default class Sessions extends View {
  render() {
    const u = unit(), groups = this.read(), all = groups.flatMap((g) => g.rows);
    const list = v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scroll().py(u(1))
      .children(groups.flatMap(({ space, rows }) => [this.folder(u, space, rows.length), ...rows.map((row, i) => this.row(u, row, i === rows.length - 1))]));
    // Details view: a header button over each column, as in a Win98 list.
    const column = (label) => bevel(u, "raised", div().px(u(4)).child(label), { pad: 0, bg: C.face });
    const head = h_flex().flex_none().h(u(17)).child(column("Name").flex_1().min_w(0)).child(column("Status").flex_none().w(u(STATUS_W)));
    const body = v_flex().size_full().gap(u(1))
      .child(titleBar(u, { id: "sessions-title", title: "Sessions", icon: win98Icon(u, "folder", 16) }))
      .child(bevel(u, "field", v_flex().size_full().child(head).child(list), { pad: 0, bg: C.white }).flex_1().min_h(0))
      .child(statusBar(u, [`${all.length} session${all.length === 1 ? "" : "s"}`, [this.summary(all), STATUS_W + 2]]));
    return root(u, v_flex().size_full().bg(C.face).p(u(2)).child(bevel(u, "window", body, { pad: 1, bg: C.face }).flex_1().min_h(0)));
  }

  // Every space with its rows, in the order Herdr has them.
  read() {
    const all = panes().filter((p) => p.terminal);
    const agentAt = new Map(agents().map((a) => [a.address, a])), terminalAt = new Map(terminals().map((t) => [t.address, t]));
    return spaces().map((space) => ({
      space,
      rows: space.tabs.flatMap((tab) => all.filter((p) => p.tab === tab.id).map((pane) => ({
        space, tab, pane,
        ...rowName(pane, tab, TAB_NAMES),
        state: stateOf(pane, agentAt.get(pane.terminal), terminalAt.get(pane.terminal)),
      }))),
    }));
  }

  // What matters most, for the status bar.
  summary(rows) {
    const count = (...states) => rows.filter((r) => states.includes(r.state)).length;
    const waiting = count("blocked", "error"), working = count("working"), done = count("done");
    if (waiting) return `${waiting} need${waiting === 1 ? "s" : ""} you`;
    return working ? `${working} working` : done ? `${done} done` : "All idle";
  }

  folder(u, space, count) {
    return h_flex().id(`ses-sp-${space.id}`).h(u(18)).px(u(3)).gap(u(4)).items_center()
      .on_click(() => run("space.select", { id: space.id }))
      .child(win98Icon(u, space.active ? "folder-open" : "folder", 16))
      .child(div().flex_1().min_w(0).truncate().when(space.active, (el) => el.font_weight(700)).child(`${spaceName(space)} (${count})`));
  }

  row(u, { space, tab, pane, name, task, state }, last) {
    const selected = space.active && tab.active && pane.focused;
    // The tip has the whole name, and whose work it is when the name is the work.
    const who = task && pane.program?.name ? ` - ${pane.program.name}` : "";
    const go = () => {
      run("space.select", { id: space.id });
      run("tab.select", { id: tab.id });
      run("pane.focus", { pane: pane.pane });
    };
    return h_flex().id(`ses-${pane.pane}`).h(u(18)).items_center()
      .tooltip(`${name}${who} - ${STATE[state][0]} - ${space.name} \\ ${tab.name}${pane.cwd ? ` (${pane.cwd})` : ""}`)
      .on_click(go)
      .child(this.treeLines(u, last))
      .child(h_flex().flex_1().min_w(0).h(u(16)).gap(u(3)).items_center()
        .child(programIcon(u, pane.program))
        // The name in a box of the room left beside the icon: cut there, it ends in "..." on its one line.
        .child(h_flex().flex_1().min_w(0).child(div().flex_none().max_w_full().truncate().px(u(2)).bg(selected ? C.navy : "#00000000").text_color(selected ? C.white : C.text).child(name))))
      .child(this.tag(u, state));
  }

  // A dotted trunk under the folder icon and a dotted branch to the row; the last row ends the trunk.
  treeLines(u, last) {
    const dots = () => div().flex_none().border_color(C.shadow).border_dashed();
    const trunk = dots().w(0).border_l(u(1)).absolute().left(u(10)).top(0);
    return div().relative().flex_none().w(u(18)).h_full()
      .child(last ? trunk.h(u(9)) : trunk.h_full())
      .child(dots().h(0).border_t(u(1)).absolute().left(u(11)).top(u(9)).w(u(7)));
  }

  tag(u, state) {
    const [word, fill, icon] = STATE[state], quiet = !fill;
    const picture = quiet ? image(`mods/herdr-desk/sessions/icons/${icon}.svg`).flex_none().w(u(16)).h(u(16)) : win98Icon(u, icon, 16);
    const words = div().flex_1().min_w(0).truncate().text_color(quiet ? C.dim : C.white).when(!quiet, (el) => el.font_weight(700));
    return div().flex_none().w(u(STATUS_W)).h_full().py(u(1)).pr(u(1))
      .child(h_flex().size_full().pl(u(1)).gap(u(2)).items_center().when(!quiet, (el) => el.bg(fill))
        .child(picture)
        .child(state === "blocked" ? words.frames(...BLINK) : words.child(word)));
  }
}
