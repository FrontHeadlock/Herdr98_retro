// The parts of Herdr's own win98 mod that Herdr98_retro uses as they are. Each copy gets props { role }:
//   menu     a popup menu (the Start menu too)
//   dialog   message boxes, prompts, Run, Shut Down, About, Close Program
//   mines    Mines (a floating window)
//   sol      Solitaire (a floating window)
//   clippy   the Office Assistant (a floating window)

import { View, div } from "gpui-kit";
import { props } from "herdr";
import Menu from "./menu.js";
import Dialog from "./dialog.js";
import Mines from "./mines.js";
import Sol from "./sol.js";
import Clippy from "./clippy.js";

const ROLES = { menu: Menu, dialog: Dialog, mines: Mines, sol: Sol, clippy: Clippy };

export default class Win98 extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const R = ROLES[pr.role];
    this.role = R ? new R() : null;
    this.role?.init?.(pr, cx);
  }

  render(cx) {
    if (!this.role) return div().child(`win98: no role "${props()?.role}"`);
    return this.role.render(cx);
  }
}
