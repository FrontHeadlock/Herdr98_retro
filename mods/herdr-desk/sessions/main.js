// Sessions: every space as a folder, and under it one row per pane that has a real terminal (mods such as the
// Viewer or Notepad never show here). agents() and terminals() are matched by terminal address. A row shows the
// tab's own name when someone named it, else the program's; Claude Code and Codex get their brand icons, others DOS.
// Click a row to show that terminal.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { spaces, panes, agents, terminals, run } from "herdr";
import { C, unit, root, bevel, statusBar, titleBar, brand, win98Icon } from "../w98.js";

// word, fill, icon, live. Agent states that matter are a filled tag (white bold text on the state's color), so a
// glance down the column tells working from finished from waiting; the quiet states are an icon and dark gray text
// on the list's white. A working tag stands still; one that needs you blinks its words, in steps (LIVE). Not a
// fade: a fade redraws the window on every frame of the screen for as long as an agent works, which was most of
// what the app spent drawing.
const STATE = {
  working: ["Working", "#008000", "win:hourglass", true],
  blocked: ["Needs you", "#c00000", "win:warn-badge", true],
  error: ["Error", "#c00000", "win:error", false],
  done: ["Done", "#000080", "win:check-badge", false],
  idle: ["Idle", null, "idle", false],
  shell: ["Shell", null, "prompt", false],
  unknown: ["Unknown", null, "idle", false],
};
const LIVE = { blocked: [["Needs you", "Needs you", "Needs you", ""], 350] };
const STATUS_W = 80;
const BRAND = new Set(["claude", "codex"]);

function kind(p, a, t) {
  if (/^(error|failed|crashed)$/.test(String(t?.state ?? ""))) return "error";
  const s = a?.status ?? p.status;
  if (s) return s;
  if (p.program?.shell) return "shell";
  return "unknown";
}
function glyph(u, program) {
  if (!program || !BRAND.has(program.key) || !program.icon) return win98Icon(u, "dos", 16);
  if (program.tint)
    return div()
      .flex_none()
      .w(u(16))
      .h(u(16))
      .bg(program.tile ?? C.navy)
      .flex()
      .items_center()
      .justify_center()
      .child(
        svg(program.icon)
          .w(u(12))
          .h(u(12))
          .text_color(program.color ?? C.white),
      );
  return brand(program.icon, u(16));
}

