// Herdr98_retro's taskbar: the shipped win98 taskbar plus Notepad (quick launch, Start menu, a window button,
// its global window) and syncDocument, which shows/hides main and markdown-viewer for the active tab.
// It also takes two layout keys (keys.json, layout:Herdr98_retro):
//   herdr-desk.screen1..4  cmd-alt-1..4: which outer columns show (space-rail, space-tools); the tab is left alone
//   herdr-desk.prefix      cmd-b: a tmux-style prefix popup (role prefix) at the bottom; the next key acts on
//                      the focused terminal pane (split, move, zoom, close, tabs). See "Screen commands".
//
// The taskbar: Start, Quick Launch, the shown space's tabs as windows (the
// shown one pressed in; click it to minimize = settle), open games, and the
// tray: agents, the speaker, the clock. It also owns the layout's key
// commands ("herdr-desk.<command>" in keys.json) and plays the startup sound.

import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { focused, layout, checking, spaces, panes, agents, run, shared, setShared, nextCommand, exec, layouts, home, settings, openOverlay, closeOverlay } from "herdr";
import {
  C, ASSETS, unit, root, bevel, button, etch, grip, icon, programIcon, sfx, apps, setApp, label, own,
  fitLayout, openMenu, openDialog, openAgent, dither, perform,
} from "./kit.js";
import { syncDocument } from "./document.js";

const NOTEPAD = "desk98.notepad";
const notepadIcon = (u) => image("mods/herdr-desk/desk98/paper.svg").flex_none().w(u(16)).h(u(16));
const openNotepad = () => setShared(NOTEPAD, "open");

// Agents the Start menu offers when installed: [command, name, icon].
const AGENTS = [
  ["claude", "Claude Code", "icons/claude.svg"],
  ["codex", "Codex", "icons/codex.svg"],
  ["pi", "Pi", "icons/pi.svg"],
  ["opencode", "OpenCode", "icons/opencode.svg"],
  ["amp", "Amp", "icons/amp.svg"],
  ["gemini", "Gemini", "icons/gemini.svg"],
  ["agent", "Cursor", "icons/cursor.svg"],
  ["copilot", "Copilot", "icons/copilot.svg"],
  ["grok", "Grok", "icons/grok.svg"],
  ["kimi", "Kimi", "icons/kimi.svg"],
  ["crush", "Crush", "icons/crush.svg"],
];

const GAMES = { mines: ["Mines", "mines"], sol: ["Solitaire", "sol"] };

function lead(all, tab) {
  const mine = all.filter((p) => p.tab === tab);
  return mine.find((p) => p.focused) ?? mine.find((p) => p.program?.agent) ?? mine[0];
}

function clock(d) {
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const pm = h >= 12;
  h = h % 12 || 12;
  return `${h}:${m} ${pm ? "PM" : "AM"}`;
}

