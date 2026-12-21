// What the New Agent dialog decides, apart from drawing it: which folders it offers, and the command that starts
// the agent. Nothing here touches Herdr.

/** "~/x" and "~" to full paths; other text as typed, without spaces around it or slashes at the end. */
export function expand(typed, home) {
  let p = String(typed ?? "").trim();
  if (p === "~") p = home || p;
  else if (p.startsWith("~/") && home) p = home.replace(/\/+$/, "") + p.slice(1);
  // "/a//b", "/a/./b" and "/a/b/" are one folder: Herdr and git are given one spelling of it.
  if (p.startsWith("/")) p = p.replace(/\/(\.?\/)+/g, "/").replace(/\/\.$/, "/");
  if (p.length > 1) p = p.replace(/\/+$/, "") || "/";
  return p;
}

/** A path as people read it: the home folder as "~". */
export function tilde(path, home) {
  const h = (home || "").replace(/\/+$/, "");
  if (!h || !path) return path ?? "";
  return path === h ? "~" : path.startsWith(h + "/") ? "~" + path.slice(h.length) : path;
}

const leaf = (p) => (p === "/" ? "/" : String(p).split("/").filter(Boolean).pop() ?? p);

/**
 * The folders offered, most likely first and each once: the one asked for (a folder row, a worktree), the focused
 * terminal's, then every space's own folder on the same machine. `[{ path, label, from }]`; `from` says why it is listed.
 */
export function folders({ asked, focused, spaces, on, home }) {
  const out = [], seen = new Set();
  const add = (path, from) => {
    const p = expand(path, home);
    if (!p || !p.startsWith("/") || seen.has(p)) return;
    seen.add(p);
    out.push({ path: p, label: leaf(p) === leaf(home ?? "") && p === expand("~", home) ? "Home" : leaf(p), from });
  };
  add(asked, "asked");
  add(focused, "focused terminal");
  for (const s of spaces ?? []) if ((s.machine ?? null) === (on ?? null)) add(s.folder, s.name === "~" ? "Home" : s.name || "space");
  if (!on) add(home, "home");
  return out;
}

/**
 * The command that starts the agent: `{ command, args }` for Herdr's `tab.new` or `space.new`.
 * `form`: agent `{ name, run }`, folder (a full path), task (the first message, may be empty), place ("tab" or
 * "space"), space (the id of the space a new tab goes to), name (the new space's name, may be empty), background,
 * on (the machine, null for this computer).
 * Throws an Error that says what is missing.
 */
export function launch(form) {
  const a = form.agent;
  if (!a?.run?.length) throw new Error("Choose an agent.");
  const folder = String(form.folder ?? "");
  if (!folder.startsWith("/")) throw new Error("Give the folder as a full path (or one that starts with ~).");
  const typed = String(form.task ?? "").replace(/\r\n?/g, "\n").trim();
  // A first message that begins with "-" would be read as an option by the agent's command line.
  const task = typed.startsWith("-") ? ` ${typed}` : typed;
  const args = { folder, argv: [...a.run] };
  if (task) args.task = task;
  if (form.background) args.focus = false;
  if (form.place === "space") {
    const name = String(form.name ?? "").trim();
    if (name) args.name = name;
    args.tab = a.name;
    args.machine = form.on ?? "";
    return { command: "space.new", args };
  }
  args.name = a.name;
  if (form.space) args.space = form.space;
  return { command: "tab.new", args };
}

/** One line that says what Start will do, for the dialog's foot. `words`: what the skin calls a tab and a space. */
export function summary(form, spaceName, home, words = { tab: "tab", space: "space" }) {
  const a = form.agent?.name ?? "an agent", where = tilde(form.folder, home) || "?";
  const place = form.place === "space" ? (String(form.name ?? "").trim() ? `a new ${words.space} "${String(form.name).trim()}"` : `a new ${words.space}`) : `a new ${words.tab} in ${spaceName || `this ${words.space}`}`;
  return `${a} in ${where}, ${place}${form.background ? ", in the background" : ""}`;
}

