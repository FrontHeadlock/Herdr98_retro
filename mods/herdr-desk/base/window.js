// A pane's title bar (the layout's pane header): the focused pane's is blue,
// the others gray. _ minimizes the tab to the taskbar (settle), [] maximizes
// the pane (zoom), x closes it (a terminal's asks first). Double-click
// maximizes; right-click is the window menu.

import { div } from "gpui-kit";
import { panes, props, run, home } from "herdr";
import { C, unit, root, titleBar, programIcon, icon, dosPath, openMenu, perform } from "./kit.js";
import { closeTerminal } from "../desk98/dialogs.js";

function paneTitle(p) {
  if (!p) return "";
  if (p.mod) return p.title || p.mod;
  const prog = p.program;
  if (!prog || prog.shell) return `DOS Prompt - ${dosPath(p.cwd, home())}`;
  const t = (p.title ?? "").trim();
  return t && t !== prog.name ? `${prog.name} - ${t}` : `${prog.name} - ${dosPath(p.cwd, home())}`;
}

export default class PaneWindow {
  render(_cx) {
    const u = unit();
    const id = props()?.pane;
    const p = panes().find((x) => x.pane === id);
    const active = Boolean(p?.focused);
    const zoomed = Boolean(p?.zoomed);
    // Herdr's pane.close asks only when the whole space goes with the pane. A mod's pane ends no program.
    const close = p?.terminal ? { dialog: closeTerminal(p) } : { run: ["pane.close", { pane: id }] };
    const menu = () =>
      openMenu([
        { label: "&Restore", act: { run: ["pane.zoom", { pane: id }] }, disabled: !zoomed },
        { label: "Mi&nimize", act: { run: ["tab.settle", { id: p?.tab }] } },
        { label: "Ma&ximize", act: { run: ["pane.zoom", { pane: id }] }, disabled: zoomed },
        { sep: true },
        { label: "Split &Right", shortcut: "Cmd+D", act: { run: ["pane.split", { direction: "right", pane: id }] } },
        { label: "Split &Down", shortcut: "Cmd+Shift+D", act: { run: ["pane.split", { direction: "down", pane: id }] } },
        { sep: true },
        { label: "&Close", bold: true, shortcut: "Alt+F4", act: close },
      ]);
    const bar = titleBar(u, {
      id: `pw-${id}`,
      fill: true,
      title: paneTitle(p),
      active,
      icon: p?.mod ? icon(u, "programs", 16) : programIcon(u, p?.program, 16),
      controls: [
        ["min", () => run("tab.settle", { id: p?.tab }), "Minimize"],
        [zoomed ? "restore" : "max", () => run("pane.zoom", { pane: id }), zoomed ? "Restore" : "Maximize"],
        // The second click of a double click asks nothing more.
        ["close", (e) => e.click_count > 1 || perform(close), "Close"],
      ],
      onClick: () => run("pane.focus", { pane: id }),
      onDouble: () => run("pane.zoom", { pane: id }),
      onRight: menu,
    });
    return root(u, div().size_full().flex().flex_col().bg(C.face).pb(u(1))).child(bar);
  }
}