function longDate(d) {
  return d.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

/** Seconds since the Herdr app started (exec's parent), or null where ps can't say. */
async function appAge() {
  try {
    const r = await exec("sh", ["-c", 'ps -o etime= -p "$PPID"']);
    const m = r.stdout.trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
    if (!m) return null;
    const [, d, h, mi, s] = m.map((x) => Number(x) || 0);
    return ((d * 24 + h) * 60 + mi) * 60 + s;
  } catch {
    return null;
  }
}

export function userName() {
  const h = home() ?? "";
  const n = h.split(/[\\/]/).filter(Boolean).pop() ?? "User";
  return n.charAt(0).toUpperCase() + n.slice(1);
}

export default class Taskbar {
  init(_p, cx) {
    this.now = new Date();
    this.installed = [];
    this.zoom = null;
    this.scale = null;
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
        const names = AGENTS.map((a) => a[0]).join(" ");
        const r = await exec("sh", ["-c", `for c in ${names}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done`]);
        this.installed = r.stdout.split("\n").filter(Boolean);
      } catch { /* no sh: the Start menu lists no agents to start */ }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        try {
          this.command(c);
        } catch (e) {
          console.log(`win98 taskbar: ${c} failed: ${e}`);
        }
        cx.notify();
      }
    });
    if (shared("win98.start")) setShared("win98.start", null);
    // Herdr just started with this layout on: always boot. Else (a switch to
    // it, a reload of the mod) the half-hour rule below.
    cx.spawn(async () => {
      const age = await appAge();
      this.boot(age !== null && age < 45);
    });
  }

  // Coming into Herdr 98: the boot screen and the welcome (at most every half
  // hour unless forced), else just the chime (not on every reload of the mod).
  // Herdr98_retro: switched off in Display Properties > Effects (shared "win98.bootscreen" is "off"), coming in
  // shows neither, only the chime. asked: the boot command (herdr-desk.boot), which shows them all the same.
  boot(force = false, asked = false) {
    const now = Date.now();
    const quiet = !asked && shared("win98.bootscreen") === "off";
    const last = force ? 0 : Number(shared("win98.boot")) || 0;
    const seen = Number(shared("win98.init")) || 0;
    setShared("win98.init", now);
    if (!quiet && now - last > 30 * 60 * 1000) {
      setShared("win98.boot", now);
      openOverlay({ mod: "herdr-desk", kind: "dialog", frame: "none", modal: true, width: 1, height: 1, props: { part: "base", role: "dialog", kind: "screen", mode: "boot" } });
    } else if (now - seen > 20 * 1000) sfx("startup");
  }

  space() {
    return spaces().find((s) => s.active);
  }

  command(c) {
    if (/^screen[1-4]$/.test(c)) return showScreen(Number(c.slice(-1)));
    if (c === "prefix") return showPrefix(this.viewport);
    const s = this.space();
    const tab = s?.tabs.find((t) => t.active);
    // New Agent, optionally for one space (its folder, and a tab in it) or for a folder given as a full path.
    if (c === "new_agent" || c.startsWith("new_agent:")) {
      const arg = c.slice(10), sp = spaces().find((x) => x.id === arg);
      return openAgent(sp ? { folder: sp.folder || "~", space: sp.id } : arg.startsWith("/") ? { folder: arg } : {});
    }
    switch (c) {
      case "start":
        return this.toggleStart(this.startBounds ?? (this.screen ? { x: this.screen.x, y: this.screen.y } : null));
      case "new_tab":
        return openDialog("prompt", { title: "New Tab", text: "Type a name for the new tab:", icon: "dos", command: { name: "tab.new", args: {} } });
      case "new_space":
        return openDialog("prompt", { title: "New Space", text: "Type a name for the new space:", icon: "folder", machines: true, command: { name: "space.new", args: {} } });
      case "rename_tab":
        if (tab) openDialog("prompt", { title: "Rename", text: "Type a new name for this tab:", icon: "rename", value: tab.name, command: { name: "tab.rename", args: { id: tab.id } } });
        return;
      case "rename_space":
        if (s) openDialog("prompt", { title: "Rename", text: "Type a new name for this space:", icon: "folder", value: s.name, command: { name: "space.rename", args: { id: s.id } } });
        return;
      case "close_tab":
        if (tab) openDialog("confirm", closeTabAsk(s, tab));
        return;
      case "close_space":
        if (s) openDialog("confirm", closeSpaceAsk(s));
        return;
      case "taskman":
        return openDialog("taskman", {});
      case "run":
        return openDialog("run", {});
      case "shutdown":
        return openDialog("shutdown", {});
      case "about":
        return openDialog("about", {});
      case "display":
        return openDialog("display", {});
      case "welcome":
        return openDialog("welcome", {});
      case "boot":
        return this.boot(true, true);
      case "small_fonts":
        return setShared("win98.scale", 1);
      case "large_fonts":
        return setShared("win98.scale", 2);
      case "notepad":
        return openNotepad();
      case "mines":
      case "sol":
        return setApp(c, "open");
      case "mycomputer":
      case "network":
      case "bin":
      case "datetime":
      case "logoff":
        return openDialog(c, {});
    }
  }

  // ---- the games' windows: one per open (or minimized) game, by key, so each
  // comes back where it was dragged last; a minimized game draws nothing.

  syncNotepad() {
    const state = shared(NOTEPAD);
    if (state && !this.notepad) {
      this.notepad = openOverlay({ mod: "herdr-desk", kind: "window", frame: "none", key: "desk98-notepad", props: { part: "desk98", role: "notepad" } });
    } else if (!state && this.notepad) {
      closeOverlay(this.notepad);
      this.notepad = null;
    }
  }

  notepadButton(u, state) {
    const open = state === "open";
    const face = h_flex().relative().flex_1().min_w(0).h_full().items_center().gap(u(3))
      .when(open, (el) => el.child(dither(u)))
      .child(div().relative().child(notepadIcon(u)))
      .child(div().relative().flex_1().min_w(0).truncate().when(open, (el) => el.font_weight(700)).child("Notepad"));
    return button(u, "tg-notepad", face, () => setShared(NOTEPAD, open ? "min" : "open"), {
      toggled: open,
      pad: [0, 3],
      h: 22,
      onRight: () =>
        openMenu([
          { label: "&Restore", act: { shared: [NOTEPAD, "open"] }, disabled: open },
          { label: "Mi&nimize", act: { shared: [NOTEPAD, "min"] }, disabled: !open },
        ]),
    }).flex_1().min_w(u(40)).max_w(u(160));
  }

  syncGames() {
    this.wins ??= {};
    const open = apps();
    for (const k of Object.keys(GAMES)) {
      if (open[k] && !this.wins[k]) {
        const id = openOverlay({ mod: "herdr-desk", kind: "window", frame: "none", key: k, props: { part: "base", role: k } });
        this.wins[k] = id;
      } else if (!open[k] && this.wins[k]) {
        closeOverlay(this.wins[k]);
        delete this.wins[k];
      }
    }
  }

  // ---- the Start menu

  startItems() {
    const s = this.space();
    const agentItems = AGENTS.filter((a) => this.installed.includes(a[0])).map(([cmd, name, ico]) => ({
      label: name,
      img: ico,
      act: { run: ["tab.new", { name, argv: [cmd] }] },
    }));
    const spaceItems = spaces().map((p, i) => ({
      label: `${i < 9 ? `&${i + 1} ` : ""}${p.name}`,
      icon: p.active ? "folder-open" : "folder",
      act: { run: ["space.select", { id: p.id }] },
    }));
    const layoutItems = layouts().map((name) => ({
      label: name === "win98" ? "Herdr 98" : name,
      // The layout on screen: its title is its file's name.
      radio: name === (layout()?.title || "Herdr98_retro"),
      act: { run: ["layout.switch", { name }] },
    }));
    return [
      { label: "Herdr Update", icon: "update", act: { run: ["app.settings", { section: "updates" }] } },
      { sep: true },
      {
        label: "&Programs",
        icon: "programs",
        sub: [
          {
            label: "Accessories",
            icon: "programs",
            sub: [
              { label: "Games", icon: "programs", sub: [
                { label: "Mines", icon: "mines", act: { app: "mines" } },
                { label: "Solitaire", icon: "sol", act: { app: "sol" } },
              ] },
              { label: "Notepad", img: "mods/herdr-desk/desk98/paper.svg", act: { shared: [NOTEPAD, "open"] } },
              { label: "Office Assistant", icon: "clippy", act: { shared: ["win98.clippy", "on"] } },
              { label: "Welcome to Herdr 98", icon: "start", act: { dialog: { kind: "welcome" } } },
              { label: "Command Palette", icon: "find", act: { run: ["app.palette", {}] } },
            ],
          },
          { label: "Agents", icon: "programs", sub: agentItems.length ? agentItems : [{ label: "(Empty)", disabled: true }] },
          { label: "New Agent...", icon: "dos", act: { run: ["herdr-desk.new_agent", {}] } },
          { label: "DOS Prompt", icon: "dos", act: { run: ["tab.new", { name: "DOS Prompt" }] } },
          { label: "New Space...", icon: "folder", act: { dialog: { kind: "prompt", title: "New Space", text: "Type a name for the new space:", icon: "folder", machines: true, command: { name: "space.new", args: {} } } } },
        ],
      },
      { label: "&Spaces", icon: "documents", sub: spaceItems.length ? spaceItems : [{ label: "(Empty)", disabled: true }] },
      {
        label: "S&ettings",
        icon: "settings",
        sub: [
          { label: "&Control Panel", icon: "control", act: { run: ["app.settings", {}] } },
          { label: "&Display...", icon: "display", act: { dialog: { kind: "display" } } },
          { label: "&Layouts", icon: "programs", sub: layoutItems },
          { label: "&Taskbar & Start Menu...", icon: "taskbar", act: { dialog: { kind: "display" } } },
        ],
      },
      {
        label: "&Find",
        icon: "find",
        sub: [
          { label: "&Commands...", icon: "find", act: { run: ["app.palette", {}] } },
          { label: "&Agents...", icon: "find", act: { dialog: { kind: "taskman" } } },
        ],
      },
      { label: "&Help", icon: "help", act: { run: ["app.help", {}] } },
      { label: "&Run...", icon: "run", act: { dialog: { kind: "run" } } },
      { sep: true },
      { label: `&Log Off ${userName()}...`, icon: "logoff", act: { dialog: { kind: "logoff" } } },
      { label: "Sh&ut Down...", icon: "shutdown", act: { dialog: { kind: "shutdown" } } },
    ];
  }

  toggleStart(bounds) {
    if (shared("win98.start")) {
      setShared("win98.start", null);
      return;
    }
    sfx("start");
    const id = openMenu(this.startItems(), bounds ? { above: bounds } : undefined, { start: true });
    setShared("win98.start", id);
  }

  // ---- render

  tabButton(u, t, all) {
    const p = lead(all, t.id);
    const flash = t.status === "blocked";
    const pressed = t.active && !t.settled;
    const fg = flash ? C.selectText : C.text;
    const badge = t.status === "working" ? "hourglass" : t.status === "done" ? "check-badge" : null;
    const face = h_flex()
      .relative()
      .flex_1()
      .min_w(0)
      .h_full()
      .items_center()
      .gap(u(3))
      .when(pressed && !flash, (el) => el.child(dither(u)))
      .when(flash, (el) => el.bg(C.select))
      .child(
        div()
          .relative()
          .flex_none()
          .child(programIcon(u, p?.program, 16))
          .when(Boolean(badge), (el) =>
            el.child(
              div()
                .absolute()
                .right(u(-3))
                .bottom(u(-3))
                // Still: a fade here redraws the window on every frame for as long as an agent works.
                .child(icon(u, badge, 9)),
            ),
          ),
      )
      .child(div().relative().flex_1().min_w(0).truncate().text_color(fg).when(pressed, (el) => el.font_weight(700)).child(t.name));
    return button(
      u,
      `tb-${t.id}`,
      face,
      () => {
        if (pressed) run("tab.settle", { id: t.id });
        else run("tab.select", { id: t.id });
      },
      {
        toggled: pressed,
        pad: [0, 3],
        h: 22,
        tooltip: `${t.name}${p?.program ? ` - ${p.program.name}` : ""}${t.status ? ` (${t.status})` : ""}`,
        onRight: () =>
          openMenu([
            { label: "&Restore", act: { run: ["tab.select", { id: t.id }] }, disabled: pressed },
            { label: "Mi&nimize", act: { run: ["tab.settle", { id: t.id }] }, disabled: t.settled },
            { label: "Ma&ximize", act: { run: ["pane.zoom", {}] }, disabled: !t.active },
            { sep: true },
            { label: "Re&name...", act: { dialog: { kind: "prompt", title: "Rename", text: "Type a new name for this tab:", icon: "rename", value: t.name, command: { name: "tab.rename", args: { id: t.id } } } } },
            { sep: true },
            { label: "&Close", bold: true, shortcut: "Alt+F4", act: { run: ["tab.close", { id: t.id }] } },
          ]),
      },
    )
      .flex_1()
      .min_w(u(40))
      .max_w(u(160));
  }

  gameButton(u, key, state) {
    const [name, ico] = GAMES[key];
    const open = state === "open";
    const face = h_flex()
      .relative()
      .flex_1()
      .min_w(0)
      .h_full()
      .items_center()
      .gap(u(3))
      .when(open, (el) => el.child(dither(u)))
      .child(div().relative().child(icon(u, ico, 16)))
      .child(div().relative().flex_1().min_w(0).truncate().when(open, (el) => el.font_weight(700)).child(name));
    return button(u, `tg-${key}`, face, () => setApp(key, open ? "min" : "open"), {
      toggled: open,
      pad: [0, 3],
      h: 22,
      onRight: () =>
        openMenu([
          { label: "&Restore", act: { app: key }, disabled: open },
          { label: "Mi&nimize", act: { shared: ["win98.apps", { ...apps(), [key]: "min" }] }, disabled: !open },
          { sep: true },
          { label: "&Close", bold: true, act: { shared: ["win98.apps", Object.fromEntries(Object.entries(apps()).filter(([k]) => k !== key))] } },
        ]),
    })
      .flex_1()
      .min_w(u(40))
      .max_w(u(160));
  }

  quick(u, id, ico, tip, act) {
    // Flat until hovered, then a 1 px raised bump (two nested edges).
    const none = "#00000000";
    const inner = div()
      .size_full()
      .flex()
      .items_center()
      .justify_center()
      .border_t(u(1))
      .border_l(u(1))
      .border_color(none)
      .hover((s) => s.border_color(C.hi))
      .child(typeof ico === "string" ? icon(u, ico, 16) : ico);
    return own(
      div()
        .id(`ql-${id}`)
        .flex_none()
        .w(u(23))
        .h(u(22))
        .flex()
        .border_r(u(1))
        .border_b(u(1))
        .border_color(none)
        .hover((s) => s.border_color(C.shadow))
        .tooltip(tip)
        .on_click(() => perform(act))
        .child(inner),
    );
  }

  tray(u) {
    const list = agents().slice(0, 10);
    const mute = shared("win98.mute") === true;
    const icons = list.map((a) => {
      const badge = a.status === "working" ? "hourglass" : a.status === "blocked" ? "warn-badge" : a.status === "done" ? "check-badge" : null;
      return own(
        div()
          .id(`tray-${a.address}`)
          .relative()
          .flex_none()
          .tooltip(`${a.program?.name ?? a.app ?? "Agent"}: ${a.status} - ${a.space_name} \\ ${a.tab_name}`)
          .on_click(() => run("agent.focus", { terminal: a.address }))
          .child(programIcon(u, a.program, 16))
          .when(Boolean(badge), (el) =>
            el.child(
              div()
                .absolute()
                .right(u(-2))
                .bottom(u(-2))
                .child(icon(u, badge, 9)),
            ),
          ),
      );
    });
    const content = h_flex()
      .h_full()
      .items_center()
      .gap(u(3))
      .px(u(2))
      .children(icons)
      .child(
        own(div().id("tray-speaker").flex_none().tooltip(mute ? "Sounds: off" : "Volume").on_click((_e, cx) => {
          setShared("win98.mute", !mute);
          cx.notify();
        })).child(icon(u, mute ? "speaker-mute" : "speaker", 16)),
      )
      .child(
        own(div().id("tray-clock").flex_none().pl(u(4)).pr(u(2)).tooltip(longDate(this.now)).on_click((e) => {
          if (e.click_count >= 2) openDialog("datetime", {});
        })).child(clock(this.now)),
      );
    return bevel(u, "well", content, { pad: [0, 0] }).h(u(22)).flex_none();
  }

  render(cx) {
    const u = unit();
    // Keep the bars whole Win98 pixels when the zoom or the scale changes.
    const z = settings()?.zoom;
    const sc = shared("win98.scale");
    if (z !== this.zoom || sc !== this.scale) {
      this.zoom = z;
      this.scale = sc;
      cx.spawn(async () => fitLayout());
    }
    // The window's size, for where the prefix popup goes (window px; showPrefix divides by the zoom).
    if (!checking()) this.viewport = window.viewport_size();
    this.syncGames();
    this.syncNotepad();
    syncDocument();
    const s = this.space();
    const all = panes();
    const startOpen = Boolean(shared("win98.start"));
    const tabs = (s?.tabs ?? []).map((t) => this.tabButton(u, t, all));
    const games = Object.entries(apps())
      .filter(([k]) => GAMES[k])
      .map(([k, v]) => this.gameButton(u, k, v));
    const note = shared(NOTEPAD);
    if (note) games.push(this.notepadButton(u, note));

    const start = button(
      u,
      "start",
      h_flex().gap(u(3)).items_center().child(icon(u, "start", 16)).child(label("Start", { bold: true })),
      null,
      {
        toggled: startOpen,
        pad: [0, 3],
        h: 22,
        onDown: (e) => {
          this.startBounds = e.bounds;
          this.toggleStart(e.bounds);
        },
      },
    ).flex_none();

    const ql = [
      this.quick(u, "dos", "dos", "DOS Prompt", { run: ["tab.new", { name: "DOS Prompt" }] }),
      ...AGENTS.filter((a) => this.installed.includes(a[0]))
        .slice(0, 2)
        .map(([cmd, name, ico]) => this.quick(u, cmd, programIcon(u, { icon: ico, tint: false }, 16), name, { run: ["tab.new", { name, argv: [cmd] }] })),
      this.quick(u, "notepad", notepadIcon(u), "Notepad", { shared: [NOTEPAD, "open"] }),
      this.quick(u, "mines", "mines", "Mines", { app: "mines" }),
    ];

    return root(
      u,
      v_flex()
        .id("taskbar")
        .size_full()
        .bg(C.face)
        .on_mouse_move((e) => {
          if (e.bounds) this.screen = e.bounds;
        }),
    )
      .child(div().flex_none().h(u(1)).w_full().bg(C.light))
      .child(div().flex_none().h(u(1)).w_full().bg(C.hi))
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .items_center()
          .px(u(2))
          .gap(u(2))
          .child(start)
          .child(div().h(u(20)).child(etch(u, true)))
          .child(grip(u))
          .child(h_flex().flex_none().gap(u(1)).items_center().children(ql))
          .child(div().h(u(20)).child(etch(u, true)))
          .child(grip(u))
          .child(h_flex().flex_1().min_w(0).gap(u(3)).items_center().children([...tabs, ...games]))
          .child(this.tray(u)),
      );
  }
}