export default class SpaceSessions extends View {
  render() {
    const u = unit(),
      all = panes(),
      byAgent = new Map(agents().map((a) => [a.address, a])),
      byTerm = new Map(terminals().map((t) => [t.address, t]));
    const list = v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scroll().py(u(1));
    let n = 0;
    const tally = {};
    for (const sp of spaces()) {
      const rows = [];
      for (const tab of sp.tabs)
        for (const p of all.filter((p) => p.tab === tab.id && p.terminal)) {
          const a = byAgent.get(p.terminal),
            t = byTerm.get(p.terminal),
            k = kind(p, a, t),
            [word, color, ico, live] = STATE[k] ?? STATE.unknown;
          const name = p.name || (tab.named ? tab.name : null) || p.program?.name || p.title || "Terminal",
            sel = sp.active && tab.active && p.focused;
          tally[k] = (tally[k] ?? 0) + 1;
          rows.push({
            k: `ses-${p.pane}`,
            sel,
            name,
            color,
            word,
            ico,
            live,
            state: k,
            program: p.program,
            tip: `${name} - ${word} - ${sp.name} \\ ${tab.name}${p.cwd ? ` (${p.cwd})` : ""}`,
            go: () => {
              run("space.select", { id: sp.id });
              run("tab.select", { id: tab.id });
              run("pane.focus", { pane: p.pane });
            },
          });
        }
      n += rows.length;
      list.child(
        h_flex()
          .id(`ses-sp-${sp.id}`)
          .h(u(18))
          .px(u(3))
          .gap(u(4))
          .items_center()
          .on_click(() => run("space.select", { id: sp.id }))
          .child(win98Icon(u, sp.active ? "folder-open" : "folder", 16))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .when(sp.active, (el) => el.font_weight(700))
              .child(`${sp.name === "~" ? "Home" : sp.name} (${rows.length})`),
          ),
      );
      // Tree lines: a dotted trunk under the folder icon and a dotted branch to each row; the last row ends the trunk.
      const dots = (vertical) =>
        div()
          .flex_none()
          .border_color(C.shadow)
          .border_dashed()
          .map((el) => (vertical ? el.w(0).border_l(u(1)) : el.h(0).border_t(u(1))));
      rows.forEach((r, i) => {
        const last = i === rows.length - 1;
        const ico = r.ico.startsWith("win:")
          ? win98Icon(u, r.ico.slice(4), 16)
          : image(`mods/herdr-desk/sessions/icons/${r.ico}.svg`).flex_none().w(u(16)).h(u(16));
        const status = div()
          .flex_none()
          .w(u(STATUS_W))
          .h_full()
          .py(u(1))
          .pr(u(1))
          .child(
            h_flex()
              .size_full()
              .pl(u(1))
              .gap(u(2))
              .items_center()
              .when(Boolean(r.color), (el) => el.bg(r.color))
              .child(ico)
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_color(r.color ? C.white : "#404040")
                  .when(Boolean(r.color), (el) => el.font_weight(700))
                  .map((el) => (r.live && LIVE[r.state] ? el.frames(...LIVE[r.state]) : el.child(r.word))),
              ),
          );
        list.child(
          h_flex()
            .id(r.k)
            .h(u(18))
            .items_center()
            .tooltip(r.tip)
            .on_click(r.go)
            .child(
              div()
                .relative()
                .flex_none()
                .w(u(18))
                .h_full()
                .child(
                  dots(true)
                    .absolute()
                    .left(u(10))
                    .top(0)
                    .map((el) => (last ? el.h(u(9)) : el.h_full())),
                )
                .child(dots(false).absolute().left(u(11)).top(u(9)).w(u(7))),
            )
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .h(u(16))
                .gap(u(3))
                .items_center()
                .child(glyph(u, r.program))
                .child(
                  div()
                    .flex_none()
                    .max_w_full()
                    .truncate()
                    .px(u(2))
                    .bg(r.sel ? C.navy : "#00000000")
                    .text_color(r.sel ? C.white : C.text)
                    .child(r.name),
                ),
            )
            .child(status),
        );
      });
    }
    // Details view: a header button over each column, as in a Win98 list.
    const head = h_flex()
      .flex_none()
      .h(u(17))
      .child(
        bevel(u, "raised", div().px(u(4)).child("Name"), { pad: 0, bg: C.face })
          .flex_1()
          .min_w(0),
      )
      .child(
        bevel(u, "raised", div().px(u(4)).child("Status"), { pad: 0, bg: C.face })
          .flex_none()
          .w(u(STATUS_W)),
      );
    const busy = tally.working ?? 0,
      need = (tally.blocked ?? 0) + (tally.error ?? 0),
      done = tally.done ?? 0;
    const sum = need ? `${need} need${need === 1 ? "s" : ""} you` : busy ? `${busy} working` : done ? `${done} done` : "All idle";
    const body = v_flex()
      .size_full()
      .gap(u(1))
      .child(titleBar(u, { id: "sessions-title", title: "Sessions", icon: win98Icon(u, "folder", 16) }))
      .child(bevel(u, "field", v_flex().size_full().child(head).child(list), { pad: 0, bg: C.white }).flex_1().min_h(0))
      .child(statusBar(u, [`${n} session${n === 1 ? "" : "s"}`, [sum, STATUS_W + 2]]));
    return root(
      u,
      v_flex()
        .size_full()
        .bg(C.face)
        .p(u(2))
        .child(bevel(u, "window", body, { pad: 1, bg: C.face }).flex_1().min_h(0)),
    );
  }
}
