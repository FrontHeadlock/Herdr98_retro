// Agent Usage for herdr-app: the herdr-agent-usage plugin's limits pane as a
// panel in the right column (github.com/senna-lang/herdr-agent-usage, app/).
//
// Herdr98_retro: drawn with Win98 parts (w98.js) as the panel-body child `usage` of the
// space-tools column. Adds Claude's monthly spend
// (`python3 -I ~/.claude/spend/spend.py --json`: a person's own script, so it runs only
// after its Spend option, shown when the script is there, is set to On; a failure only
// hides that card) and a usage history (~/.config/agent-usage/history.json: a sample every minute,
// 48 h detailed, then hourly up to 30 d; saved every 5 minutes and kept under 1 MiB,
// ./history.js) drawn as a 1h/6h/24h/7d/30d trend: % used of the
// window as a line, % used in each slot as bars, and the totals for the last hour, the
// current window and the range. A rise nothing recorded (counted from the window's start)
// is drawn hatched as an estimate (./trend.js).
//
// Data comes from the usagebar binary: `collect --format v1` for the panel
// (its docs/collect-json-v1.md). The usage toasts are polled by the tab row, which
// is always shown (mods/herdr-desk/nav); this panel only holds their Alerts option.
// Collect runs every 15 s while the panel shows and every 60 s while hidden.
// `watchFiles` are exact Claude cache files: the parent folder is watched and
// a change counts only when that file's content changes. `watchDirs` are Codex
// sessions trees. Paths come from local.json next to this file (written by hand:
// see the README), else the defaults below.
// The pure data-to-display logic lives in ./model.js (tested with `node --test`).

import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, appHome, readTextFile, writeTextFile, watchFolder, agents, panes, layout, settings, shared, setShared } from "herdr";
import { C, unit, bevel, button, radio, statusBar, page, win98Icon, hatch, missing } from "../w98.js";
import {
  hostIconSpec, bandColors, fillWidth, windowTagWidth, quotaWindowRows, openPanes, groupAccounts, groupName, accountTitle, hint, percentWord,
  shareLine, accountShareLines, apiWindowParts, apiModelsText, noDataText, metaText, calloutParts, compactName, compactPlaceholder,
  lowCacheText, emptyStateTitle, quotaPolicyTitle, footerText, errorText, missingUsagebar,
  usagebarCommand, checkedPaths, refusedText,
} from "./model.js";
import { RANGES, SLOTS, spanOf, slotLabel, usedPoints, usedBetween, slots as useSlots, line as useLine } from "./trend.js";
import { SAMPLE_MS as HISTORY_SAMPLE_MS, SAVE_MS as HISTORY_SAVE_MS, serialize as historyText } from "./history.js";

const VISIBLE_MS = 15000;
const HIDDEN_EVERY = 4; // ticks: 60 s while hidden
const WATCH_DEBOUNCE_MS = 3000;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function shown() {
  const root = layout(), panel = find(root, "space-tools"), body = find(root, "panel-body");
  return Boolean(panel && !panel.hidden && body?.active === "usage");
}

function parentDir(file) {
  const i = Math.max(String(file).lastIndexOf("/"), String(file).lastIndexOf("\\"));
  return i <= 0 ? String(file) : String(file).slice(0, i);
}
// Every quota bar shows what is USED and its text what is LEFT, whichever way the report counts
// (report.limitPercent "used" or "left"), so the bars read the same for every provider.
function quotaUsed(report, w) {
  const value = Number(w.displayPercent);
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, report?.limitPercent === "used" ? value : 100 - value));
}
function quotaLeft(report, w) {
  return Number.isFinite(Number(w.displayPercent)) ? `${(100 - quotaUsed(report, w)).toFixed(1)}% left` : "--";
}
// A thin meter (1 px frame, white, a solid fill) in place of the blocky Win98 progress bar.
function usageMeter(u, used, o) {
  const pct = Math.max(0, Math.min(100, used));
  return h_flex().flex_1().min_w(0).h(u(o.h)).border(u(1)).border_color(C.gray).bg(C.white)
    .child(div().h_full().w(`${pct.toFixed(1)}%`).bg(o.color ?? C.navy));
}

// The monospace face of the user's terminal, for tags and code.
const monoFont = () => settings().font_family ?? "JetBrains Mono";

// Trend colors: bars a sample saw, bars estimated across a gap nothing recorded, and no record at all.
const EST = "#9c9cd8", NONE = "#e4e4e4", GRID = "#d8d8d8";
const canPaint = () => typeof window !== "undefined" && Boolean(window) && typeof window.paint_path === "function";
const clock = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const pctText = (v) => `${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)}%`;
const SPEND_EVERY_MS = 5 * 60 * 1000;
const spendScript = () => `${home()}/.claude/spend/spend.py`;

