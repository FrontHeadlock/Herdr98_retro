// The parts the confirm dialogs share (commit.js, remote.js): the window with its title bar, the question with its
// icon, a labelled fact, a list of commits, what git said when it refused, and the two buttons.

import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { C, mac, root, bevel, button, field, titleBar, control, win98Icon } from "../w98.js";

/** The dialog's window in the skin's style. `onClose` is the title bar's close box. */
export const frame = (u, title, onClose, body) => root(u, bevel(u, "window",
  v_flex().child(titleBar(u, { id: "gdl-title", title, right: control(u, "gdl-x", "close", onClose, "Cancel") })).child(body), { pad: mac() ? 0 : 2, bg: C.face }));

/** The question, bold, beside the skin's icon, with a grey line under it. */
export const headline = (u, title, sub) => h_flex().flex_none().gap(u(10)).items_center()
  .child(mac() ? image("mods/mac7/icons/caution.png").flex_none().w(u(32)).h(u(32)) : win98Icon(u, "question", 32))
  .child(v_flex().flex_1().min_w(0).gap(u(2)).child(div().font_weight(700).child(title)).child(div().text_color(C.gray).child(sub ?? "")));

export const fact = (u, label, value) => h_flex().flex_none().gap(u(4))
  .child(div().flex_none().w(u(52)).text_color(C.gray).child(label))
  .child(div().flex_1().min_w(0).truncate().child(value));

/** Commits, newest first, as "abc1234 subject" rows in a sunken list; `count` may be more than are listed. */
export function commitList(u, id, commits, count, empty) {
  const list = v_flex().id(id).flex_1().min_h(0).overflow_y_scrollbar();
  if (!commits.length) list.child(div().p(u(4)).text_color(C.gray).child(empty ?? ""));
  commits.forEach((c) => list.child(h_flex().flex_none().h(u(16)).px(u(3)).gap(u(5)).items_center()
    .child(div().flex_none().text_color(C.gray).child(c.sha.slice(0, 7)))
    .child(div().flex_1().min_w(0).truncate().child(c.subject))));
  if (count > commits.length) list.child(div().flex_none().px(u(3)).py(u(2)).text_color(C.gray).child(`... and ${count - commits.length} more`));
  return field(u, list, { pad: [1, 1] }).flex_none().h(u(Math.min(8, Math.max(2, commits.length + (count > commits.length ? 1 : 0))) * 16 + 4));
}

/** What git (or a hook, or the remote) said when it refused, in a box that scrolls. */
export const errorBox = (u, id, text) => field(u, div().id(id).size_full().overflow_y_scrollbar().p(u(3)).text_color(C.warn).child(text), { pad: [1, 1] }).flex_none().h(u(64));

/** A line of plain or warning text. */
export const line = (u, text, warn) => div().flex_none().text_color(warn ? C.warn : C.text).child(text);

/** The hint on the left, then the action and Cancel (Close when there is nothing to do). */
export const buttons = (u, hint, ok, cancel) => h_flex().flex_none().gap(u(6)).items_center()
  .child(div().flex_1().min_w(0).truncate().text_color(C.gray).child(hint))
  .child(button(u, "gdl-ok", ok.label, ok.onClick, { w: 76, h: 23, bold: true, disabled: ok.disabled }).flex_none())
  .child(button(u, "gdl-cancel", cancel.label, cancel.onClick, { w: 76, h: 23, disabled: cancel.disabled }).flex_none());
