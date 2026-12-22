// Cmd+B, as tmux has it: a strip above the taskbar that lists the keys, and the next key acts on the focused
// terminal (split, move, zoom, close) or on the tabs. The taskbar opens it (showPrefix); it is the role prefix.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { focused, checking, panes, run, settings, openOverlay, closeOverlay } from "herdr";
import { C, unit, root, openDialog } from "../base/kit.js";
import { findBlock } from "../w98.js";

const TASKBAR_H = 28; // the layout's taskbar block, layout px
const WAIT_MS = 3000;
const ARROWS = ["left", "right", "up", "down"];
const MODIFIER_KEYS = ["shift", "alt", "control", "platform", "cmd", "function", "capslock"];
// [key, what it does]: two rows in a narrow window, one row otherwise.
const HELP = [
  [["%", "Split right"], ['"', "Split down"], ["Arrows", "Move"], ["z", "Zoom"]],
  [["x", "Close"], ["c", "New tab"], ["n", "Next tab"], ["p", "Previous tab"], ["Esc", "Cancel"]],
];

/** Opens the strip, centred just above the taskbar; two lines when the window is narrow. view: the window's size, window px. */
export function showPrefix(view) {
  if (!view) return;
  const u = unit(), zoom = Number(settings()?.zoom) || 1, w = view.width / zoom, h = view.height / zoom;
  const width = Math.min(w - u(8), u(760)), compact = width < u(660), height = u(compact ? 48 : 26);
  const f = focused();
  openOverlay({
    mod: "herdr-desk", kind: "popup", frame: "none", width, height,
    at: { x: Math.max(0, (w - width) / 2), y: Math.max(0, h - TASKBAR_H - height - u(4)) },
    props: { part: "desk98", role: "prefix", pane: f?.pane, tab: f?.tab, compact },
  });
}

/** The key a keystroke stands for: "%", '"', an arrow, a letter, or "" for a chord. */
function keyOf({ key, key_char, modifiers: m = {} }) {
  if (m.control || m.alt || m.platform) return "";
  if (ARROWS.includes(key) || key === "escape") return key;
  if (m.shift && key === "5") return "%";
  if (m.shift && (key === "'" || key === "quote")) return '"';
  // A letter by the key itself, not by what it types: with the Korean input source on, z types "ㅋ".
  if (/^[a-z]$/.test(key)) return m.shift ? "" : key;
  return key_char || key;
}

// Acts only on the pane the strip was opened for, and only while it is still the focused terminal of the shown tab
// and the terminals (the block main) are on screen: a key never lands on another tab or a hidden pane.
function act(key, { pane, tab }) {
  const f = focused();
  if (!f || f.tab !== tab) return;
  if (key === "c") return run("tab.new", {});
  if (key === "n") return run("tab.next", {});
  if (key === "p") return run("tab.prev", {});
  const terminal = panes().find((x) => x.pane === pane && x.tab === f.tab && x.terminal), main = findBlock("main");
  if (!terminal || f.pane !== pane || f.shown || !main || main.hidden) return;
  if (key === "%") return run("pane.split", { pane, direction: "right" });
  if (key === '"') return run("pane.split", { pane, direction: "down" });
  if (key === "z") return run("pane.zoom", { pane });
  if (ARROWS.includes(key)) return run("pane.go", { direction: key });
  if (key !== "x") return;
  openDialog("confirm", {
    title: "Close Terminal",
    icon: "warning",
    text: `Are you sure you want to close this terminal?\nIts programs will be ended.\n\n${String(terminal.name || terminal.title || pane).slice(0, 60)}`,
    buttons: [{ label: "&Yes", act: { run: ["pane.close", { pane }] } }, { label: "&No", default: true }],
  });
}

export default class Prefix {
  init(props, cx) {
    this.props = props;
    if (checking()) return;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.until = Date.now() + WAIT_MS;
    cx.timer.after(WAIT_MS, () => this.finish());
  }

  // One key, or none in time: the strip closes, and the key acts.
  finish(e) {
    if (this.done) return;
    this.done = true;
    closeOverlay(this.props.overlay);
    if (e && Date.now() < this.until) act(keyOf(e), this.props);
  }

  render() {
    const u = unit(), { compact } = this.props;
    const line = (items) => h_flex().flex_none().gap(u(12)).items_center().children(items.map(([key, what]) =>
      h_flex().flex_none().gap(u(4)).items_center().child(div().font_weight(700).child(key)).child(div().child(what))));
    const help = compact
      ? v_flex().gap(u(3)).child(line(HELP[0])).child(line(HELP[1]))
      : h_flex().gap(u(12)).items_center().child(line(HELP[0])).child(div().w(u(1)).h(u(14)).bg(C.shadow)).child(line(HELP[1]));
    const strip = h_flex().id("prefix-help").w_full().h(u(compact ? 48 : 26)).items_center().bg(C.face).border(u(1)).border_color(C.dark).gap(u(10)).px(u(5))
      .when(Boolean(this.handle), (el) => el.track_focus(this.handle).on_key_down((e, c) => {
        c.stop_propagation();
        if (!e.is_held && !MODIFIER_KEYS.includes(e.key)) this.finish(e);
      }));
    return root(u, strip.child(div().flex_none().bg(C.navy).text_color(C.white).px(u(6)).py(u(1)).child("Cmd+B")).child(help));
  }
}