export default class AgentUsage extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.report = null; this.error = null; this.missing = null; this.busy = false; this.updatedAt = null;
    this.all = localStorage.getItem("filter") === "all";
    this.compact = localStorage.getItem("view") === "compact";
    // watching: folder key -> { pending: the watchFolder call under way } of the loop that follows it;
    // watchedFiles: parent folder -> its cache files; fingerprints: cache file -> the content last seen.
    this.watching = new Map(); this.watchedFiles = new Map(); this.fingerprints = new Map();
    this.lastWatchRefresh = 0; this.watchTrailing = false; this.watchDeadline = 0;
    this.generation = 0; this.rerun = false; this.tick = 0;
    this.paths = { binary: `${home()}/.local/bin/usagebar`, configDir: `${home()}/.config/agent-usage` };
    this.configNote = ""; // what local.json held that was not taken (model.js, checkedPaths)
    this.range = localStorage.getItem("range") ?? "6h";
    this.graphTag = JSON.parse(localStorage.getItem("graphTag") ?? "{}");
    this.history = null; this.spend = null; this.spendAt = 0; this.spendBusy = false;
    // historyDirty: samples the file does not hold yet; historySavedAt: when it was last written.
    this.historyDirty = false; this.historySavedAt = 0; this.historySaving = null;
    // spendThere: the script exists (the Spend option shows); spendOn: the person said to run it.
    this.spendThere = false; this.spendOn = localStorage.getItem("spend") === "on";
    cx.spawn(async (cx) => {
      try {
        const local = JSON.parse((await readTextFile(`${appHome()}/mods/herdr-tools/usage/local.json`)) ?? "{}");
        const checked = checkedPaths(this.paths, local);
        this.paths = checked.paths; this.configNote = refusedText(checked.refused);
      } catch { /* no local.json, or not JSON: the defaults */ }
      // After the paths are known: the history is in the folder local.json names, not always the default one.
      await this.loadHistory();
      this.loadSpend(cx);
      this.refresh(cx);
    });
    cx.timer.every(VISIBLE_MS, (cx) => {
      this.tick += 1;
      if (shown() || this.tick % HIDDEN_EVERY === 0) this.refresh(cx);
    });
    // No one-shot timer in the host. This tick launches a trailing watch refresh
    // once its debounce deadline has passed, without bypassing the hidden cadence.
    cx.timer.every(WATCH_DEBOUNCE_MS, (cx) => this.pumpWatch(cx));
  }

  usagebar(args) {
    const { command, args: argv } = usagebarCommand(this.paths, args);
    return exec(command, argv);
  }

  // A filter change invalidates a collect. A slow same-selection refresh still
  // publishes, then the single queued rerun runs from finally.
  refresh(cx) {
    const token = this.generation;
    if (this.busy) { this.rerun = true; return; }
    this.busy = true; this.rerun = false;
    const wantAll = this.all;
    const panesArg = JSON.stringify(openPanes(agents(), panes()));
    cx.spawn(async (cx) => {
      let stale = () => token !== this.generation || wantAll !== this.all;
      try {
        const r = await this.usagebar(["collect", "--format", "v1", ...(wantAll ? ["--all"] : []), "--panes", panesArg]);
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `usagebar exited ${r.code}`);
        const report = JSON.parse(r.stdout);
        if (report.version !== 1) throw new Error(`unsupported usagebar report version ${report.version}`);
        if (stale()) return;
        this.report = report; this.error = null; this.missing = null; this.updatedAt = Date.now();
        this.watch(report, cx);
        this.record(report);
        if (Date.now() - this.spendAt >= SPEND_EVERY_MS) this.loadSpend(cx);
      } catch (e) {
        if (stale()) return;
        // Not installed is said as that, in place of the list; anything else is an error in its own words.
        this.missing = missingUsagebar(e?.message ?? e, this.paths.binary, home());
        this.error = this.missing ? null : errorText(e?.message ?? e, this.paths.binary, home());
      } finally {
        this.busy = false;
        if (this.rerun) this.refresh(cx);
        else this.pumpWatch(cx);
        cx.notify();
      }
    });
    cx.notify();
  }

  // Hidden watches wait for the 60 s timer. Visible ones refresh, coalescing
  // while a collect is in flight or inside the debounce window without dropping the last one.
  requestWatchRefresh(cx) {
    if (!shown()) return;
    const now = Date.now();
    // A busy collect holds a watch event to the debounce deadline, so an early finish cannot rerun it.
    if (this.busy || now - this.lastWatchRefresh < WATCH_DEBOUNCE_MS) {
      this.watchTrailing = true;
      this.watchDeadline = this.lastWatchRefresh + WATCH_DEBOUNCE_MS;
      return;
    }
    this.lastWatchRefresh = now;
    this.watchTrailing = false;
    this.refresh(cx);
  }

  pumpWatch(cx) {
    if (!this.watchTrailing || this.busy || !shown() || Date.now() < this.watchDeadline) return;
    this.watchTrailing = false;
    this.lastWatchRefresh = Date.now();
    this.refresh(cx);
  }

  // Parent folders of exact cache files, plus Codex sessions trees: what this report names, and nothing a
  // report before it named. A folder that can't be watched just leaves the timer in charge.
  watch(report, cx) {
    const files = Array.isArray(report?.watchFiles) ? report.watchFiles : [];
    const dirs = Array.isArray(report?.watchDirs) ? report.watchDirs : [];
    const groups = new Map();
    for (const file of files) {
      if (!file) continue;
      const parent = parentDir(file);
      if (!groups.has(parent)) groups.set(parent, new Set());
      groups.get(parent).add(file);
    }
    const wanted = new Set(groups.keys());
    for (const dir of dirs) if (dir && !groups.has(dir)) wanted.add(`dir:${dir}`);
    for (const key of [...this.watching.keys()]) if (!wanted.has(key)) this.unwatch(key);
    for (const file of [...this.fingerprints.keys()]) if (!groups.get(parentDir(file))?.has(file)) this.fingerprints.delete(file);
    this.watchedFiles = groups;
    for (const parent of groups.keys()) this.armFiles(parent, cx);
    for (const dir of dirs) if (dir && !groups.has(dir)) this.armDir(dir, cx);
  }

  // Ends a folder's loop: it is no longer the one in `watching`, and its pending call is cancelled.
  unwatch(key) {
    const entry = this.watching.get(key);
    this.watching.delete(key);
    entry?.pending?.cancel?.();
  }

  // One loop per folder. It ends when the folder is let go (unwatch) and when the watch itself ends: a cancelled
  // or reclaimed watchFolder answers [], which is not a change. Asking again at once would spin (a closed copy
  // gets [] every time), so the loop stops and the next report arms the folder afresh.
  follow(key, dir, cx, onChange, onStart) {
    if (this.watching.has(key)) return;
    const entry = { pending: null };
    this.watching.set(key, entry);
    const mine = () => this.watching.get(key) === entry;
    cx.spawn(async (cx) => {
      try {
        if (onStart) await onStart(cx);
        while (mine()) {
          entry.pending = watchFolder(dir);
          const paths = await entry.pending;
          if (!mine() || (Array.isArray(paths) && !paths.length)) break;
          await onChange(cx);
        }
      } catch { /* the folder can't be watched */ }
      if (mine()) this.watching.delete(key);
    });
  }

  armFiles(parent, cx) {
    const changed = async (cx) => { if (await this.fingerprintsChanged(parent)) this.requestWatchRefresh(cx); };
    this.follow(parent, parent, cx, changed, async (cx) => { await this.seedFingerprints(parent); await changed(cx); });
  }

  armDir(dir, cx) {
    this.follow(`dir:${dir}`, dir, cx, (cx) => this.requestWatchRefresh(cx));
  }

  // The panel's block is going (or the app quits): let every folder go (Herdr cancels a closed copy's pending
  // calls itself; this also keeps the loops from asking again) and save the samples the file lacks.
  close() {
    for (const key of [...this.watching.keys()]) this.unwatch(key);
    return this.saveHistory();
  }

  async seedFingerprints(parent) {
    for (const file of this.watchedFiles.get(parent) ?? []) this.fingerprints.set(file, await readTextFile(file));
  }

  async fingerprintsChanged(parent) {
    let changed = false;
    for (const file of this.watchedFiles.get(parent) ?? []) {
      const next = await readTextFile(file);
      if (next !== this.fingerprints.get(file)) { this.fingerprints.set(file, next); changed = true; }
    }
    return changed;
  }

  setFilter(all, cx) {
    if (this.all === all) return;
    this.all = all; this.generation += 1; localStorage.setItem("filter", all ? "all" : "open");
    this.report = null; this.error = null; this.missing = null;
    cx.notify();
    this.refresh(cx);
  }

  setCompact(compact, cx) {
    this.compact = compact; localStorage.setItem("view", compact ? "compact" : "full"); cx.notify();
  }

  // ---- history: a sample every minute per account window, 48 h detailed, then one per hour up to 30 d.
  // The samples are kept here and the file, which is rewritten whole, is saved every 5 minutes and on close.

  historyPath() { return `${this.paths.configDir}/history.json`; }

  async loadHistory() {
    try {
      const text = await readTextFile(this.historyPath());
      this.historyText = text;
      const h = text ? JSON.parse(text) : null;
      this.history = h && typeof h === "object" && h.series ? h : { version: 1, at: 0, series: {} };
    } catch { this.historyText = null; this.history = { version: 1, at: 0, series: {} }; }
  }

  seriesKey(family, p, tag) { return `${family}|${accountTitle(p)}|${tag}`; }
  // What a quota row is called in the history and on its graph button: the window's whole name ("North 5h").
  // A row under a scope's heading shows only the period ("5h"), which two scopes of one account share.
  seriesTag(row) { return row.window?.tag || row.tag; }

  record(report) {
    const h = this.history, now = Date.now();
    if (!h || now - (h.at ?? 0) < HISTORY_SAMPLE_MS) return;
    let added = false;
    for (const g of groupAccounts(report)) for (const p of g.members) {
      if (p.status === "stale" || p.status === "no-data") continue;
      for (const row of quotaWindowRows(p.windows ?? [])) {
        const w = row.window;
        if (typeof w.displayPercent !== "number") continue;
        const k = this.seriesKey(g.family, p, this.seriesTag(row));
        (h.series[k] ??= []).push([now, w.displayPercent]);
        added = true;
      }
    }
    if (!added) return;
    h.at = now;
    this.historyDirty = true;
    if (now - this.historySavedAt >= HISTORY_SAVE_MS) this.saveHistory();
  }

  // Writes the history when it holds samples the file does not. The text is thinned and kept under the size
  // Herdr can read back (history.js). Another copy may have written since: then that file is read again rather
  // than overwritten, and the samples of the last minutes are let go.
  saveHistory() {
    const h = this.history;
    if (!h || !this.historyDirty || this.historySaving) return this.historySaving;
    const text = historyText(h, Date.now()), expected = this.historyText ?? null;
    this.historyDirty = false; this.historySavedAt = Date.now();
    const saving = writeTextFile(this.historyPath(), text, expected)
      .then(() => { this.historyText = text; }, () => this.loadHistory())
      .then(() => { if (this.historySaving === saving) this.historySaving = null; });
    this.historySaving = saving;
    return saving;
  }

  // ---- Claude's monthly spend (optional)

  // Looks whether the script is there, and runs it only when the person turned Spend on: nobody else's Mac
  // should run a file just because it sits at this path.
  loadSpend(cx) {
    if (this.spendBusy) return;
    this.spendBusy = true; this.spendAt = Date.now();
    const on = this.spendOn;
    cx.spawn(async (cx) => {
      let spend = null;
      try {
        this.spendThere = (await readTextFile(spendScript())) !== null;
        if (on && this.spendThere) {
          const r = await exec("/usr/bin/python3", ["-I", spendScript(), "--json"], { on: null, timeout: 15000 });
          if (r.code === 0) spend = JSON.parse(r.stdout);
        }
      } catch { /* no script, or it failed: no Monthly row */ }
      this.spend = this.spendOn ? spend : null;
      this.spendBusy = false;
      // Switched while this ran: look again with the new choice.
      if (on !== this.spendOn) this.loadSpend(cx);
      cx.notify();
    });
  }

  setSpend(on, cx) {
    if (this.spendOn === on) return;
    this.spendOn = on; localStorage.setItem("spend", on ? "on" : "off");
    if (!on) this.spend = null;
    this.loadSpend(cx);
    cx.notify();
  }

  spendRow(u) {
    const s = this.spend;
    if (!s || typeof s !== "object") return null;
    const num = (...v) => v.map(Number).find((x) => Number.isFinite(x));
    const spent = num(s.spent, s.amount, s.total, s.usd, s.cost), limit = num(s.limit, s.budget, s.monthly_limit, s.cap);
    if (spent === undefined) return null;
    const left = limit > 0 ? Math.min(100, Math.max(0, 100 - (spent / limit) * 100)) : null;
    const d = new Date(), next = new Date(d.getFullYear(), d.getMonth() + 1, 1), ms = next - d;
    const reset = `${Math.floor(ms / 86400000)}d ${Math.floor((ms % 86400000) / 3600000)}h`;
    const money = (x) => `$${x.toFixed(2)}`;
    const off = s.official && typeof s.official === "object" ? s.official : null;
    const note = [limit ? `${money(spent)} / $${limit}` : money(spent),
      off ? `official ${off.at ?? ""} ${Number.isFinite(Number(off.amount)) ? money(Number(off.amount)) : ""}`.trim() : null,
      s.source ?? s.note ?? null].filter(Boolean).join(" · ");
    return v_flex().gap(u(2))
      .child(this.barRow(u, "Monthly", left === null ? 0 : 100 - left, left === null ? money(spent) : `${left.toFixed(1)}% left`, reset, left === null ? C.navy : this.bandColor(left > 50 ? "high" : left > 20 ? "mid" : "low")))
      .child(div().truncate().child(note));
  }

  // ---- Win98 drawing

  bandColor(band) { return { high: C.navy, mid: C.mid, low: C.warn }[band] ?? C.gray; }
  // The same bands as a text color: the fills are too pale to read on the face.
  bandText(band) { return { high: C.navy, mid: C.midText, low: C.warnText }[band] ?? C.dim; }

  barRow(u, tag, fill, text, reset, color) {
    return h_flex().h(u(18)).gap(u(4)).items_center()
      .child(div().w(u(tag === "Monthly" ? 54 : 30)).flex_none().truncate().child(tag))
      .child(h_flex().flex_1().min_w(0).h(u(14)).child(usageMeter(u, fill, { h: 14, color })))
      .child(div().w(u(72)).flex_none().text_right().child(text))
      .child(div().w(u(46)).flex_none().text_right().truncate().child(reset ?? ""));
  }

  hostIcon(u, family, size = 16) {
    const f = hostIconSpec(family);
    return f.tint ? svg(f.icon).w(u(size)).h(u(size)).flex_none().text_color(C.text) : image(f.icon).w(u(size)).h(u(size)).flex_none();
  }

  // The trend of one window: % used as a line (0-100, the current window's start marked), % used per slot as
  // bars (hatched where estimated across a gap), and the totals under it.
  graph(u, g, p, rows) {
    const tags = rows.map((r) => this.seriesTag(r)), id = `${g.family}|${accountTitle(p)}`;
    const tag = tags.includes(this.graphTag[id]) ? this.graphTag[id] : tags[0];
    const w = rows.find((r) => this.seriesTag(r) === tag)?.window ?? {};
    const range = RANGES.some(([k]) => k === this.range) ? this.range : "24h", span = spanOf(range), now = Date.now(), N = SLOTS[range];
    const used = percentWord(this.report) === "used";
    const start = Number.isFinite(w.resetsAt) && Number.isFinite(w.windowMinutes) ? (w.resetsAt - w.windowMinutes * 60) * 1000 : null;
    const pts = usedPoints(this.history?.series?.[this.seriesKey(g.family, p, tag)], used, start != null && start <= now ? start : null);
    const cells = useSlots(pts, now, span, N), drawn = useLine(pts, now, span);
    const peak = Math.max(0, ...cells.map((c) => c.used));
    const max = [2, 5, 10, 20, 50, 100].find((s) => s >= peak) ?? 100;
    const H = 50, B = 30;
    // % used of the window, a line over gray where nothing was recorded.
    const box = div().relative().w_full().h(u(H))
      .child(h_flex().absolute().top(0).left(0).size_full().children(cells.map((c) => div().flex_1().h_full().bg(c.seen ? C.white : NONE))));
    if (canPaint() && drawn.length) {
      const X = (x) => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(2)}%`, Y = (v) => `${(96 - Math.max(0, Math.min(100, v)) * 0.92).toFixed(2)}%`;
      const paint = (path, color) => box.child(window.paint_path(path.build(), color).absolute().top(0).left(0).size_full());
      for (const v of [25, 50, 75]) paint(PathBuilder.stroke(u(1)).dash_array([1, 3]).move_to("0%", Y(v)).line_to("100%", Y(v)), GRID);
      if (start != null && start > now - span) paint(PathBuilder.stroke(u(1)).dash_array([3, 2]).move_to(X((start - now + span) / span), "0%").line_to(X((start - now + span) / span), "100%"), C.gray);
      let solid = PathBuilder.stroke(u(1.5)), dashed = null, prev = null;
      for (const q of drawn) {
        if (!prev) solid = solid.move_to(X(q.x), Y(q.u));
        // A long gap: a rise is bridged with a dashed line (an estimate); a fall (a reset) is left open.
        else if (q.gap) { if (q.u > prev.u) dashed = (dashed ?? PathBuilder.stroke(u(1)).dash_array([2, 2])).move_to(X(prev.x), Y(prev.u)).line_to(X(q.x), Y(q.u)); solid = solid.move_to(X(q.x), Y(q.u)); }
        else solid = solid.line_to(X(q.x), Y(q.u));
        prev = q;
      }
      if (drawn.length === 1) solid = solid.line_to(X(drawn[0].x + 0.01), Y(drawn[0].u));
      paint(solid, C.navy);
      if (dashed) paint(dashed, C.navy);
    }
    // % used in each slot. An estimated bar is hatched (navy lines on white), so it is told from a recorded one
    // by its pattern and not only by a paler color; where the host cannot paint it stays the paler color.
    const est = (el) => (canPaint() ? el.relative().bg(C.white).child(hatch(u, C.navy)) : el.bg(EST));
    const bar = (c) => {
      const b = div().w_full().h(u(c.used > 0 ? Math.max(1, Math.min(B, (c.used / max) * B)) : 0));
      return c.est ? est(b) : b.bg(c.used / max > 0.5 ? C.warn : C.navy);
    };
    const bars = h_flex().h(u(B)).w_full().items_end()
      .children(cells.map((c) => div().flex_1().h_full().flex().flex_col().justify_end().bg(c.seen || c.est ? C.white : NONE)
        .child(bar(c))));
    const set = (t) => (_e, cx) => { this.graphTag = { ...this.graphTag, [id]: t }; localStorage.setItem("graphTag", JSON.stringify(this.graphTag)); cx.notify(); };
    const axis = (a, b, c) => h_flex().justify_between().text_color(C.dim).child(div().child(a)).child(div().child(b)).child(div().child(c));
    const total = usedBetween(pts, now - span, now), hour = usedBetween(pts, now - 3600000, now);
    const inWindow = start != null && start <= now ? usedBetween(pts, start, now) : null;
    const estimated = cells.some((c) => c.est);
    const legend = h_flex().gap(u(8)).text_color(C.dim)
      .children([[C.navy, "recorded"], [EST, "estimated"], [NONE, "no record"]].map(([c, t]) => h_flex().gap(u(3)).items_center()
        .child(c === EST ? est(div().w(u(8)).h(u(8)).flex_none()) : div().w(u(8)).h(u(8)).flex_none().bg(c)).child(div().child(t))));
    return v_flex().gap(u(2)).pt(u(3))
      .child(h_flex().gap(u(3)).items_center()
        .child(div().flex_1().min_w(0).truncate().child(`${tag} window, % used`))
        .children(tags.map((t, i) => button(u, `au-g-${id}-${i}`, t, set(t), { h: 18, pad: [0, 4], toggled: t === tag }).flex_none())))
      .child(bevel(u, "field", box, { pad: [2, 2], bg: C.white }))
      .child(axis(`-${range}`, start != null && start > now - span ? `0-100% · window from ${clock(start)}` : "0-100%", "now"))
      .child(bevel(u, "field", bars, { pad: [2, 2], bg: C.white }))
      .child(axis(`per ${slotLabel(range)}`, `top ${max}%`, `max ${pctText(peak)}`))
      .child(legend)
      .child(div().child(pts.length ? `Used: last 1h ${pctText(hour)}${range === "1h" ? "" : ` · ${range} ${pctText(total)}`}${inWindow != null ? ` · this window ${pctText(inWindow)}` : ""}` : "No history yet"))
      .when(estimated, (el) => el.child(div().text_color(C.dim).child("Hatched bars: the app was not recording; the rise is spread over that time.")));
  }

  card(u, g, gi, now) {
    const grouped = g.members.length > 1, first = g.members[0] ?? {};
    const body = v_flex().gap(u(2))
      .child(h_flex().h(u(18)).gap(u(4)).items_center()
        .child(this.hostIcon(u, g.family))
        .child(div().flex_none().font_weight(700).child(groupName(g)))
        .when(!grouped && Boolean(first.planType), (el) => el.child(div().flex_none().child(`· ${first.planType}`)))
        .child(div().flex_1().min_w(0).text_right().truncate().child(grouped ? `${g.members.length} accounts` : hint(first, home(), this.report?.providers))));
    if (g.family === "claude") { const s = this.spendRow(u); if (s) body.child(s); }
    for (const p of g.members) {
      const stale = p.status === "stale", rows = quotaWindowRows(p.windows ?? []);
      if (grouped) body.child(h_flex().gap(u(4)).pt(u(2)).child(div().font_weight(700).child(accountTitle(p))).when(Boolean(p.planType), (el) => el.child(div().child(`· ${p.planType}`))));
      for (const { window: w, heading, tag } of rows) {
        if (heading) body.child(div().truncate().child(heading));
        body.child(div().when(stale, (el) => el.opacity(0.5)).child(this.barRow(u, tag, quotaUsed(this.report, w), quotaLeft(this.report, w), w.resetIn, this.bandColor(w.band))));
        if (w.runOut?.text) body.child(div().pl(u(34)).text_color(C.warnText).child(`⚠ ${w.runOut.text}`));
      }
      for (const share of accountShareLines(this.report?.providers, p, this.paths.showPaneShare)) body.child(h_flex().gap(u(4)).child(div().flex_none().child(share.tag)).child(div().flex_1().min_w(0).truncate().child(share.text)));
      if (p.currentLoginEmail) body.child(div().child(`Current login: ${p.currentLoginEmail}${(p.windows ?? []).length ? " · not used to match quota" : ""}`));
      if (p.status === "no-data") { body.child(div().child(noDataText(p, home()))); continue; }
      if (p.status === "needs-login" && p.note) body.child(div().text_color(C.warnText).child(calloutParts(p.note).join("")));
      else if (p.note && !stale) body.child(div().child(p.note));
      if (rows.length && !this.compact) body.child(this.graph(u, g, p, rows));
      body.child(div().text_color(stale ? C.midText : C.text).truncate().child(metaText(p, now, home())));
    }
    return bevel(u, "etched", body, { pad: [4, 6], bg: C.face }).id(`au-card-${gi}`);
  }

  compactLine(u, p, g) {
    return h_flex().h(u(18)).gap(u(4)).items_center().px(u(4)).when(p.status === "stale", (el) => el.opacity(0.5))
      .child(this.hostIcon(u, g.family))
      .child(div().flex_1().min_w(0).truncate().child(compactName(p, g)))
      .children((p.windows ?? []).map((w) => h_flex().flex_none().gap(u(2)).child(div().child(w.tag)).child(div().text_color(this.bandText(w.band)).child(quotaLeft(this.report, w)))))
      .when((p.windows ?? []).some((w) => w.runOut?.text), (el) => el.child(div().text_color(C.warnText).child("⚠")))
      .when(!(p.windows ?? []).length, (el) => el.child(div().child(compactPlaceholder(p))));
  }

  apiCard(u, a, i, compact = false) {
    const body = v_flex().gap(u(2)).child(h_flex().gap(u(4)).items_center().child(this.hostIcon(u, a.family)).child(div().font_weight(700).child(a.label ?? "")));
    for (const w of a.windows ?? []) {
      const parts = apiWindowParts(w, a.hasCost);
      body.child(h_flex().gap(u(6)).child(div().w(u(30)).flex_none().child(parts.tag)).child(div().flex_1().min_w(0).truncate().child(parts.tokens)).when(Boolean(parts.cost), (el) => el.child(div().flex_none().child(parts.cost))));
    }
    if (compact) return bevel(u, "etched", body, { pad: [4, 6], bg: C.face }).id(`au-api-${a.backendId ?? i}`);
    const models = apiModelsText(a.models);
    if (models) body.child(h_flex().gap(u(4)).child(div().flex_none().child("models")).child(div().flex_1().min_w(0).truncate().child(models)));
    const share = shareLine(a, this.paths.showPaneShare);
    if (share) body.child(h_flex().gap(u(4)).child(div().flex_none().child(share.tag)).child(div().flex_1().min_w(0).truncate().child(share.text)));
    return bevel(u, "etched", body, { pad: [4, 6], bg: C.face }).id(`au-api-${a.backendId ?? i}`);
  }

  render(cx) {
    const u = unit(), now = Date.now(), groups = groupAccounts(this.report), api = this.report?.apiUsage ?? [];
    const count = groups.reduce((n, g) => n + g.members.length, 0);
    const quotaTitle = count === 0 && api.length > 0 ? quotaPolicyTitle(this.report) : "";
    const hasClaude = groups.some((g) => g.family === "claude");
    const spendOnly = !hasClaude && this.spendRow(u);
    const btn = (id, label, on, fn, o = {}) => button(u, id, label, (_e, cx) => fn(cx), { h: 21, pad: [0, 5], toggled: on, ...o }).flex_none();
    const opt = (id, label, on, fn) => radio(u, id, label, on, (_e, cx) => fn(cx));
    const header = h_flex().gap(u(4)).items_center()
      .child(win98Icon(u, "taskman", 16))
      .child(div().flex_1().min_w(0).truncate().font_weight(700).child(count ? `Agent Usage (${count})` : "Agent Usage"))
      .child(btn("au-refresh", "Refresh", false, (cx) => this.refresh(cx), { w: 75, h: 23, disabled: this.busy, tooltip: "Refresh (R)" }));
    const options = bevel(u, "etched", v_flex().gap(u(2))
      .child(h_flex().gap(u(10)).items_center().child(div().w(u(34)).flex_none().child("Show:"))
        .child(opt("au-open", "Open panes", !this.all, (cx) => this.setFilter(false, cx))).child(opt("au-all", "All accounts", this.all, (cx) => this.setFilter(true, cx))))
      .child(h_flex().gap(u(10)).items_center().child(div().w(u(34)).flex_none().child("View:"))
        .child(opt("au-full", "Full", !this.compact, (cx) => this.setCompact(false, cx))).child(opt("au-compact", "Compact", this.compact, (cx) => this.setCompact(true, cx))))
      .child(h_flex().gap(u(10)).items_center().child(div().w(u(34)).flex_none().child("Trend:"))
        .children(RANGES.map(([k]) => opt(`au-r-${k}`, k, this.range === k, (cx) => { this.range = k; localStorage.setItem("range", k); cx.notify(); }))))
      // The usage toasts, which the tab row asks usagebar for (mods/herdr-desk/nav): off, it runs nothing.
      .child(h_flex().gap(u(10)).items_center().child(div().w(u(34)).flex_none().child("Alerts:"))
        .child(opt("au-alerts-on", "On", shared("desk98.alerts") !== "off", (cx) => { setShared("desk98.alerts", "on"); cx.notify(); }))
        .child(opt("au-alerts-off", "Off", shared("desk98.alerts") === "off", (cx) => { setShared("desk98.alerts", "off"); cx.notify(); })))
      // Only where ~/.claude/spend/spend.py exists: whether to run it for Claude's Monthly row.
      .when(this.spendThere, (el) => el.child(h_flex().gap(u(10)).items_center().child(div().w(u(34)).flex_none().child("Spend:"))
        .child(opt("au-spend-off", "Off", !this.spendOn, (cx) => this.setSpend(false, cx))).child(opt("au-spend-on", "On (runs spend.py)", this.spendOn, (cx) => this.setSpend(true, cx))))), { pad: [4, 6], bg: C.face });
    const list = v_flex().id("agent-usage-list").flex_1().min_h(0).overflow_y_scrollbar().gap(u(4));
    if (quotaTitle) list.child(div().text_color(C.warnText).child(quotaTitle));
    if (spendOnly) list.child(bevel(u, "etched", v_flex().gap(u(2)).child(h_flex().gap(u(4)).items_center().child(this.hostIcon(u, "claude")).child(div().font_weight(700).child("Claude"))).child(spendOnly), { pad: [4, 6], bg: C.face }));
    // usagebar is not installed: said in place of the list (an earlier reading could not be refreshed anyway).
    if (this.missing) list.child(missing(u, this.missing));
    else if (!count && !api.length && !spendOnly) {
      list.child(v_flex().p(u(8)).gap(u(4)).child(div().font_weight(700).child(emptyStateTitle(this.report, this.error, this.all)))
        .when(Boolean(this.report) && !this.all, (el) => el.child(div().child("Limits show for providers with an open agent pane. Choose All to see every configured account."))));
    } else if (this.compact) {
      list.child(bevel(u, "field", v_flex().py(u(2)).children(groups.flatMap((g) => g.members.map((p) => this.compactLine(u, p, g)))), { pad: 0, bg: C.white }));
      api.forEach((a, i) => list.child(this.apiCard(u, a, i, true)));
    } else {
      groups.forEach((g, i) => list.child(this.card(u, g, i, now)));
      api.forEach((a, i) => list.child(this.apiCard(u, a, groups.length + i)));
    }
    if ((this.report?.lowCachePanes ?? []).length) list.child(div().text_color(C.warnText).child(lowCacheText(this.report)));
    const footer = h_flex().gap(u(3)).items_center()
      .child(statusBar(u, [this.busy ? "Refreshing..." : footerText(this.updatedAt, this.busy, VISIBLE_MS)]).flex_1().min_w(0))
      .child(btn("au-update", "Update...", false, () => exec("open", ["https://github.com/senna-lang/herdr-agent-usage/releases"]).catch(() => { /* no browser came up */ }), { h: 19, tooltip: "herdr-agent-usage releases" }));
    return page(u, v_flex().id("agent-usage").size_full().min_h(0).p(u(6)).gap(u(5)).track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => { if (e.key === "r") { this.refresh(cx); cx.stop_propagation(); } })
      .child(header).child(options)
      .when(Boolean(this.configNote), (el) => el.child(div().text_color(C.warnText).child(this.configNote)))
      .when(Boolean(this.error), (el) => el.child(div().text_color(C.warnText).child(this.error)))
      .child(list)
      .child(footer));
  }
}
