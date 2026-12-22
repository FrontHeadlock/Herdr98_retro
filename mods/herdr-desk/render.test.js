// Every part and role of herdr-desk drawn on the test host. tools/test.sh mods/herdr-desk/render.test.js
import { fileURLToPath } from "node:url";
import { renderAll, deskLayout } from "../../tools/test-support/render-all.js";
import { jsonResult } from "../../tools/test-support/host-harness.js";

const README = "/home/user-1/work/README.md";
// One space with one tab and one pane, an agent in it: what the taskbar, the desktop and Sessions list.
function oneTab(host) {
  host.spaces = [{ id: "s1", name: "work", active: true, folder: "/home/user-1/work", tabs: [{ id: "t1", name: "claude", active: true, index: 1 }] }];
  host.panes = () => [{ pane: "p1", tab: "t1", space: "s1", cwd: "/home/user-1/work", title: "claude", focused: true }];
  host.agents = () => [{ address: "a1", pane: "p1", tab: "t1", space: "s1", status: "working", program: { key: "claude", name: "Claude Code" }, tab_name: "claude", space_name: "work" }];
  host.focused = { pane: "p1", tab: "t1", cwd: "/home/user-1/work" };
}
const dialog = (kind, extra = {}) => ({ part: "base", role: "dialog", kind, overlay: "o1", ...extra });

renderAll(fileURLToPath(new URL("./main.js", import.meta.url)), [
  { name: "frame: the window's title bar", props: { part: "frame" }, shows: [/^Herdr98_retro/] },
  { name: "sessions", props: { part: "sessions" }, setup: oneTab, shows: ["Sessions", "Name", "Status", /^work/] },
  { name: "nav: the five tabs of the right panel", props: { part: "nav" }, setup: (h) => { h.layout = deskLayout("desk"); }, shows: ["Explorer", "System", "Skillshare", "Usage", "Git"] },
  { name: "explorer", props: { part: "explorer" }, setup: oneTab, shows: ["Address", "Go"] },
  { name: "system", props: { part: "system" }, setup: (h) => { h.layout = deskLayout("desk"); }, shows: ["This Mac", "Refresh"] },
  { name: "desk98 taskbar", props: { part: "desk98", role: "taskbar" }, setup: oneTab, shows: ["Start", "claude"] },
  {
    name: "desk98 viewer: a Markdown file", props: { part: "desk98", role: "viewer" },
    setup: (h) => { oneTab(h); h.files.set(README, "# Title\n\nSome text."); h.shared.set("desk98.docs", { t1: { path: README, on: null, split: false } }); },
    shows: ["README.md - Markdown Viewer", "Preview", "Source", "# Title\n\nSome text."],
  },
  {
    name: "desk98 notepad: an unsaved memo", props: { part: "desk98", role: "notepad" },
    setup: (h) => { oneTab(h); h.shared.set("desk98.notepad", "open"); h.shared.set("desk98.recovery", { index: 0, wrap: true, tabs: [{ name: "Memo 1", path: "", saved: null, text: "draft" }] }); },
    shows: [/Memo 1/],
  },
  { name: "desk98 desktop", props: { part: "desk98", role: "desktop", columns: 2 }, setup: oneTab, shows: ["My Computer", "Recycle Bin"] },
  { name: "desk98 window: a pane's title bar", props: { part: "desk98", role: "window", pane: "p1" }, setup: oneTab, shows: [/^DOS Prompt - /] },
  { name: "desk98 prefix: the Cmd+B bar", props: { part: "desk98", role: "prefix", overlay: "o1" }, shows: ["Cmd+B", "Split right"] },
  { name: "base taskbar", props: { part: "base", role: "taskbar" }, setup: oneTab, shows: ["Start", "claude"] },
  { name: "base desktop", props: { part: "base", role: "desktop" }, setup: oneTab, shows: ["My Computer", "Recycle Bin"] },
  { name: "base window", props: { part: "base", role: "window", pane: "p1" }, setup: oneTab, shows: [/^DOS Prompt - /] },
  { name: "base menu", props: { part: "base", role: "menu", overlay: "o1", items: [{ label: "Programs", icon: "programs" }, { label: "Run...", icon: "run" }], parents: [] }, shows: ["Programs", "Run..."] },
  { name: "base mines", props: { part: "base", role: "mines" }, setup: (h) => h.shared.set("win98.apps", { mines: "open" }), shows: ["Mines"] },
  { name: "base sol", props: { part: "base", role: "sol" }, setup: (h) => h.shared.set("win98.apps", { sol: "open" }), shows: ["Solitaire", "Score: 0"] },
  {
    name: "base clippy: an agent waits for an answer", props: { part: "base", role: "clippy" },
    setup: (h) => { oneTab(h); const [a] = h.agents(); h.agents = () => [{ ...a, status: "blocked", focused: false }]; h.shared.set("win98.clippy", "on"); },
    shows: ["Would you like help?", "Take me there"],
  },
  { name: "dialog prompt", props: dialog("prompt", { title: "Rename", text: "New name:", value: "x" }), shows: ["Rename", "OK", "Cancel"] },
  { name: "dialog confirm", props: dialog("confirm", { title: "Close", text: "Sure?", buttons: [{ label: "Yes", default: true }, { label: "No" }] }), shows: ["Close", "Sure?"] },
  { name: "dialog message", props: dialog("message", { title: "Note", text: "Done." }), shows: ["Note", "Done.", "OK"] },
  { name: "dialog run", props: dialog("run"), shows: ["Run"] },
  { name: "dialog shutdown", props: dialog("shutdown"), shows: ["Shut Down Herdr"] },
  { name: "dialog about", props: dialog("about"), shows: ["About Herdr 98"] },
  { name: "dialog taskman", props: dialog("taskman"), setup: oneTab, shows: ["Close Program"] },
  { name: "dialog display", props: dialog("display"), shows: ["Display Properties", "Background", "Effects", "Settings"] },
  { name: "dialog mycomputer", props: dialog("mycomputer"), shows: ["My Computer", "Control Panel"] },
  { name: "dialog bin", props: dialog("bin"), shows: ["Recycle Bin"] },
  { name: "dialog network", props: dialog("network"), shows: ["Network Neighborhood"] },
  { name: "dialog welcome", props: dialog("welcome"), shows: ["Welcome to Herdr 98"] },
  { name: "dialog logoff", props: dialog("logoff"), shows: ["Log Off Herdr"] },
  { name: "dialog datetime", props: dialog("datetime"), shows: ["Date/Time Properties"] },
  { name: "dialog screen: shutting down", props: dialog("screen", { mode: "shutdown" }), shows: [/shutting down/] },
]);
