// The taskbar: Start, Quick Launch, the shown space's tabs as windows (the shown one pressed in; click it to
// minimize = settle), the open games and Notepad, and the tray: agents, the speaker, the clock. From Herdr's win98
// mod, with Notepad added.
// As the one block that is always shown it also does what the layout as a whole needs: it opens and closes the
// games' and Notepad's windows, shows the Markdown viewer (document.js, syncDocument), plays the startup sound or
// the boot screen, and takes the layout's commands, "herdr-desk.<command>" in keys.json or `herdr-app do`
// (command() below).

import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, spaces, panes, agents, run, shared, setShared, nextCommand, exec, settings, openOverlay, closeOverlay } from "herdr";
import {
  C, BADGE, DAYS, MONTHS, unit, root, bevel, button, etch, grip, icon, programIcon, sfx, apps, setApp, label, own,
  fitLayout, openMenu, openDialog, dither, perform,
} from "../base/kit.js";
import { closeTree } from "../base/menu.js";
import { openAgent } from "../w98.js";
import { syncDocument } from "./document.js";
import { showPrefix } from "./prefix.js";
import { startItems, NOTEPAD, AGENTS, DOS } from "./startmenu.js";
import * as dialogs from "./dialogs.js";

const NOTES = "desk98.notepad"; // shared: "open", "min" or null
const HALF_HOUR = 30 * 60 * 1000;

const GAMES = { mines: "Mines", sol: "Solitaire" };

const activeSpace = () => spaces().find((s) => s.active);

/** The program a tab's button shows: the focused pane's, else an agent's, else the first. */
function programOf(tab) {
  const mine = panes().filter((p) => p.tab === tab.id);
  return (mine.find((p) => p.focused) ?? mine.find((p) => p.program?.agent) ?? mine[0])?.program;
}

const clock = (d) => `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() >= 12 ? "PM" : "AM"}`;
const longDate = (d) => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;

/** Seconds since the Herdr app started (exec's parent), or null where ps can't say. */
async function appAge() {
  try {
    const r = await exec("sh", ["-c", 'ps -o etime= -p "$PPID"']);
    const m = r.stdout.trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
    if (!m) return null;
    const [days, hours, minutes, seconds] = m.slice(1).map((x) => Number(x) || 0);
    return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
  } catch {
    return null;
  }
}

// The four arrangements, cmd-alt-1..4: only the outer columns change, never the active tab or its panes.
// 1: both columns · 2: tools only (Explorer picked) · 3: sessions only · 4: neither.
function showScreen(n) {
  for (const [id, visible] of [["space-rail", n === 1 || n === 3], ["space-tools", n <= 2]]) run(visible ? "layout.show" : "layout.hide", { id });
  if (n === 2) run("layout.select", { stack: "panel-body", child: "explorer" });
}

