// What the Start menu lists (base's menu role draws it).

import { layout, layouts, spaces } from "herdr";
import { userName } from "../base/kit.js";
import { newSpace } from "./dialogs.js";

// Agents the Start menu offers when installed: [command, name, icon].
export const AGENTS = [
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
export const DOS = "DOS Prompt";
/** The names the Start menu, the taskbar and the New Agent dialog give the tabs they open, not the person. */
export const TAB_NAMES = [DOS, ...AGENTS.map(([, name]) => name)];

export const NOTEPAD = { label: "Notepad", img: "mods/herdr-desk/desk98/paper.svg", act: { shared: ["desk98.notepad", "open"] } };

const run = (label, icon, command, args = {}) => ({ label, icon, act: { run: [command, args] } });
const dialog = (label, icon, kind) => ({ label, icon, act: { dialog: { kind } } });
const folder = (label, icon, items) => ({ label, icon, sub: items.length ? items : [{ label: "(Empty)", disabled: true }] });
const LINE = { sep: true };

/** agents: the installed ones, [command, name, icon]. */
export function startItems(agents) {
  const games = [{ label: "Mines", icon: "mines", act: { app: "mines" } }, { label: "Solitaire", icon: "sol", act: { app: "sol" } }];
  const accessories = [
    folder("Games", "programs", games),
    NOTEPAD,
    { label: "Office Assistant", icon: "clippy", act: { shared: ["win98.clippy", "on"] } },
    dialog("Welcome to Herdr 98", "start", "welcome"),
    run("Command Palette", "find", "app.palette"),
  ];
  const programs = [
    folder("Accessories", "programs", accessories),
    folder("Agents", "programs", agents.map(([command, name, img]) => ({ label: name, img, act: { run: ["tab.new", { name, argv: [command] }] } }))),
    run("New Agent...", "dos", "herdr-desk.new_agent"),
    run(DOS, "dos", "tab.new", { name: DOS }),
    { label: "New Space...", icon: "folder", act: { dialog: newSpace() } },
  ];
  const settings = [
    run("&Control Panel", "control", "app.settings"),
    dialog("&Display...", "display", "display"),
    folder("&Layouts", "programs", layouts().map((name) => ({
      label: name === "win98" ? "Herdr 98" : name,
      radio: name === (layout()?.title || "Herdr98_retro"), // the layout on screen: its title is its file's name
      act: { run: ["layout.switch", { name }] },
    }))),
    dialog("&Taskbar & Start Menu...", "taskbar", "display"),
  ];
  return [
    run("Herdr Update", "update", "app.settings", { section: "updates" }),
    LINE,
    folder("&Programs", "programs", programs),
    folder("&Spaces", "documents", spaces().map((s, i) => run(`${i < 9 ? `&${i + 1} ` : ""}${s.name}`, s.active ? "folder-open" : "folder", "space.select", { id: s.id }))),
    folder("S&ettings", "settings", settings),
    folder("&Find", "find", [run("&Commands...", "find", "app.palette"), dialog("&Agents...", "find", "taskman")]),
    run("&Help", "help", "app.help"),
    dialog("&Run...", "run", "run"),
    LINE,
    dialog(`&Log Off ${userName()}...`, "logoff", "logoff"),
    dialog("Sh&ut Down...", "shutdown", "shutdown"),
  ];
}
