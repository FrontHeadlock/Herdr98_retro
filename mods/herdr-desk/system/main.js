// The System tab: this Mac's CPU, memory, GPU, disk, top programs, network latency and temperature.
// One /usr/bin/python3 script (measure.js) with separate jobs: the quick readings (CPU from the kernel's tick
// counters, compared with the reading before; vm_stat, sysctl, memory_pressure, ioreg for the Apple GPU, the Data
// volume, ps for the top programs, and the temperature), the network probes (router and 1.1.1.1 ping, three DNS
// queries to the Mac's DNS server), and once the model and volume names.
// When (measure.js, due): the quick readings every 15 s while the System tab is in view, else only the
// temperature once a minute; the network probes once a minute for as long as the layout runs, whatever tab is
// shown, so no graph has holes.
// The probes are all that leaves the Mac, and the Network box has a button that turns them off (kept in the mod's
// localStorage as net = "off"): then no ping or DNS query is sent and the box says so.
// Four boxes, each with a title strip that turns olive (warning) or red (problem), and a line under the header
// that names what is wrong, so a glance says where to look:
//   System      CPU, GPU busy, GPU memory, memory, swap, disk (readings only, no history)
//   Programs    the three busiest and the three largest, by app (every helper of an app counts as that app)
//   Network     router, internet and DNS on one line chart (last 30 min, worst sample per minute) on a 30 ms
//               scale with a gridline every 10 ms (wider when a probe goes past it), red columns where a probe
//               lost packets, gray where nothing was measured; where a problem likely is, is in the header line
//   Temperature the hottest CPU die per minute with macOS's thermal pressure level
// Bars past 85% turn red; memory turns red at 70% used. Hidden, the panel measures but does not redraw.
// The boxes scroll when the panel is too short for them (sys-rows); the network chart is the tallest part (NET_H).
// The layout of the boxes follows the Windows build's System tab (Herdr-win98, F6); the readings are the Mac's own.

import { View, div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, exec, layout } from "herdr";
import { C, unit, bevel, button, group, progress, statusBar, page, win98Icon, missing } from "../w98.js";
import { noPython, pythonMissing } from "../python.js";
import { SCRIPT, cpuPercent, due } from "./measure.js";

const HISTORY = 30,
  WARN = 85,
  MEM_WARN = 70,
  HOT = 90,
  WARM = 75,
  SLOW = 100,
  STACK = "panel-body",
  PANEL = "space-tools";
const LOSS = "#f4c0c0",
  UNMEASURED = "#e4e4e4",
  GRID = "#d8d8d8",
  NET_H = 90;

const GB = (b) => (b / 2 ** 30).toFixed(1),
  MB = (b) => Math.round(b / 2 ** 20);