export default class Taskbar {
  init(_p, cx) {
    this.now = new Date();
    this.installed = []; // the AGENTS that are
    this.windows = {}; // the overlay ids of the games and Notepad, by name
    const tick = (cx) => {
      this.now = new Date();
      cx.notify();
    };
    cx.timer.after(60000 - (Date.now() % 60000) + 50, (cx) => {
      tick(cx);
      cx.timer.every(60000, tick);
    });
    cx.spawn(async (cx) => {
      try {
        const names = AGENTS.map(([command]) => command).join(" ");
        const r = await exec("sh", ["-c", `for c in ${names}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done`]);
        const found = r.stdout.split("\n");
        this.installed = AGENTS.filter(([command]) => found.includes(command));
      } catch { /* no sh: the Start menu lists no agents to start */ }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        try {
          this.command(c);
        } catch (e) {
          console.log(`desk98 taskbar: ${c} failed: ${e}`);
        }
        cx.notify();
      }
    });
    // What was going on when Herdr quit or this mod was reloaded: an open Start menu, an edge of Notepad being dragged.
    for (const key of ["win98.start", "desk98.drag"]) if (shared(key)) setShared(key, null);
    // Herdr just started with this layout on: always boot. Else (a switch to it, a reload of the mod) the
    // half-hour rule below.
    cx.spawn(async () => {
      const age = await appAge();
      this.boot(age !== null && age < 45);
    });
  }

  // Coming into Herdr 98: the boot screen and the welcome (at most every half hour unless forced), else just the
  // chime (not on every reload of the mod). Switched off in Display Properties > Effects (shared "win98.bootscreen"
  // is "off"), coming in shows neither, only the chime. asked: the boot command, which shows them all the same.
  boot(force = false, asked = false) {
    const now = Date.now(), seen = Number(shared("win98.init")) || 0;
    const quiet = !asked && shared("win98.bootscreen") === "off";
    const last = force ? 0 : Number(shared("win98.boot")) || 0;
    setShared("win98.init", now);
    if (!quiet && now - last > HALF_HOUR) {
      setShared("win98.boot", now);
      openOverlay({ mod: "herdr-desk", kind: "dialog", frame: "none", modal: true, width: 1, height: 1, props: { part: "base", role: "dialog", kind: "screen", mode: "boot" } });
    } else if (now - seen > 20 * 1000) sfx("startup");
  }

  /** Runs one of the layout's commands. The ones after ":" name a space (its id) or a folder (a full path). */
  command(c) {
    const space = activeSpace(), tab = space?.tabs.find((t) => t.active);
    const [name, ...rest] = c.split(":"), arg = rest.join(":");
    const dialog = (d) => openDialog(d.kind, d);
    switch (name) {
      case "screen1": case "screen2": case "screen3": case "screen4": return showScreen(Number(name.at(-1)));
      case "prefix": return showPrefix(this.viewport);
      case "start": return this.toggleStart(this.startBounds ?? this.bounds);
      case "new_agent": return this.newAgent(arg);
      case "new_tab": return dialog(dialogs.newTab());
      case "new_space": return dialog(dialogs.newSpace());
      case "rename_tab": return tab && dialog(dialogs.renameTab(tab));
      case "rename_space": return space && dialog(dialogs.renameSpace(space));
      case "close_tab": return tab && dialog(dialogs.closeTab(tab));
      case "close_space": return space && dialog(dialogs.closeSpace(space));
      case "boot": return this.boot(true, true);
      case "small_fonts": return setShared("win98.scale", 1);
      case "large_fonts": return setShared("win98.scale", 2);
      case "notepad": return setShared(NOTES, "open");
      case "mines": case "sol": return setApp(name, "open");
      case "taskman": case "run": case "shutdown": case "logoff": case "about": case "display": case "welcome":
      case "mycomputer": case "network": case "bin": case "datetime": return openDialog(name);
    }
  }

  newAgent(where) {
    const space = spaces().find((s) => s.id === where);
    if (space) openAgent({ folder: space.folder || "~", space: space.id });
    else openAgent(where.startsWith("/") ? { folder: where } : {});
  }

  // The games' and Notepad's windows: one per open (or minimized) one; a minimized one draws nothing. Each comes back
  // where it was dragged last: a game by its key, which Herdr remembers the place of, and Notepad as below.
  syncWindows() {
    const open = { ...apps(), "desk98-notepad": shared(NOTES) };
    const props = { mines: { part: "base", role: "mines" }, sol: { part: "base", role: "sol" }, "desk98-notepad": { part: "desk98", role: "notepad" } };
    // Notepad opens where it was left, which notepad.js keeps: Herdr puts a window with a key back where it was
    // dropped whatever `at` says, and cannot move an open one. So Notepad is closed and opened again when it asks
    // (desk98.move, its id): from the corner of Herdr's window while its left or top edge is dragged (desk98.drag),
    // with the room to grow into, then where it ended up. Herdr opens a window wherever `at` says, so a place outside
    // Herdr's window is brought back to where its title bar can be reached.
    const kept = shared("desk98.place"), view = this.viewport;
    const inside = (at, room) => Math.max(0, Math.min(at, room - 120));
    const place = shared("desk98.drag") ? { x: 0, y: 0 } : kept && view ? { x: inside(kept.x, view.width), y: inside(kept.y, view.height) } : kept;
    const asks = shared("desk98.move");
    if (asks && asks === this.windows["desk98-notepad"]) {
      setShared("desk98.move", null);
      closeOverlay(asks);
      delete this.windows["desk98-notepad"];
    }
    for (const key of Object.keys(props)) {
      const notepad = key === "desk98-notepad";
      if (open[key] && !this.windows[key]) {
        if (notepad) setShared("desk98.window", null); // whose it was does not count while this one opens
        this.windows[key] = openOverlay({ mod: "herdr-desk", kind: "window", frame: "none", props: props[key], ...(notepad && place ? { at: place } : { key }) });
        if (notepad) setShared("desk98.window", this.windows[key]); // any other Notepad closes itself (notepad.js)
      } else if (!open[key] && this.windows[key]) {
        closeOverlay(this.windows[key]);
        delete this.windows[key];
      }
    }
  }

  // Over the Start button, or where the taskbar is when it was never pressed.
  toggleStart(bounds) {
    const open = shared("win98.start");
    if (open) {
      closeTree(open);
      return setShared("win98.start", null);
    }
    sfx("start");
    setShared("win98.start", openMenu(startItems(this.installed), bounds && { above: bounds }, { start: true }));
  }

  // ---- drawing

  render(cx) {
    const u = unit();
    // Keep the bars whole Win98 pixels when the zoom or the scale changes.
    const size = `${settings()?.zoom} ${shared("win98.scale")}`;
    if (size !== this.size) {
      this.size = size;
      cx.spawn(async () => fitLayout());
    }
    // The window's size, for where the prefix strip goes.
    if (!checking()) this.viewport = window.viewport_size();
    this.syncWindows();
    syncDocument();
    const windows = [
      ...(activeSpace()?.tabs ?? []).map((tab) => this.tabButton(u, tab)),
      ...Object.entries(apps()).filter(([key]) => GAMES[key]).map(([key, state]) => this.gameButton(u, key, state === "open")),
      ...(shared(NOTES) ? [this.notepadButton(u, shared(NOTES) === "open")] : []),
    ];
    const divider = () => div().h(u(20)).child(etch(u, true));
    const bar = v_flex().id("taskbar").size_full().bg(C.face).on_mouse_move((e) => {
      if (e.bounds) this.bounds = { x: e.bounds.x, y: e.bounds.y };
    });
    return root(u, bar)
      .child(div().flex_none().h(u(1)).w_full().bg(C.light))
      .child(div().flex_none().h(u(1)).w_full().bg(C.hi))
      .child(h_flex().flex_1().min_h(0).items_center().px(u(2)).gap(u(2))
        .child(this.startButton(u))
        .child(divider()).child(grip(u))
        .child(this.quickLaunch(u))
        .child(divider()).child(grip(u))
        .child(h_flex().flex_1().min_w(0).gap(u(3)).items_center().children(windows))
        .child(this.tray(u)));
  }

  startButton(u) {
    const face = h_flex().gap(u(3)).items_center().child(icon(u, "start", 16)).child(label("Start", { bold: true }));
    return button(u, "start", face, null, {
      toggled: Boolean(shared("win98.start")),
      pad: [0, 3],
      h: 22,
      onDown: (e) => {
        this.startBounds = e.bounds;
        this.toggleStart(e.bounds);
      },
    }).flex_none();
  }

  quickLaunch(u) {
    const agent = ([command, name, img]) => this.quick(u, command, programIcon(u, { icon: img }), name, { run: ["tab.new", { name, argv: [command] }] });
    return h_flex().flex_none().gap(u(1)).items_center().children([
      this.quick(u, "dos", icon(u, "dos", 16), DOS, { run: ["tab.new", { name: DOS }] }),
      ...this.installed.slice(0, 2).map(agent),
      this.quick(u, "notepad", image(NOTEPAD.img).flex_none().w(u(16)).h(u(16)), "Notepad", NOTEPAD.act),
      this.quick(u, "mines", icon(u, "mines", 16), "Mines", { app: "mines" }),
    ]);
  }

  // Flat until hovered, then a 1 px raised bump (two nested edges).
  quick(u, id, picture, tip, act) {
    const none = "#00000000";
    const inner = div().size_full().flex().items_center().justify_center().border_t(u(1)).border_l(u(1)).border_color(none)
      .hover((s) => s.border_color(C.hi))
      .child(picture);
    return own(div().id(`ql-${id}`).flex_none().w(u(23)).h(u(22)).flex().border_r(u(1)).border_b(u(1)).border_color(none)
      .hover((s) => s.border_color(C.shadow))
      .tooltip(tip)
      .on_click(() => perform(act))
      .child(inner));
  }

  // One window on the taskbar. o: { picture, name, pressed, onClick, menu, tooltip, flash: an agent there waits }.
  windowButton(u, id, { picture, name, pressed, onClick, menu, tooltip, flash = false }) {
    const face = h_flex().relative().flex_1().min_w(0).h_full().items_center().gap(u(3))
      .when(pressed && !flash, (el) => el.child(dither(u)))
      .when(flash, (el) => el.bg(C.select))
      .child(picture)
      .child(div().relative().flex_1().min_w(0).truncate().text_color(flash ? C.selectText : C.text).when(pressed, (el) => el.font_weight(700)).child(name));
    return button(u, id, face, onClick, { toggled: pressed, pad: [0, 3], h: 22, tooltip, onRight: () => openMenu(menu()) })
      .flex_1().min_w(u(40)).max_w(u(160));
  }

  tabButton(u, tab) {
    const { id, name, status, settled } = tab, program = programOf(tab), pressed = tab.active && !settled;
    const flash = status === "blocked"; // said by the button's color, not by a badge
    return this.windowButton(u, `tb-${id}`, {
      name, pressed, flash,
      picture: this.badged(u, programIcon(u, program, 16), flash ? null : status, 3),
      tooltip: `${name}${program ? ` - ${program.name}` : ""}${status ? ` (${status})` : ""}`,
      onClick: () => run(pressed ? "tab.settle" : "tab.select", { id }),
      menu: () => [
        { label: "&Restore", act: { run: ["tab.select", { id }] }, disabled: pressed },
        { label: "Mi&nimize", act: { run: ["tab.settle", { id }] }, disabled: settled },
        { label: "Ma&ximize", act: { run: ["pane.zoom", {}] }, disabled: !tab.active },
        { sep: true },
        { label: "Re&name...", act: { dialog: dialogs.renameTab(tab) } },
        { sep: true },
        { label: "&Close", bold: true, shortcut: "Alt+F4", act: { dialog: dialogs.closeTab(tab) } },
      ],
    });
  }

  gameButton(u, key, open) {
    const { [key]: _closed, ...others } = apps();
    return this.windowButton(u, `tg-${key}`, {
      name: GAMES[key], pressed: open,
      picture: this.badged(u, icon(u, key, 16)),
      onClick: () => setApp(key, open ? "min" : "open"),
      menu: () => [
        { label: "&Restore", act: { app: key }, disabled: open },
        { label: "Mi&nimize", act: { shared: ["win98.apps", { ...apps(), [key]: "min" }] }, disabled: !open },
        { sep: true },
        { label: "&Close", bold: true, act: { shared: ["win98.apps", others] } },
      ],
    });
  }

  notepadButton(u, open) {
    return this.windowButton(u, "tg-notepad", {
      name: "Notepad", pressed: open,
      picture: this.badged(u, image(NOTEPAD.img).flex_none().w(u(16)).h(u(16))),
      onClick: () => setShared(NOTES, open ? "min" : "open"),
      menu: () => [
        { label: "&Restore", act: { shared: [NOTES, "open"] }, disabled: open },
        { label: "Mi&nimize", act: { shared: [NOTES, "min"] }, disabled: !open },
      ],
    });
  }

  // An icon with its agent's state in the corner, `out` px outside it. The badge stands still: a fade would redraw
  // the window on every frame for as long as an agent works.
  badged(u, picture, status, out) {
    const badge = BADGE[status];
    return div().relative().flex_none().child(picture)
      .when(Boolean(badge), (el) => el.child(div().absolute().right(u(-out)).bottom(u(-out)).child(icon(u, badge, 9))));
  }

  tray(u) {
    const mute = shared("win98.mute") === true;
    const icons = agents().slice(0, 10).map((a) =>
      own(this.badged(u, programIcon(u, a.program, 16), a.status, 2).id(`tray-${a.address}`)
        .tooltip(`${a.program?.name ?? a.app ?? "Agent"}: ${a.status} - ${a.space_name} \\ ${a.tab_name}`)
        .on_click(() => run("agent.focus", { terminal: a.address }))));
    const speaker = div().id("tray-speaker").flex_none().tooltip(mute ? "Sounds: off" : "Volume").on_click((_e, cx) => {
      setShared("win98.mute", !mute);
      cx.notify();
    });
    const time = div().id("tray-clock").flex_none().pl(u(4)).pr(u(2)).tooltip(longDate(this.now)).on_click((e) => {
      if (e.click_count >= 2) openDialog("datetime");
    });
    return bevel(u, "well", h_flex().h_full().items_center().gap(u(3)).px(u(2))
      .children(icons)
      .child(own(speaker).child(icon(u, mute ? "speaker-mute" : "speaker", 16)))
      .child(own(time).child(clock(this.now)))).h(u(22)).flex_none();
  }
}