/**
 * Every start the form asks for, in order: `[{ agent, tree, command, args, wait }]`.
 * `form` as for `launch`, with agents (one or more) in place of agent, and worktree: null, or `{ trees }` where
 * `trees[agent.key]` is `{ branch, path }`, the checkout that agent gets (made before it starts).
 * Several agents: each gets a tab; only the first may take the view. As a new space without worktrees they share
 * one space: the first makes it, the others wait for it (`wait`: args.space is filled in when it is there).
 * With worktrees each agent is in its own folder, so as spaces each gets its own.
 */
export function jobs(form) {
  const list = (form.agents ?? []).filter((a) => a?.run?.length);
  if (!list.length) throw new Error("Choose an agent.");
  const trees = form.worktree?.trees ?? null, name = String(form.name ?? "").trim();
  return list.map((agent, i) => {
    const tree = trees ? trees[agent.key] ?? null : null;
    if (trees && !tree?.path) throw new Error(`There is no worktree planned for ${agent.name}.`);
    const one = { ...form, agent, folder: tree ? tree.path : form.folder, background: form.background || i > 0 };
    if (form.place === "space" && !tree && i > 0) {
      const job = launch({ ...one, place: "tab", space: null });
      return { agent, tree: null, ...job, wait: true };
    }
    if (form.place === "space" && tree) one.name = name && (list.length > 1 || form.several) ? `${name} (${agent.name})` : name;
    return { agent, tree, ...launch(one), wait: false };
  });
}

const names = (list) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

/** One line that says what Start will do with all the agents picked. */
export function summaryAll(form, spaceName, home, words = { tab: "tab", space: "space" }) {
  const list = (form.agents ?? []).map((a) => a.name), n = list.length;
  if (n <= 1 && !form.worktree) return summary({ ...form, agent: form.agents?.[0] }, spaceName, home, words);
  const typed = String(form.name ?? "").trim();
  const where = form.worktree ? (n > 1 ? "each in a new worktree" : "in a new worktree") : `in ${tilde(form.folder, home) || "?"}`;
  let place;
  if (form.place === "space") place = form.worktree && n > 1 ? `a new ${words.space} each` : `${n > 1 ? "together in " : ""}a new ${words.space}${typed ? ` "${typed}"` : ""}`;
  else place = `${n > 1 ? `a new ${words.tab} each` : `a new ${words.tab}`} in ${spaceName || `this ${words.space}`}`;
  return `${names(list)} ${where}, ${place}${form.background ? ", in the background" : ""}`;
}

/** At this share of the 5-hour limit an agent is likely to stop before it is done. */
export const NEAR_LIMIT = 90;

/**
 * How much of its 5-hour limit an agent kind has used, from the usage collector's report (`collect --format v1`):
 * `{ used, resetIn, stale }`, or null when the report says nothing sure about that kind. With several accounts
 * of one kind the one in use counts, and of those the fullest.
 */
export function usageOf(report, key) {
  const rows = [];
  for (const p of report?.providers ?? []) {
    if (p.family !== key || (p.status !== "ok" && p.status !== "stale")) continue;
    const w = (p.windows ?? []).find((x) => x.tag === "5h" || x.windowMinutes === 300);
    if (!w || typeof w.usedPercentage !== "number") continue;
    rows.push({ used: w.usedPercentage, resetIn: w.resetIn || "", stale: p.status === "stale", inUse: Boolean(p.inUse) });
  }
  if (!rows.length) return null;
  const pool = rows.some((r) => r.inUse) ? rows.filter((r) => r.inUse) : rows;
  const { used, resetIn, stale } = pool.sort((a, b) => b.used - a.used)[0];
  return { used, resetIn, stale };
}

/** What the dialog says about the picked agents' limits: `[{ text, warn }]`, the ones near the limit first. */
export function usageLines(report, agents) {
  const out = [];
  for (const a of agents ?? []) {
    const u = usageOf(report, a.key);
    if (!u) continue;
    const warn = u.used >= NEAR_LIMIT && !u.stale;
    const tail = `${u.resetIn ? `, resets in ${u.resetIn}` : ""}${u.stale ? ", as last seen" : ""}`;
    out.push({ warn, text: warn ? `${a.name} has used ${Math.round(u.used)}% of its 5-hour limit${tail}: it may stop before it is done.` : `${a.name}: ${Math.round(u.used)}% of the 5-hour limit used${tail}.` });
  }
  return out.sort((x, y) => Number(y.warn) - Number(x.warn));
}