const pct = (a, b) => (b ? Math.max(0, Math.min(100, (a / b) * 100)) : 0);
const ms = (v) => (v == null ? "--" : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`);
const mem = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
const nice = (peak, steps) => steps.find((s) => s >= peak) ?? peak;
const minute = (t) => Math.floor(t / 60000);
const canPaint = () => typeof window !== "undefined" && Boolean(window) && typeof window.paint_path === "function";
function find(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) {
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}
// Three colors that stay apart: navy, blue, olive.
const tones = () => [C.navy, C.blue, C.mid];
// And three line styles, for whoever cannot tell the colors apart: solid, dashed, dotted. STYLES: the chart's
// dash patterns; MARKS: the same as a 14 px sample beside a reading, [piece width, gap, pieces].
const STYLES = [null, [6, 3], [2, 3]],
  MARKS = [[14, 0, 1], [5, 4, 2], [2, 2, 4]];

// Where a network problem likely is, from the latest probes: [sentence, bad].
function diagnose(d) {
  if (!d || !d.inet) return ["Waiting for the first network reading", false];
  const bad = (s) => !s || s.loss > 0 || (s.max ?? 0) > SLOW,
    gw = d.router && !d.router.blocked ? d.router : null,
    net = d.inet,
    dns = d.dns;
  if (gw && gw.loss >= 100 && net.loss === 0) return ["Router does not answer ping, internet is fine (ICMP may be blocked)", false];
  if (gw && bad(gw) && bad(net)) return ["Local side is unstable (Wi-Fi or router): both router and internet are bad", true];
  if (bad(net)) return [gw ? "Router is fine, internet is bad: the line or the ISP" : "Internet is bad (router not measured)", true];
  if (gw && bad(gw)) return ["Router is slow, internet is fine: check the Wi-Fi signal or the router's load", true];
  if (dns && (dns.loss > 0 || (dns.avg ?? 0) > SLOW)) return ["Ping is fine but DNS is slow or failing: check the DNS server", true];
  return ["Network looks normal", false];
}

// How bad each box is: 0 fine, 1 warning, 2 problem, with the short reasons the header line lists.
function levels(d) {
  const out = { sys: [0, []], procs: [0, []], net: [0, []], temp: [0, []] };
  const add = (box, lv, why) => {
    const o = out[box];
    if (lv > o[0]) o[0] = lv;
    if (lv > 0) o[1].push(why);
  };
  if (!d || !d.ramTotal) return out;
  if (d.cpu != null && d.cpu > WARN) add("sys", 1, `CPU ${Math.round(d.cpu)}%`);
  if (d.gpuBusy != null && d.gpuBusy > WARN) add("sys", 1, `GPU ${d.gpuBusy}%`);
  const used = d.memFree == null ? pct(d.ramUsed, d.ramTotal) : 100 - d.memFree;
  if ((d.pressure ?? 1) >= 4) add("sys", 2, "Memory pressure critical");
  else if ((d.pressure ?? 1) >= 2) add("sys", 1, "Memory pressure");
  else if (used >= MEM_WARN) add("sys", 1, `Memory ${Math.round(used)}% used`);
  if (d.swapTotal && d.swapUsed / d.swapTotal > 0.75) add("sys", 1, "Swap nearly full");
  const disk = pct(d.diskUsed, d.diskTotal);
  if (disk > 95) add("sys", 2, `Disk ${Math.round(disk)}% full`);
  else if (disk > 90) add("sys", 1, `Disk ${Math.round(disk)}% full`);
  const hog = (d.procs?.cpu ?? [])[0];
  if (hog && hog.v >= 50) add("procs", 1, `${hog.n} ${hog.v.toFixed(0)}% CPU`);
  const fat = (d.procs?.mem ?? [])[0];
  if (fat && fat.v * 2 ** 20 >= d.ramTotal * 0.25) add("procs", 1, `${fat.n} ${mem(fat.v)}`);
  if (d.inet) {
    const probes = [d.router && !d.router.blocked ? d.router : null, d.inet, d.dns].filter(Boolean);
    if (probes.some((s) => s.loss > 0 && !(s === d.router && s.loss >= 100 && d.inet.loss === 0))) add("net", 2, "Loss");
    else if (probes.some((s) => (s.max ?? 0) > SLOW || (s === d.dns && (s.avg ?? 0) > SLOW))) add("net", 1, "Slow");
  }
  if ((d.cpuTemp != null && d.cpuTemp >= HOT) || (d.thermPressure ?? 0) >= 2)
    add("temp", 2, d.cpuTemp != null ? `CPU ${Math.round(d.cpuTemp)}°C` : "Thermal pressure");
  else if ((d.cpuTemp != null && d.cpuTemp >= WARM) || (d.thermPressure ?? 0) === 1)
    add("temp", 1, d.cpuTemp != null ? `CPU ${Math.round(d.cpuTemp)}°C` : "Thermal pressure");
  return out;
}

export default class SpaceDesk extends View {
  init(_, cx) {
    this.mode = props()?.mode ?? "System";
    this.data = null;
    this.error = "";
    // missing: python3 cannot run here. Nothing is measured then until Refresh is pressed (python.js).
    this.missing = false;
    this.busy = false;
    this.last = 0;
    // prev: the CPU counters of the reading before; soon: the last reading had none to compare with.
    this.prev = null;
    this.soon = false;
    this.pinging = false;
    this.lastPing = 0;
    this.lastTemp = 0;
    // net: the network probes run (the default); false after the person turned them off.
    this.net = localStorage.getItem("net") !== "off";
    try {
      this.hist = JSON.parse(localStorage.getItem("hist") || "{}");
    } catch {
      this.hist = {};
    }
    // What is due is decided in measure.js.
    cx.timer.every(1000, (c) => this.tick(c));
  }
  tick(cx, force = false) {
    if (this.missing && !force) return;
    const now = Date.now(),
      st = {
        closed: this.closed(),
        shown: this.shown(),
        names: Boolean(this.data?.model),
        last: force ? 0 : this.last,
        soon: this.soon,
        lastTemp: this.lastTemp,
        lastPing: force ? 0 : this.lastPing,
        mainBusy: this.busy,
        pingBusy: this.pinging,
        net: this.net,
      };
    const job = due(st, now);
    if (job.main) this.measure(cx, job.main);
    if (job.ping) this.measure(cx, ["ping"]);
  }
  // One bucket per minute (the minute the run started), worst sample wins: r/i/d = router/internet ping and DNS
  // ms (null when it failed), rl/il/dl = loss %, t = CPU speed limit %, c = hottest CPU die °C, p = macOS thermal
  // pressure (0 nominal .. 4). Kept for HISTORY minutes in the mod's localStorage.
  record(d, at) {
    const k = minute(at),
      b = (this.hist[k] ??= { r: null, i: null, d: null, rl: 0, il: 0, dl: 0, t: 100, c: null, p: 0 });
    const put = (x, v, l) => {
      if (x && !x.blocked) {
        if (x.avg != null) b[v] = Math.max(b[v] ?? 0, x.max ?? x.avg);
        b[l] = Math.max(b[l] ?? 0, x.loss);
      }
    };
    put(d.router, "r", "rl");
    put(d.inet, "i", "il");
    put(d.dns, "d", "dl");
    b.t = Math.min(b.t, d.therm ?? 100);
    if (d.cpuTemp != null) b.c = Math.max(b.c ?? 0, d.cpuTemp);
    b.p = Math.max(b.p ?? 0, d.thermPressure ?? 0);
    for (const key of Object.keys(this.hist)) if (+key <= minute(Date.now()) - HISTORY) delete this.hist[key];
    try {
      localStorage.setItem("hist", JSON.stringify(this.hist));
    } catch { /* storage is full or off: the graphs start over after a restart */ }
  }
  closed() {
    return Boolean(find(layout(), PANEL)?.hidden);
  }
  shown() {
    const l = layout();
    if (find(l, PANEL)?.hidden) return false;
    // Only the tab matters: macOS reports the window as not visible whenever another app (a fullscreen game)
    // is in front, even on another display, and the panel then froze on its first reading.
    return (find(l, STACK)?.active ?? "explorer") === "desk";
  }
  // One run of the script for these jobs. What it read is laid over what is already shown; only the fresh
  // readings go into the graphs. Out of view nothing is redrawn: showing the tab draws what was gathered.
  measure(cx, jobs) {
    const ping = jobs[0] === "ping",
      started = Date.now();
    if (ping) {
      this.pinging = true;
      this.lastPing = started;
    } else {
      this.busy = true;
      if (jobs.includes("fast")) this.last = started;
    }
    if (jobs.includes("temp")) this.lastTemp = started;
    if (!ping && this.shown()) cx.notify();
    cx.spawn(async (c) => {
      try {
        const r = await exec("/usr/bin/python3", ["-I", "-c", SCRIPT, jobs.join(",")], { on: null, timeout: 15000 });
        if (r.code) throw Error(noPython(r.stderr) ? r.stderr : r.stderr.trim().split("\n").pop());
        const fresh = JSON.parse(r.stdout);
        this.missing = false;
        if (fresh.ticks) {
          const cur = { ticks: fresh.ticks, at: Date.now() },
            cpu = cpuPercent(this.prev, cur);
          this.prev = cur;
          this.soon = cpu === null;
          // With nothing to compare yet the row keeps what it showed.
          if (cpu !== null) fresh.cpu = cpu;
        }
        // The status bar shows what the quick reading costs, not the ping's waiting.
        if (ping) delete fresh.ms;
        // A probe that was under way when the probes were turned off: what it read is not shown or kept.
        if (!ping || this.net) {
          this.data = { ...(this.data ?? {}), ...fresh };
          this.error = "";
          this.record(fresh, started);
        }
      } catch (e) {
        this.missing = noPython(e);
        this.error = this.missing ? "" : String(e).slice(-160);
      }
      if (ping) this.pinging = false;
      else this.busy = false;
      if (this.shown()) c.notify();
    });
  }
  refresh(cx) {
    this.tick(cx, true);
  }
  // Turns the network probes off or on. Off: the last probe's readings go, so nothing old is flagged as a problem;
  // the minutes already in the graph stay. On: the first probe is due at once.
  setNet(on, cx) {
    this.net = on;
    try {
      localStorage.setItem("net", on ? "on" : "off");
    } catch {
      /* not kept: it is on again after a restart */
    }
    if (on) this.lastPing = 0;
    else if (this.data) {
      const { router, inet, dns, gateway, dnsServer, ...rest } = this.data;
      this.data = rest;
    }
    cx.notify();
  }
  render(cx) {
    const u = unit(),
      d = this.missing ? null : this.data; // without python3 the last readings are old, and nothing replaces them
    if (!d && !this.busy && !this.error && this.shown()) cx.timer.after(1, (c) => this.tick(c));
    const T = (s) => div().child(String(s));
    const note = (s, warn) =>
      div()
        .text_color(warn ? C.warnText : C.dim)
        .child(s);
    const now = minute(Date.now()),
      slots = Array.from({ length: HISTORY }, (_, n) => this.hist[now - HISTORY + 1 + n]);
    // The band of a warning (olive, black letters) or of a problem (red, white letters). White on the olive is
    // 4.2:1, black is 5:1 (tools/contrast.test.mjs).
    const flag = (lv) => (e) => e.bg(lv > 1 ? C.warn : C.mid).text_color(lv > 1 ? C.white : C.text);
    // A box with a title strip: plain when fine, olive with "!" on a warning, red with "⚠" on a problem. A problem
    // is flagged here and in the header line; in the network box, which used to repeat it, the readings stay black.
    const section = (title, lv, right, body) => {
      const strip = h_flex()
        .justify_between()
        .items_center()
        .gap(u(6))
        .px(u(4))
        .py(u(1))
        .when(lv > 0, flag(lv))
        .child(
          div()
            .flex_none()
            .font_weight(700)
            .child(`${lv > 1 ? "⚠ " : lv ? "! " : ""}${title}`),
        )
        .child(
          div()
            .id(`sys-strip-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`)
            .flex_1()
            .min_w(0)
            .text_right()
            .truncate()
            .when(Boolean(right), (e) => e.tooltip(right))
            .when(!lv, (e) => e.text_color(C.dim))
            .child(right ?? ""),
        );
      return group(u, v_flex().gap(u(5)).child(strip).child(body), { pad: [4, 6] });
    };
    // own: bad alone decides the red (the memory row turns red at MEM_WARN, not at WARN).
    const metric = (label, value, p, bad, own) =>
      v_flex()
        .gap(u(2))
        .child(
          h_flex()
            .justify_between()
            .child(T(label))
            .child(
              div()
                .when(Boolean(bad), (e) => e.text_color(C.warnText))
                .child(value),
            ),
        )
        .child(
          h_flex()
            .h(u(16))
            .child(progress(u, p ?? 0, { color: bad || (!own && (p ?? 0) > WARN) ? C.warn : C.navy, h: 16 })),
        );
    // A bar of several parts, left to right, as Win98 blocks: segs [{pct, color}].
    const stackBar = (segs, h = 16) => {
      const n = 24,
        cells = [];
      for (const s of segs) for (let i = 0; i < Math.round((Math.max(0, Math.min(100, s.pct)) / 100) * n); i++) cells.push(s.color);
      const row = h_flex().size_full().gap(u(2)).items_center();
      for (let i = 0; i < n; i++)
        row.child(
          div()
            .flex_1()
            .h_full()
            .bg(cells[i] ?? C.white),
        );
      return bevel(u, "field", row, { pad: [2, 2], bg: C.white })
        .h(u(h))
        .flex_1()
        .min_w(0);
    };
    const legend = (items) =>
      h_flex()
        .gap(u(10))
        .children(
          items.map(([c, t]) =>
            h_flex()
              .gap(u(3))
              .items_center()
              .child(div().w(u(8)).h(u(8)).flex_none().bg(c))
              .child(T(t)),
          ),
        );
    const axis = (l, m, r) => h_flex().justify_between().text_color(C.dim).child(T(l)).child(T(m)).child(T(r));
    // Last HISTORY minutes as Win98 bars in a sunken white box, one bar per minute (oldest left).
    // pick(bucket) -> [value|null, bad, warn]; o.max: fixed scale.
    const graph = (label, value, bad, pick, o = {}) => {
      const H = o.h ?? 56;
      const pts = slots.map((b) => (b ? pick(b) : [null, false, false]));
      const peak = Math.max(0, ...pts.map(([v]) => v ?? 0));
      const max = o.max ?? nice(peak, [10, 20, 50, 100, 200, 500, 1000, 5000]);
      const bars = h_flex()
        .h(u(H))
        .w_full()
        .items_end()
        .gap(u(1))
        .children(
          pts.map(([v, b, w]) =>
            div()
              .flex_1()
              .h(v == null ? (b ? u(H) : 0) : u(Math.max(1, Math.min(H, (v / max) * H))))
              .bg(b ? C.warn : w ? C.mid : C.navy),
          ),
        );
      return v_flex()
        .gap(u(2))
        .child(
          h_flex()
            .justify_between()
            .child(T(label))
            .child(
              div()
                .text_color(bad ? C.warnText : C.text)
                .child(value),
            ),
        )
        .child(bevel(u, "field", bars, { pad: [2, 2], bg: C.white }))
        .child(axis(`-${HISTORY} min`, o.scale ?? `max ${max} ms`, "now"));
    };
    // A line chart in a sunken white box: series [{color, pts:[{x:0..1, v, i}|null]}] (i: the minute's slot).
    // cols: one state per minute, "loss" (pale red) or "none" (gray: nothing measured); base: a dashed red
    // reference value. A gap of one or two minutes is bridged with a dashed line, a longer one stays open.
    const lineChart = (o) => {
      const H = o.h ?? 56,
        box = div().relative().w_full().h(u(H));
      if (o.cols)
        box.child(
          h_flex()
            .absolute()
            .top(0)
            .left(0)
            .size_full()
            .children(
              o.cols.map((s) =>
                div()
                  .flex_1()
                  .h_full()
                  .bg(s === "loss" ? LOSS : s === "none" ? UNMEASURED : C.white),
              ),
            ),
        );
      if (canPaint()) {
        const X = (x) => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(2)}%`,
          Y = (v) => `${(96 - Math.max(0, Math.min(1, v / o.max)) * 92).toFixed(2)}%`;
        const paint = (path, color) => box.child(window.paint_path(path.build(), color).absolute().top(0).left(0).size_full());
        if (o.grid)
          for (let g = o.grid; g < o.max; g += o.grid) {
            const y = Y(g);
            paint(PathBuilder.stroke(u(1)).dash_array([1, 3]).move_to("0%", y).line_to("100%", y), GRID);
          }
        if (o.base != null && o.base <= o.max) {
          const y = Y(o.base);
          paint(PathBuilder.stroke(u(1)).dash_array([3, 3]).move_to("0%", y).line_to("100%", y), C.warn);
        }
        for (const s of o.series) {
          const runs = [];
          let run = [];
          for (const p of s.pts) {
            if (!p || p.v == null) {
              if (run.length) runs.push(run);
              run = [];
            } else run.push(p);
          }
          if (run.length) runs.push(run);
          if (!runs.length) continue;
          let b = PathBuilder.stroke(u(1.5)),
            bridge = null;
          if (s.dash) b = b.dash_array(s.dash);
          runs.forEach((r, n) => {
            if (r.length === 1) b = b.move_to(X(r[0].x - 0.006), Y(r[0].v)).line_to(X(r[0].x + 0.006), Y(r[0].v));
            else
              r.forEach((p, i) => {
                b = i ? b.line_to(X(p.x), Y(p.v)) : b.move_to(X(p.x), Y(p.v));
              });
            const next = runs[n + 1],
              end = r[r.length - 1];
            if (next && next[0].i - end.i <= 3)
              bridge = (bridge ?? PathBuilder.stroke(u(1)).dash_array([2, 2]))
                .move_to(X(end.x), Y(end.v))
                .line_to(X(next[0].x), Y(next[0].v));
          });
          paint(b, s.color);
          if (bridge) paint(bridge, s.color);
        }
      }
      return bevel(u, "field", box, { pad: [2, 2], bg: C.white });
    };
    const series = (key, color, dash) => ({
      color,
      dash,
      pts: slots.map((b, i) => (b?.[key] == null ? null : { x: (i + 0.5) / HISTORY, v: b[key], i })),
    });
    const boxes = v_flex().gap(u(6)),
      lv = levels(d),
      [dx, dxBad] = diagnose(d);
    let problems = [];
    if (d && d.ramTotal) {
      const P = { 1: "Normal", 2: "Warning", 4: "Critical" },
        TP = { 0: "Nominal", 1: "Moderate", 2: "Heavy", 3: "Trapping", 4: "Sleeping" };
      const used = d.memFree == null ? pct(d.ramUsed, d.ramTotal) : 100 - d.memFree,
        memBad = used >= MEM_WARN || (d.pressure ?? 1) >= 4;
      const [t1, t2, t3] = tones();
      problems = [
        ["System", lv.sys],
        ["Programs", lv.procs],
        ["Network", lv.net],
        ["Temperature", lv.temp],
      ].filter(([, l]) => l[0] > 0);

      // 1. CPU, GPU, memory, swap, disk
      const sys = v_flex()
        .gap(u(4))
        .child(metric("CPU", d.cpu == null ? "--" : `${Math.round(d.cpu)}%`, d.cpu ?? 0))
        .child(metric("GPU busy", d.gpuBusy == null ? "--" : `${d.gpuBusy}%`, d.gpuBusy ?? 0))
        .child(
          metric(
            "GPU memory",
            d.gpuAlloc == null ? "--" : `${GB(d.gpuUse ?? 0)} / ${GB(d.gpuAlloc)} GB`,
            pct(d.gpuUse ?? 0, d.gpuAlloc ?? 0),
          ),
        );
      if (d.ramApp != null) {
        // What holds the memory, as Activity Monitor splits it; the rest is free or cached files.
        sys.child(
          v_flex()
            .gap(u(2))
            .child(
              h_flex()
                .justify_between()
                .child(T("Memory"))
                .child(
                  div()
                    .when(memBad, (e) => e.text_color(C.warnText))
                    .child(`${P[d.pressure] ?? "Normal"} · ${GB(d.ramUsed)} / ${GB(d.ramTotal)} GB`),
                ),
            )
            .child(
              h_flex()
                .h(u(16))
                .child(
                  stackBar([
                    { pct: pct(d.ramApp, d.ramTotal), color: memBad ? C.warn : t1 },
                    { pct: pct(d.ramWired, d.ramTotal), color: t2 },
                    { pct: pct(d.ramComp, d.ramTotal), color: t3 },
                  ]),
                ),
            )
            .child(
              legend([
                [memBad ? C.warn : t1, `App ${GB(d.ramApp)}`],
                [t2, `Wired ${GB(d.ramWired)}`],
                [t3, `Comp. ${GB(d.ramComp)}`],
              ]).child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_right()
                  .truncate()
                  .text_color(C.dim)
                  .child(`${d.memFree ?? Math.round(100 - used)}% free`),
              ),
            ),
        );
      } else sys.child(metric("Memory", `${P[d.pressure] ?? "Normal"} · ${d.memFree ?? Math.round(100 - used)}% free`, used, memBad, true));
      sys
        .child(
          metric("Swap", d.swapTotal ? `${MB(d.swapUsed)} / ${MB(d.swapTotal)} MB` : "Not used", pct(d.swapUsed ?? 0, d.swapTotal ?? 0)),
        )
        .child(metric("Disk", `${GB(d.diskFree)} GB free of ${GB(d.diskTotal)}`, pct(d.diskUsed, d.diskTotal)));
      boxes.child(section("System", lv.sys[0], lv.sys[1].join(" · ") || "CPU, memory, GPU, disk", sys));

      // 2. top programs
      if (d.procs) {
        const row = (id, a, right, bad) =>
          h_flex()
            .justify_between()
            .gap(u(6))
            .when(Boolean(bad), (e) => e.text_color(C.warnText))
            .child(div().id(id).flex_1().min_w(0).truncate().tooltip(a).child(a))
            .child(div().flex_none().child(right));
        const who = (x) => `${x.n}${x.c > 1 ? ` (${x.c})` : ""}`;
        const cpuRows = (d.procs.cpu ?? []).filter((x) => x.v >= 0.1).map((x, i) => row(`sys-proc-cpu-${i}`, who(x), `${x.v.toFixed(1)}%`, x.v >= 50));
        const sub = (s, right) => h_flex().justify_between().child(T(s).font_weight(700)).child(div().text_color(C.dim).child(right));
        boxes.child(
          section(
            "Programs",
            lv.procs[0],
            lv.procs[1].join(" · ") || "by app",
            v_flex()
              .gap(u(1))
              .child(sub("Top CPU", "% of all cores"))
              .children(cpuRows.length ? cpuRows : [note("No program above 0.1%")])
              .child(sub("Top memory", "resident"))
              .children((d.procs.mem ?? []).map((x, i) => row(`sys-proc-mem-${i}`, who(x), mem(x.v), x.v * 2 ** 20 >= d.ramTotal * 0.25))),
          ),
        );
      }

      // 3. network latency: router, internet and DNS on one chart
      const gwS = series("r", t1, STYLES[0]),
        inS = series("i", t2, STYLES[1]),
        dnS = series("d", t3, STYLES[2]);
      const peak = Math.max(0, ...[gwS, inS, dnS].flatMap((s) => s.pts.map((p) => p?.v ?? 0)));
      // 30 ms unless a probe goes past it: a home network's 2-10 ms then takes a third of the box, so its
      // changes show, while a gridline every 10 ms says what the height means.
      const max = nice(peak, [30, 50, 100, 200, 500, 1000]);
      const cols = slots.map((b) =>
        !b || (b.r == null && b.i == null && b.d == null && !(b.rl || b.il || b.dl))
          ? "none"
          : (b.rl ?? 0) > 0 || (b.il ?? 0) > 0 || (b.dl ?? 0) > 0
            ? "loss"
            : null,
      );
      const blocked = Boolean(d.router?.blocked);
      // One line per probe, opening with a sample of its line in the chart: the color and the style (solid,
      // dashed, dotted) are the chart's legend. The readings stay black; a value that is
      // wrong (no reply, a slow maximum, any loss; for DNS a slow average too) is bold. The parts do not shrink,
      // so a narrow panel cuts the line at its edge: the whole of it is the tooltip.
      const line = (id, n, name, addr, s, slowAvg) => {
        const [w, gap, count] = MARKS[n],
          color = tones()[n];
        const mark = h_flex()
          .flex_none()
          .w(u(14))
          .h(u(8))
          .items_center()
          .gap(u(gap))
          .children(Array.from({ length: count }, () => div().flex_none().w(u(w)).h(u(2)).bg(color)));
        const parts = !s
          ? [["no data", true]]
          : s.blocked
            ? [["no access", false]]
            : s.avg == null
              ? [["no reply", true], ["·"], [`loss ${s.loss}%`, s.loss > 0]]
              : [[ms(s.avg), slowAvg && s.avg > SLOW], [`(max ${ms(s.max)})`, (s.max ?? 0) > SLOW], ["·"], [`loss ${s.loss}%`, s.loss > 0]];
        const part = ([text, bad]) =>
          div()
            .flex_none()
            .when(Boolean(bad), (e) => e.font_weight(700))
            .child(text);
        return h_flex()
          .id(id)
          .gap(u(4))
          .items_center()
          .overflow_hidden()
          .tooltip(`${name} ${addr}  ${parts.map(([text]) => text).join(" ")}`)
          .child(mark)
          .child(part([name]))
          .child(part([addr]))
          .children(parts.map(part));
      };
      const grid = max / (max <= 50 ? 10 : max <= 200 ? 50 : max / 4);
      const net = v_flex()
        .gap(u(2))
        .child(lineChart({ series: [gwS, inS, dnS], max, h: NET_H, cols, base: SLOW, grid }))
        .child(axis(`-${HISTORY} min`, `0-${max} ms · grid ${max / grid} ms`, "now"))
        .child(
          h_flex()
            .gap(u(6))
            .items_center()
            .child(
              legend([
                [LOSS, "Packet loss"],
                [UNMEASURED, "Not measured"],
              ])
                .flex_1()
                .min_w(0)
                .text_color(C.dim),
            )
            .child(
              button(u, "sys-net", this.net ? "Turn off" : "Turn on", (_, c) => this.setNet(!this.net, c), {
                h: 18,
                pad: [0, 4],
                tooltip: this.net
                  ? "Stop pinging the router and 1.1.1.1 and querying DNS"
                  : "Ping the router and 1.1.1.1 and query DNS once a minute",
              }).flex_none(),
            ),
        );
      if (!this.net) net.child(note("Probes are off: no ping or DNS query is sent."));
      else if (d.inet) {
        net
          .child(line("sys-net-router", 0, "Router", d.gateway ?? "--", d.router))
          .child(line("sys-net-inet", 1, "Internet", "1.1.1.1", d.inet))
          .child(line("sys-net-dns", 2, "DNS", d.dnsServer ?? "--", d.dns, true));
        // Where the problem is: said once, in the header line. Here only when there is none.
        if (!dxBad) net.child(note(dx));
        if (blocked) net.child(note("Router ping needs Local Network access for Herdr (System Settings > Privacy & Security)."));
      }
      boxes.child(section("Network latency", lv.net[0], lv.net[1].join(" · ") || (this.net ? "every minute" : "off"), net));

      // 4. temperature
      boxes.child(
        section(
          "Temperature",
          lv.temp[0],
          lv.temp[1].join(" · ") || (TP[d.thermPressure] ?? "Nominal"),
          d.cpuTemp != null
            ? // The hottest CPU core, one bar per minute on a 0-110 °C scale: gray when warm (75+), red when hot (90+) or
              // when macOS itself says the Mac is under thermal pressure. Idle is about 40-55 °C, heavy work 70-95 °C.
              graph(
                "CPU temp",
                `${Math.round(d.cpuTemp)}°C · ${TP[d.thermPressure] ?? "Nominal"}`,
                d.cpuTemp >= HOT || (d.thermPressure ?? 0) >= 2,
                (b) => [b.c, (b.c ?? 0) >= HOT || (b.p ?? 0) >= 2, (b.c ?? 0) >= WARM || (b.p ?? 0) === 1],
                { max: 110, h: 28, scale: "0-110 °C · hot 90+" },
              )
            : graph(
                "Thermal",
                TP[d.thermPressure] ?? (d.therm < 100 ? `CPU limited to ${d.therm}%` : "Nominal"),
                (d.thermPressure ?? 0) >= 2 || d.therm < 100,
                (b) => [(b.p ?? 0) * 25, (b.p ?? 0) >= 2, (b.p ?? 0) === 1],
                { max: 100, h: 28, scale: "pressure" },
              ),
        ),
      );
    } else boxes.child(this.missing ? missing(u, pythonMissing(null)) : group(u, div().child(this.error || "Reading...")));
    // The header line: what is wrong now, worst first, or that all is well. For the network it says where the
    // problem likely is (diagnose) rather than "Loss". It is cut short in a narrow panel: its tooltip has it all.
    const worst = Math.max(0, ...problems.map(([, l]) => l[0]));
    const said = problems
      .sort((a, b) => b[1][0] - a[1][0])
      .map(([n, l]) => `${n}: ${n === "Network" && dxBad ? dx : l[1].join(", ")}`)
      .join("  ·  ");
    const summary = !d?.ramTotal
      ? null
      : h_flex()
          .gap(u(6))
          .items_center()
          .px(u(4))
          .py(u(2))
          .when(worst > 0, flag(worst))
          .when(!worst, (e) => e.text_color(C.dim))
          .child(
            div()
              .id("sys-summary")
              .flex_1()
              .min_w(0)
              .truncate()
              .when(worst > 0, (e) => e.tooltip(said))
              .child(worst ? `${worst > 1 ? "⚠" : "!"} ${said}` : "✓ All normal"),
          );
    // Header: the machine and a standard 75 x 23 button; the details sit in the status bar, as in a Win98 window.
    const body = v_flex()
      .size_full()
      .min_h(0)
      .p(u(6))
      .gap(u(6))
      .child(
        h_flex()
          .gap(u(6))
          .items_center()
          .child(win98Icon(u, "computer", 16))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(
                div()
                  .id("sys-chip")
                  .truncate()
                  .font_weight(700)
                  .tooltip(d?.chip || d?.model || "This Mac")
                  .child(d?.chip || d?.model || "This Mac"),
              )
              .child(
                div()
                  .truncate()
                  .child(d?.model && d.ramTotal ? `${d.model} \u00b7 ${GB(d.ramTotal)} GB RAM` : "Reading..."),
              ),
          )
          .child(button(u, "sys-refresh", "Refresh", (_, c) => this.refresh(c), { w: 75, h: 23, disabled: this.busy })),
      )
      .when(Boolean(summary), (el) => el.child(summary))
      .child(div().id("sys-rows").flex_1().min_h(0).overflow_y_scrollbar().child(boxes))
      .when(Boolean(this.error && d), (el) => el.child(div().id("sys-error").text_color(C.warnText).truncate().tooltip(this.error).child(this.error)))
      .child(
        statusBar(u, [
          d?.diskFree != null ? `${GB(d.diskFree)} GB free on ${d.vol ?? "Macintosh HD"}` : "",
          [this.busy ? "Updating..." : d?.ms != null ? `15 s · ${d.ms} ms` : "Every 15 sec", 84],
          [d?.time ?? "--:--:--", 52],
        ]),
      );
    return page(u, body);
  }
}