export function closeTabAsk(s, tab) {
  return {
    title: "Close Tab",
    icon: "warning",
    text: `Are you sure you want to close '${tab.name}'?\nIts programs will be ended.`,
    buttons: [
      { label: "&Yes", default: true, act: { run: ["tab.close", { id: tab.id }] } },
      { label: "&No" },
    ],
  };
}

export function closeSpaceAsk(s) {
  return {
    title: "Confirm Folder Delete",
    icon: "warning",
    text: `Are you sure you want to close the space '${s.name}' and all its tabs?\nEvery program in it will be ended.`,
    buttons: [
      { label: "&Yes", default: true, act: { run: ["space.close", { id: s.id, confirmed: true }] } },
      { label: "&No" },
    ],
  };
}

// Screen commands only touch the outer columns, never the active tab or its panes.
// (Ported from the Windows Herdr-win98 build, F2 and F3 of its win98-Layout-Desc.)

/** The layout node with that id, searched through the whole tree, or null. */
function node(n, id) {
  if (!n) return null;
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const f = node(c, id);
    if (f) return f;
  }
  return null;
}

// 1: both columns · 2: tools only (Explorer picked) · 3: sessions only · 4: neither.
function showScreen(n) {
  const visibility = [["space-rail", n === 1 || n === 3], ["space-tools", n <= 2]];
  for (const [id, visible] of visibility) run(visible ? "layout.show" : "layout.hide", { id });
  if (n === 2) run("layout.select", { stack: "panel-body", child: "explorer" });
}

