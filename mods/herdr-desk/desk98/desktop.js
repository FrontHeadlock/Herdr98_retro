// The desktop's icons on the teal: My Computer, the Recycle Bin, every space as a folder (the shown one selected,
// its agents' state as a badge), the games, Network Neighborhood. One click opens (Win98's "single-click to open"
// web style); right-click for a folder's menu, or the desktop's. From Herdr's win98 mod, laid out as a grid.

import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { spaces, run, shared } from "herdr";
import { C, BADGE, unit, root, icon, openMenu, openDialog, setApp, sfx } from "../base/kit.js";
import { closeSpace, newSpace, newTab, renameSpace } from "./dialogs.js";

const LINE = { sep: true };

const desktopMenu = () => [
  { label: "Arrange &Icons", sub: [{ label: "by &Name", disabled: true }, { label: "by &Type", disabled: true }, { label: "&Auto Arrange", checked: true, disabled: true }] },
  { label: "Line &up Icons", disabled: true },
  LINE,
  { label: "&Refresh", act: { run: ["layout.switch", { name: shared("layout") }] } },
  LINE,
  { label: "&Paste", disabled: true },
  { label: "Paste &Shortcut", disabled: true },
  LINE,
  {
    label: "Ne&w",
    sub: [
      { label: "&Space...", icon: "folder", act: { dialog: newSpace() } },
      { label: "&Tab...", icon: "dos", act: { dialog: newTab() } },
      { label: "&Agent...", icon: "dos", act: { run: ["herdr-desk.new_agent", {}] } },
    ],
  },
  LINE,
  { label: "P&roperties", act: { dialog: { kind: "display" } } },
];

const spaceMenu = (s) => [
  { label: "&Open", bold: true, act: { run: ["space.select", { id: s.id }] } },
  { label: "New &Tab...", act: { dialog: newTab(s) } },
  { label: "New &Agent...", act: { run: [`herdr-desk.new_agent:${s.id}`, {}] } },
  LINE,
  { label: "Re&name", act: { dialog: renameSpace(s) } },
  { label: "&Delete", act: { dialog: closeSpace(s) } },
  LINE,
  { label: "P&roperties", act: { dialog: { kind: "message", title: `${s.name} Properties`, icon: "folder", text: properties(s) } } },
];
const properties = (s) => [
  "Type:  Space",
  `Location:  ${s.machine ?? "This computer"}`,
  `Folder:  ${s.folder || "~"}`,
  `Branch:  ${s.branch ?? "(none)"}`,
  `Contains:  ${s.tabs.length} tab(s)`,
  `Status:  ${s.status ?? "idle"}`,
].join("\n");

export default class Desktop {
  // columns: how many icons wide; it wraps to fewer in a narrow rail.
  init({ columns }) {
    this.columns = Math.max(1, Number(columns) || 1);
    this.selected = null;
  }

  render() {
    const u = unit();
    const items = [
      this.item(u, "computer", "computer", "My Computer", { open: () => openDialog("mycomputer") }),
      this.item(u, "bin", "bin", "Recycle Bin", { open: () => openDialog("bin") }),
      ...spaces().map((s) => this.space(u, s)),
      this.item(u, "mines", "mines", "Mines", { open: () => setApp("mines", "open") }),
      this.item(u, "sol", "sol", "Solitaire", { open: () => setApp("sol", "open") }),
      this.item(u, "net", "network", "Network Neighborhood", { open: () => openDialog("network") }),
    ];
    const grid = div().id("desktop").size_full().flex().flex_row().flex_wrap().items_start().content_start().pt(u(6)).pl(u(4)).overflow_y_scroll()
      .on_mouse_down("left", (_e, cx) => {
        this.selected = null;
        cx.notify();
      })
      .on_mouse_down("right", () => {
        sfx("menu");
        openMenu(desktopMenu());
      });
    const cell = () => div().flex_none().flex().justify_center();
    return root(u, grid).children(items.map((item) => (this.columns > 1 ? cell().w(u(96)) : cell().w_full()).child(item)));
  }

  space(u, s) {
    return this.item(u, s.id, s.machine ? "netfolder" : s.active ? "folder-open" : "folder", s.name === "~" ? "Home" : s.name, {
      selected: s.active,
      badge: BADGE[s.status],
      open: () => run("space.select", { id: s.id }),
      menu: () => spaceMenu(s),
    });
  }

  // An icon with its name. o: { open, menu, badge, selected: for a space, whether it is the one shown }.
  item(u, key, picture, name, { open, menu, badge, selected = this.selected === key }) {
    const select = (cx) => {
      cx.stop_propagation();
      this.selected = key;
      cx.notify();
    };
    // The badge stands still: the Sessions row blinks, and a fade here would redraw the window on every frame.
    const drawing = div().relative().child(icon(u, picture, 32))
      .when(selected, (el) => el.child(div().absolute().top(0).left(0).size_full().bg("#00008060")))
      .when(Boolean(badge), (el) => el.child(div().absolute().left(u(-2)).bottom(u(-2)).child(icon(u, badge, 16))));
    return v_flex().id(`dk-${key}`).flex_none().w(u(76)).pt(u(4)).pb(u(6)).items_center().gap(u(3))
      .on_mouse_down("left", (_e, cx) => select(cx))
      .on_mouse_down("right", (_e, cx) => {
        select(cx);
        if (menu) openMenu(menu());
      })
      .on_click((_e, cx) => {
        open();
        cx.notify();
      })
      .child(drawing)
      .child(div().max_w(u(74)).px(u(1)).text_center().text_color(C.white).border(u(1)).border_color(selected ? "#ffff00" : "#00000000")
        .when(selected, (el) => el.bg(C.navy))
        .child(name));
  }
}
