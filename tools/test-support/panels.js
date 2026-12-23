// Every panel of the layout and every window that opens over it, for the tests that go through all of them.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDefault, flush, LOCAL_JSON } from "./host-harness.js";
import { MODS } from "./sources.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const FOLDER = "/home/user-1/work";

/** The layout file as Herdr reads it, with one tab of the right panel in front. */
export function shippedLayout(tab = "explorer") {
  const layout = JSON.parse(readFileSync(join(root, "layouts/Herdr98_retro.json"), "utf8"));
  (function walk(node) {
    if (node.id === "panel-body") node.active = tab;
    node.children?.forEach(walk);
  })(layout);
  return layout;
}

/** The layout's blocks: { mod, props, id }, id being the block's (a tab's name for those in the right panel). */
export function layoutBlocks() {
  const blocks = [];
  (function walk(node, id) {
    if (!node || typeof node !== "object") return;
    if (node.mod) blocks.push({ mod: node.mod, props: node.props ?? {}, id });
    for (const child of Object.values(node)) walk(child, node.id ?? id);
  })(shippedLayout());
  return blocks;
}

const WINDOWS = [
  ["herdr-desk", { part: "desk98", role: "notepad" }], ["herdr-desk", { part: "desk98", role: "prefix" }],
  ["herdr-desk", { part: "base", role: "mines" }], ["herdr-desk", { part: "base", role: "sol" }],
  ["herdr-desk", { part: "base", role: "dialog", kind: "taskman" }], ["herdr-desk", { part: "base", role: "dialog", kind: "display" }],
  ["herdr-tools", { part: "agent" }],
].map(([mod, props]) => ({ mod, props: { ...props, overlay: "o1" }, id: "explorer" }));

export const panels = () => [...layoutBlocks(), ...WINDOWS];
export const panelName = ({ props }) => [props.part, props.role, props.kind].filter(Boolean).join(" ");

export async function loadMods(host) {
  host.installGlobals();
  return Object.fromEntries(await Promise.all(MODS.map(async (mod) => [mod, await loadDefault(join(root, "mods", mod, "main.js"), host)])));
}

/** A new session on the host: one space with one terminal in it, and an agent when asked. */
export function newSession(host, { tab, agent = false } = {}) {
  host.reset();
  host.installGlobals();
  host.layout = shippedLayout(tab);
  host.spaces = [{ id: "s1", name: "work", active: true, folder: FOLDER, tabs: [{ id: "t1", name: "zsh", active: true, index: 1 }] }];
  host.panes = () => [{ pane: "p1", tab: "t1", space: "s1", cwd: FOLDER, title: "zsh", focused: true }];
  host.focused = { pane: "p1", tab: "t1", cwd: FOLDER };
  const claude = { address: "a1", pane: "p1", tab: "t1", space: "s1", status: "idle", program: { key: "claude", name: "Claude Code" }, tab_name: "zsh", space_name: "work" };
  host.agents = () => (agent ? [claude] : []);
  host.files.set(LOCAL_JSON, JSON.stringify({ binary: "/opt/usagebar", configDir: "/opt/agent-usage" }));
}

/** Opens a panel in the host's session. */
export async function openPanel(host, mods, { mod, props }) {
  host.props = props;
  const view = new mods[mod]();
  view.init(props, host.cx);
  await flush();
  return view;
}
