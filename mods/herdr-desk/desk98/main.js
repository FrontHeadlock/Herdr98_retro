// desk98: the Herdr98_retro roles, given by props { role }:
//   taskbar  win98's taskbar plus Notepad and the Markdown Viewer sync (syncDocument)
//   viewer   the Markdown Viewer (the layout's markdown-viewer block)
//   notepad  the global Notepad window the taskbar opens (key desk98-notepad)
//   prefix   the cmd-b prefix popup the taskbar opens (taskbar.js, showPrefix)
//   desktop  win98's desktop icons, and  window  win98's pane title bar: copies, so they draw in this mod's
//            kit.js font (Herdr98 Sans: MS Sans Serif with Hangul)

import { View, div } from "gpui-kit";
import { props } from "herdr";
import Taskbar, { Prefix } from "./taskbar.js";
import Viewer from "./document.js";
import Notepad from "./notepad.js";
import Desktop from "./desktop.js";
import PaneWindow from "./window.js";

const ROLES = { prefix: Prefix, taskbar: Taskbar, viewer: Viewer, notepad: Notepad, desktop: Desktop, window: PaneWindow };

export default class Desk98 extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const R = ROLES[pr.role];
    this.role = R ? new R() : null;
    this.role?.init?.(pr, cx);
  }

  // Herdr is closing this block (a layout switch, a reload, quitting): the role lets go of what it holds.
  // The roles call it cleanup(), since close() is what some of them name their own Close button.
  close(cx) {
    return this.role?.cleanup?.(cx);
  }

  render(cx) {
    if (!this.role) return div().child(`desk98: no role "${props()?.role}"`);
    return this.role.render(cx);
  }
}
