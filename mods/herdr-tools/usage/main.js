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

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, home, appHome, readTextFile, writeTextFile, watchFolder, agents, panes, shared, setShared, window as appWindow } from "herdr";
import { C, unit, bevel, button, radio, statusBar, page, win98Icon, missing, findBlock } from "../w98.js";
import {
  hostIconSpec, quotaWindowRows, groupAccounts, groupName, accountKey, accountTitle, hint, percentWord,
  shareLine, accountShareLines, apiWindowParts, apiModelsText, noDataText, metaText, compactName, compactPlaceholder,
  lowCacheText, emptyStateTitle, quotaPolicyTitle, footerText, missingUsagebar, refusedText,
} from "./model.js";
import { LOCAL_JSON, usagebarPaths, usagebarCommand, openPanes } from "./usagebar.js";
import { RANGES, trend } from "./trend.js";
import { trendGraph } from "./graph.js";
import { SAMPLE_MS as HISTORY_SAMPLE_MS, SAVE_MS as HISTORY_SAVE_MS, parse as readHistory, serialize as historyText } from "./history.js";

const VISIBLE_MS = 15000;
const HIDDEN_EVERY = 4; // ticks: 60 s while hidden
const WATCH_DEBOUNCE_MS = 3000;

function shown() {
  const panel = findBlock("space-tools");
  return Boolean(panel) && !panel.hidden && findBlock("panel-body")?.active === "usage" && appWindow()?.visible !== false;
}

function parentDir(file) {
  const i = String(file).lastIndexOf("/");
  return i <= 0 ? String(file) : String(file).slice(0, i);
}
// Every quota bar shows what is USED and its text what is LEFT, whichever way the report counts
// (report.limitPercent "used" or "left"), so the bars read the same for every provider.
function quotaUsed(report, w) {
  const value = parseFloat(w.displayPercent); // not Number(): a report without a percent (null, "") has no 0 %
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, report?.limitPercent === "used" ? value : 100 - value));
}
function quotaLeft(report, w) {
  return Number.isFinite(parseFloat(w.displayPercent)) ? `${(100 - quotaUsed(report, w)).toFixed(1)}% left` : "--";
}
/** A quota band's color as a fill, and as text: the fills are too pale to read on the face. */
const FILL = { high: C.navy, mid: C.mid, low: C.warn }, INK = { high: C.navy, mid: C.midText, low: C.warnText };
const card = (u, body) => bevel(u, "etched", body, { pad: [4, 6], bg: C.face });

const SPEND_EVERY_MS = 5 * 60 * 1000;
const spendScript = () => `${home()}/.claude/spend/spend.py`;

