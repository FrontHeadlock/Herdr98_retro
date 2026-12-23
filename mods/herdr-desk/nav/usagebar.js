// How the mods run usagebar, the collector behind the usage numbers: where it is, its command line, and the open
// panes it is told about. Pure, so `node --test` can run it (usagebar.test.mjs).
// The tab row (herdr-desk/nav) has a copy, since mods cannot import from each other (tools/shared-copies.mjs).

/** The person's own file, in Herdr's home, that says where usagebar is. The repository has none. */
export const LOCAL_JSON = "mods/herdr-tools/usage/local.json";

/**
 * Where usagebar and its config folder are: the defaults, or what local.json (its text, or null) says instead.
 * Both reach exec() as written, the binary after /usr/bin/env, where a word with "=" is a variable and one that
 * starts with "-" an option. So only a full path is taken (for the binary, one without "=").
 * Returns { paths, refused: [the keys whose value was not taken] }. Other keys of local.json pass through.
 */
export function usagebarPaths(home, localText) {
  const paths = { binary: `${home}/.local/bin/usagebar`, configDir: `${home}/.config/agent-usage` }, refused = [];
  let local = null;
  try { local = JSON.parse(localText ?? "{}"); } catch { /* not JSON: the defaults */ }
  if (!local || typeof local !== "object" || Array.isArray(local)) return { paths, refused };
  const fullPath = (v) => typeof v === "string" && v.startsWith("/") && !/[\x00-\x1f]/.test(v);
  for (const [key, value] of Object.entries(local)) {
    const taken = key === "binary" ? fullPath(value) && !value.includes("=") : key !== "configDir" || fullPath(value);
    if (taken) paths[key] = value; else refused.push(key);
  }
  return { paths, refused };
}

/** The program and arguments that run usagebar. exec() takes no environment, so /usr/bin/env sets it. */
export const usagebarCommand = (paths, args) => ["/usr/bin/env", [`HERDR_PLUGIN_CONFIG_DIR=${paths.configDir}`, paths.binary, ...args]];

// Herdr's program keys that differ from usagebar's agent ids.
const AGENT_IDS = new Map([["antigravity", "agy"], ["cursor-agent", "cursor"]]);

/** The open agent panes, in the shape `--panes` takes. `agents` and `panes`: Herdr's agents() and panes(). */
export function openPanes(agents, panes) {
  const byPane = new Map(panes.map((p) => [p.pane, p]));
  return agents.map((a) => {
    const key = a.program?.key ?? a.app ?? "";
    // The pane share names a pane by its tab (or space and tab number when the tab is unnamed); usagebar adds the
    // short terminal address only to tell two panes of one tab apart.
    const label = /^\d+$/.test(a.tab_name ?? "") ? `${a.space_name} ${a.tab_name}` : a.tab_name || a.space_name;
    return { paneId: a.address, agent: AGENT_IDS.get(key) ?? key, label, cwd: byPane.get(a.pane)?.cwd ?? null };
  }).filter((p) => p.agent);
}