const TASKBAR_H = 28; // the layout's taskbar block, layout px

// The help strip, centred just above the taskbar; two lines when the window is narrow.
function showPrefix(view) {
  if (!view) return;
  const u = unit(), z = Number(settings()?.zoom) || 1;
  const vw = view.width / z, vh = view.height / z;
  const width = Math.min(vw - u(8), u(760));
  const compact = width < u(660);
  const height = u(compact ? 48 : 26);
  const f = focused();
  openOverlay({
    mod: "herdr-desk", kind: "popup", frame: "none", width, height,
    at: { x: Math.max(0, (vw - width) / 2), y: Math.max(0, vh - TASKBAR_H - height - u(4)) },
    props: { part: "desk98", role: "prefix", pane: f?.pane, tab: f?.tab, compact },
  });
}

const MODIFIER_KEYS = ["shift", "alt", "control", "platform", "cmd", "function", "capslock"];

/** The key a prefix keystroke stands for: "%", '"', an arrow, a letter (by the key, whatever the input source), or "" for a chord. */
function prefixKey(e) {
  const m = e.modifiers ?? {};
  if (m.control || m.alt || m.platform) return "";
  const k = e.key;
  if (["left", "right", "up", "down", "escape"].includes(k)) return k;
  if (m.shift && k === "5") return "%";
  if (m.shift && (k === "'" || k === "quote")) return '"';
  // A letter by the key itself, not by what it types: with the Korean input source on, z types "ㅋ".
  if (/^[a-z]$/.test(k)) return m.shift ? "" : k;
  return e.key_char || k;
}