// The quota window each account's graph shows, by account. What cannot be read starts over.
function savedTags() {
  try {
    return JSON.parse(localStorage.getItem("graphTag")) ?? {};
  } catch {
    return {};
  }
}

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
    this.paths = usagebarPaths(home(), null).paths;
    this.configNote = ""; // what local.json held that was not taken
    this.range = localStorage.getItem("range") ?? "6h";
    this.graphTag = savedTags();
    this.trends = new Map(); // account -> what its graph shows, and what that was worked out from
    this.history = null; this.spend = null; this.spendAt = 0; this.spendBusy = false;
    // historyDirty: samples the file does not hold yet; historySavedAt: when it was last written.
    this.historyDirty = false; this.historySavedAt = 0; this.historySaving = null;
    // spendThere: the script exists (the Spend option shows); spendOn: the person said to run it.
    this.spendThere = false; this.spendOn = localStorage.getItem("spend") === "on";
    cx.spawn(async (cx) => {
      const { paths, refused } = usagebarPaths(home(), await readTextFile(`${appHome()}/${LOCAL_JSON}`).catch(() => null));
      this.paths = paths; this.configNote = refusedText(refused);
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

  // A filter change invalidates a collect. A slow same-selection refresh still
  // publishes, then the single queued rerun runs from finally.
  refresh(cx) {
    const token = this.generation;
    if (this.busy) { this.rerun = true; return; }
    this.busy = true; this.rerun = false;
    const wantAll = this.all;
    const panesArg = JSON.stringify(openPanes(agents(), panes()));
    cx.spawn(async (cx) => {
      const stale = () => token !== this.generation || wantAll !== this.all;
      try {
        const r = await exec(...usagebarCommand(this.paths, ["collect", "--format", "v1", ...(wantAll ? ["--all"] : []), "--panes", panesArg]));
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `usagebar exited ${r.code}`);
        const report = JSON.parse(r.stdout);
        if (report?.version !== 1) throw new Error(`unsupported usagebar report version ${report?.version}`);
        if (!Array.isArray(report.providers ?? [])) throw new Error("usagebar's report has no list of providers");
        if (stale()) return;
        this.report = report; this.error = null; this.missing = null; this.updatedAt = Date.now();
        this.watch(report, cx);
        this.record(report);
        if (Date.now() - this.spendAt >= SPEND_EVERY_MS) this.loadSpend(cx);
      } catch (e) {
        if (stale()) return;
        // Not installed is said as that, in place of the list; anything else is an error in its own words.
        this.missing = missingUsagebar(e?.message ?? e, this.paths.binary, home());
        this.error = this.missing ? null : String(e?.message ?? e);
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
    this.historyText = await readTextFile(this.historyPath()).catch(() => null);
    this.history = readHistory(this.historyText);
  }

  // What a quota row is called in the history and on its graph button: the window's whole name ("North 5h").
  // A row under a scope's heading shows only the period ("5h"), which two scopes of one account share.
  seriesTag(row) { return row.window?.tag || row.tag; }

  record(report) {
    const h = this.history, now = Date.now();
    if (!h || Math.abs(now - h.at) < HISTORY_SAMPLE_MS) return; // abs: the clock may have been set back
    let added = false;
    for (const g of groupAccounts(report)) for (const p of g.members) {
      if (p.status === "stale" || p.status === "no-data") continue;
      for (const row of quotaWindowRows(p.windows ?? [])) {
        const w = row.window;
        if (typeof w.displayPercent !== "number") continue;
        const k = `${accountKey(g, p)}|${this.seriesTag(row)}`;
        (h.series[k] ??= []).push([now, w.displayPercent]);
        added = true;
      }
    }
    if (!added) return;
    h.at = now;
    this.historyDirty = true;
    if (Math.abs(now - this.historySavedAt) >= HISTORY_SAVE_MS) this.saveHistory();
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

  // Claude's Monthly row, or null. The script is the person's own, so several names are taken for its numbers.
  spendRow(u) {
    const s = this.spend;
    if (!s || typeof s !== "object") return null;
    const number = (...values) => values.map(Number).find(Number.isFinite), money = (x) => `$${x.toFixed(2)}`;
    const spent = number(s.spent, s.amount, s.total, s.usd, s.cost), limit = number(s.limit, s.budget, s.monthly_limit, s.cap);
    if (spent === undefined) return null;
    const left = limit > 0 ? Math.min(100, Math.max(0, 100 - (spent / limit) * 100)) : null;
    const now = new Date(), untilNext = new Date(now.getFullYear(), now.getMonth() + 1, 1) - now, hours = Math.floor(untilNext / 3600000);
    const official = s.official && typeof s.official === "object" ? s.official : null, amount = Number(official?.amount);
    const note = [
      limit ? `${money(spent)} / $${limit}` : money(spent),
      official && `official ${official.at ?? ""} ${Number.isFinite(amount) ? money(amount) : ""}`.trim(),
      s.source ?? s.note,
    ].filter(Boolean).join(" · ");
    return v_flex().gap(u(2))
      .child(this.barRow(u, "Monthly", {
        used: left === null ? 0 : 100 - left,
        text: left === null ? money(spent) : `${left.toFixed(1)}% left`,
        reset: `${Math.floor(hours / 24)}d ${hours % 24}h`,
        color: left === null ? C.navy : FILL[left > 50 ? "high" : left > 20 ? "mid" : "low"],
      }))
      .child(div().truncate().child(note));
  }

  // ---- drawing

  render() {
    const u = unit(), now = Date.now(), groups = groupAccounts(this.report), api = this.report?.apiUsage ?? [];
    const count = groups.reduce((n, g) => n + g.members.length, 0);
    const header = h_flex().gap(u(4)).items_center()
      .child(win98Icon(u, "taskman", 16))
      .child(div().flex_1().min_w(0).truncate().font_weight(700).child(count ? `Agent Usage (${count})` : "Agent Usage"))
      .child(button(u, "au-refresh", "Refresh", (_e, cx) => this.refresh(cx), { w: 75, h: 23, pad: [0, 5], disabled: this.busy, tooltip: "Refresh (R)" }).flex_none());
    const releases = () => exec("open", ["https://github.com/senna-lang/herdr-agent-usage/releases"]).catch(() => { /* no browser came up */ });
    const footer = h_flex().gap(u(3)).items_center()
      .child(statusBar(u, [this.busy ? "Refreshing..." : footerText(this.updatedAt, VISIBLE_MS)]).flex_1().min_w(0))
      .child(button(u, "au-update", "Update...", releases, { h: 19, pad: [0, 5], tooltip: "herdr-agent-usage releases" }).flex_none());
    const warning = (text) => (el) => el.when(Boolean(text), (e) => e.child(div().text_color(C.warnText).child(text)));
    return page(u, v_flex().id("agent-usage").size_full().min_h(0).p(u(6)).gap(u(5)).track_focus(this.handle)
      .on_mouse_down("left", () => this.handle.focus())
      .on_key_down((e, cx) => {
        if (e.key !== "r") return;
        this.refresh(cx);
        cx.stop_propagation();
      })
      .child(header)
      .child(this.options(u))
      .map(warning(this.configNote))
      .map(warning(this.error))
      .child(this.list(u, { groups, api, count, now }))
      .child(footer));
  }

  // The option rows: what to show and how, and the two things that run something (Alerts, Spend).
  options(u) {
    const row = (label, ...options) => h_flex().gap(u(10)).items_center().child(div().w(u(34)).flex_none().child(label))
      .children(options.map(([id, text, on, choose]) => radio(u, id, text, on, (_e, cx) => choose(cx))));
    const alerts = shared("desk98.alerts") === "off" ? "off" : "on";
    const setAlerts = (to) => (cx) => {
      setShared("desk98.alerts", to);
      cx.notify();
    };
    const setRange = (range) => (cx) => {
      this.range = range;
      localStorage.setItem("range", range);
      cx.notify();
    };
    return bevel(u, "etched", v_flex().gap(u(2))
      .child(row("Show:", ["au-open", "Open panes", !this.all, (cx) => this.setFilter(false, cx)], ["au-all", "All accounts", this.all, (cx) => this.setFilter(true, cx)]))
      .child(row("View:", ["au-full", "Full", !this.compact, (cx) => this.setCompact(false, cx)], ["au-compact", "Compact", this.compact, (cx) => this.setCompact(true, cx)]))
      .child(row("Trend:", ...RANGES.map(([range]) => [`au-r-${range}`, range, this.range === range, setRange(range)])))
      // The usage toasts, which the tab row asks usagebar for (herdr-desk/nav): off, it runs nothing.
      .child(row("Alerts:", ["au-alerts-on", "On", alerts === "on", setAlerts("on")], ["au-alerts-off", "Off", alerts === "off", setAlerts("off")]))
      // Only where ~/.claude/spend/spend.py exists: whether to run it for Claude's Monthly row.
      .when(this.spendThere, (el) => el.child(row("Spend:", ["au-spend-off", "Off", !this.spendOn, (cx) => this.setSpend(false, cx)], ["au-spend-on", "On (runs spend.py)", this.spendOn, (cx) => this.setSpend(true, cx)]))),
    { pad: [4, 6], bg: C.face });
  }

  list(u, { groups, api, count, now }) {
    const list = v_flex().id("agent-usage-list").flex_1().min_h(0).overflow_y_scrollbar().gap(u(4));
    const policy = count === 0 && api.length > 0 ? quotaPolicyTitle(this.report) : "";
    if (policy) list.child(div().text_color(C.warnText).child(policy));
    // Claude's spend is a row of Claude's card; without that card it gets one of its own.
    const spend = groups.some((g) => g.family === "claude") ? null : this.spendRow(u);
    if (spend) list.child(card(u, v_flex().gap(u(2)).child(this.cardTitle(u, "claude", "Claude")).child(spend)));
    // usagebar is not installed: said in place of the list (an earlier reading could not be refreshed anyway).
    if (this.missing) list.child(missing(u, this.missing));
    else if (!count && !api.length && !spend) {
      list.child(v_flex().p(u(8)).gap(u(4))
        .child(div().font_weight(700).child(emptyStateTitle(this.report, this.error, this.all)))
        .when(Boolean(this.report) && !this.all, (el) => el.child(div().child("Limits show for providers with an open agent pane. Choose All to see every configured account."))));
    } else if (this.compact) {
      const lines = groups.flatMap((g) => g.members.map((p) => this.compactLine(u, p, g)));
      list.child(bevel(u, "field", v_flex().py(u(2)).children(lines), { pad: 0, bg: C.white })).children(api.map((a, i) => this.apiCard(u, a, i)));
    } else list.children(groups.map((g, i) => this.card(u, g, i, now))).children(api.map((a, i) => this.apiCard(u, a, groups.length + i)));
    if (this.report?.lowCachePanes?.length) list.child(div().text_color(C.warnText).child(lowCacheText(this.report)));
    return list;
  }

  cardTitle(u, family, name) {
    return h_flex().gap(u(4)).items_center().child(this.hostIcon(u, family)).child(div().font_weight(700).child(name));
  }

  hostIcon(u, family) {
    const { icon, tint } = hostIconSpec(family), sized = (el) => el.w(u(16)).h(u(16)).flex_none();
    return tint ? sized(svg(icon)).text_color(C.text) : sized(image(icon));
  }

  // One provider: its accounts, each with its windows, notes and trend.
  card(u, g, index, now) {
    const [first] = g.members, several = g.members.length > 1;
    const plan = (p) => (el) => el.when(Boolean(p.planType), (e) => e.child(div().flex_none().child(`· ${p.planType}`)));
    const body = v_flex().gap(u(2)).child(h_flex().h(u(18)).gap(u(4)).items_center()
      .child(this.hostIcon(u, g.family))
      .child(div().flex_none().font_weight(700).child(groupName(g)))
      .map(several ? (el) => el : plan(first))
      .child(div().flex_1().min_w(0).text_right().truncate().child(several ? `${g.members.length} accounts` : hint(first, home(), this.report?.providers))));
    const spend = g.family === "claude" && this.spendRow(u);
    if (spend) body.child(spend);
    for (const p of g.members) {
      if (several) body.child(h_flex().gap(u(4)).pt(u(2)).child(div().font_weight(700).child(accountTitle(p))).map(plan(p)));
      this.account(u, body, g, p, now);
    }
    return card(u, body).id(`au-card-${index}`);
  }

  account(u, body, g, p, now) {
    const stale = p.status === "stale", rows = quotaWindowRows(p.windows ?? []);
    for (const { window: w, heading, tag } of rows) {
      const bar = { used: quotaUsed(this.report, w), text: quotaLeft(this.report, w), reset: w.resetIn, color: FILL[w.band] };
      if (heading) body.child(div().truncate().child(heading));
      body.child(div().when(stale, (el) => el.opacity(0.5)).child(this.barRow(u, tag, bar)));
      if (w.runOut?.text) body.child(div().pl(u(34)).text_color(C.warnText).child(`⚠ ${w.runOut.text}`));
    }
    body.children(accountShareLines(this.report?.providers, p, this.paths.showPaneShare).map((share) => this.shareRow(u, share)));
    if (p.currentLoginEmail) body.child(div().child(`Current login: ${p.currentLoginEmail}${rows.length ? " · not used to match quota" : ""}`));
    if (p.status === "no-data") return body.child(div().child(noDataText(p, home())));
    if (p.status === "needs-login" && p.note) body.child(div().text_color(C.warnText).child(p.note.replaceAll("`", "")));
    else if (p.note && !stale) body.child(div().child(p.note));
    if (rows.length && !this.compact) body.child(this.graph(u, g, p, rows, now));
    body.child(div().text_color(stale ? C.midText : C.text).truncate().child(metaText(p, now, home())));
  }

  graph(u, g, p, rows, now) {
    const id = accountKey(g, p), tags = rows.map((r) => this.seriesTag(r));
    const index = Math.max(0, tags.indexOf(this.graphTag[id])), tag = tags[index], { resetsAt, windowMinutes } = rows[index].window;
    const began = Number.isFinite(resetsAt) && Number.isFinite(windowMinutes) ? (resetsAt - windowMinutes * 60) * 1000 : Infinity, start = began <= now ? began : null;
    const samples = this.history?.series?.[`${id}|${tag}`], used = percentWord(this.report) === "used";
    const range = RANGES.some(([name]) => name === this.range) ? this.range : "24h";
    // Worked out once a minute, or when a sample, the window or the range is another: over a month of samples that takes
    // longer than the drawing, and the panel is drawn twice every 15 s.
    const stamp = JSON.stringify([tag, start, used, range, samples?.length, Math.floor(now / 60_000)]);
    if (this.trends.get(id)?.stamp !== stamp) this.trends.set(id, { stamp, shown: trend(samples, used, start, range, now) });
    return trendGraph(u, {
      id, tags, tag, start, range, shown: this.trends.get(id).shown,
      onPick: (picked, cx) => {
        this.graphTag = { ...this.graphTag, [id]: picked };
        localStorage.setItem("graphTag", JSON.stringify(this.graphTag));
        cx.notify();
      },
    });
  }

  // A window's name, a thin meter of what is used, what is left, and when it resets.
  barRow(u, tag, { used, text, reset, color = C.gray }) {
    const meter = h_flex().flex_1().min_w(0).h(u(14)).border(u(1)).border_color(C.gray).bg(C.white)
      .child(div().h_full().w(`${Math.max(0, Math.min(100, used)).toFixed(1)}%`).bg(color));
    return h_flex().h(u(18)).gap(u(4)).items_center()
      .child(div().w(u(tag === "Monthly" ? 54 : 30)).flex_none().truncate().child(tag))
      .child(h_flex().flex_1().min_w(0).h(u(14)).child(meter))
      .child(div().w(u(72)).flex_none().text_right().child(text))
      .child(div().w(u(46)).flex_none().text_right().truncate().child(reset ?? ""));
  }

  shareRow(u, { tag, text }) {
    return h_flex().gap(u(4)).child(div().flex_none().child(tag)).child(div().flex_1().min_w(0).truncate().child(text));
  }

  compactLine(u, p, g) {
    const windows = p.windows ?? [];
    return h_flex().h(u(18)).gap(u(4)).items_center().px(u(4)).when(p.status === "stale", (el) => el.opacity(0.5))
      .child(this.hostIcon(u, g.family))
      .child(div().flex_1().min_w(0).truncate().child(compactName(p, g)))
      .children(windows.map((w) => h_flex().flex_none().gap(u(2)).child(div().child(w.tag)).child(div().text_color(INK[w.band] ?? C.dim).child(quotaLeft(this.report, w)))))
      .when(windows.some((w) => w.runOut?.text), (el) => el.child(div().text_color(C.warnText).child("⚠")))
      .when(!windows.length, (el) => el.child(div().child(compactPlaceholder(p))));
  }

  // A pay-as-you-go account: tokens and cost for each period.
  apiCard(u, a, index) {
    const body = v_flex().gap(u(2)).child(this.cardTitle(u, a.family, a.label ?? ""));
    for (const w of a.windows ?? []) {
      const { tag, tokens, cost } = apiWindowParts(w, a.hasCost);
      body.child(h_flex().gap(u(6)).child(div().w(u(30)).flex_none().child(tag)).child(div().flex_1().min_w(0).truncate().child(tokens))
        .when(Boolean(cost), (el) => el.child(div().flex_none().child(cost))));
    }
    if (!this.compact) {
      const models = apiModelsText(a.models), share = shareLine(a, this.paths.showPaneShare);
      if (models) body.child(this.shareRow(u, { tag: "models", text: models }));
      if (share) body.child(this.shareRow(u, share));
    }
    return card(u, body).id(`au-api-${a.backendId ?? index}`);
  }
}