// Acts only on the pane the popup was opened for, and only while it is still the focused terminal of the
// shown tab and the terminal block (main) is on screen: a key never lands on another tab or a hidden pane.
function prefixAction(key, target) {
  const f = focused();
  if (!f || f.tab !== target.tab) return;
  if (key === "c") return run("tab.new", {});
  if (key === "n" || key === "p") return run(key === "n" ? "tab.next" : "tab.prev", {});
  const pane = target.pane;
  const p = panes().find((x) => x.pane === pane && x.tab === f.tab && x.terminal);
  if (!p || f.pane !== pane || f.shown) return;
  const main = node(layout(), "main");
  if (!main || main.hidden) return;
  if (key === "%" || key === '"') return run("pane.split", { pane, direction: key === "%" ? "right" : "down" });
  if (["left", "right", "up", "down"].includes(key)) return run("pane.go", { direction: key });
  if (key === "z") return run("pane.zoom", { pane });
  if (key === "x") {
    openDialog("confirm", {
      title: "Close Terminal",
      icon: "warning",
      text: `Are you sure you want to close this terminal?\nIts programs will be ended.\n\n${String(p.name || p.title || pane).slice(0, 60)}`,
      buttons: [
        { label: "&Yes", act: { run: ["pane.close", { pane }] } },
        { label: "&No", default: true },
      ],
    });
  }
}

/** The prefix popup (role prefix): takes the keyboard, waits 3 s for one key, then closes. */
export class Prefix {
  init(pr, cx) {
    this.target = pr;
    if (checking()) return;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.until = Date.now() + 3000;
    cx.timer.after(3000, () => this.finish());
  }

  finish(e) {
    if (this.done) return;
    this.done = true;
    closeOverlay(this.target.overlay);
    if (e && Date.now() < this.until) prefixAction(prefixKey(e), this.target);
  }

  render() {
    const u = unit(), t = this.target;
    // [key, what it does]: two rows in a narrow window, one row otherwise.
    const rows = [
      [["%", "Split right"], ['"', "Split down"], ["Arrows", "Move"], ["z", "Zoom"]],
      [["x", "Close"], ["c", "New tab"], ["n", "Next tab"], ["p", "Previous tab"], ["Esc", "Cancel"]],
    ];
    const item = ([k, what]) => h_flex().flex_none().gap(u(4)).items_center()
      .child(div().font_weight(700).child(k)).child(div().child(what));
    const line = (items) => h_flex().flex_none().gap(u(12)).items_center().children(items.map(item));
    const help = t.compact
      ? v_flex().gap(u(3)).child(line(rows[0])).child(line(rows[1]))
      : h_flex().gap(u(12)).items_center().child(line(rows[0])).child(div().w(u(1)).h(u(14)).bg(C.shadow)).child(line(rows[1]));
    let el = h_flex().id("prefix-help").w_full().h(u(t.compact ? 48 : 26)).items_center().bg(C.face)
      .border(u(1)).border_color(C.dark).gap(u(10)).px(u(5));
    if (this.handle) {
      el = el.track_focus(this.handle).on_key_down((e, c) => {
        c.stop_propagation();
        if (!e.is_held && !MODIFIER_KEYS.includes(e.key)) this.finish(e);
      });
    }
    return root(u, el
      .child(div().flex_none().bg(C.navy).text_color(C.white).px(u(6)).py(u(1)).child("Cmd+B"))
      .child(help));
  }
}
