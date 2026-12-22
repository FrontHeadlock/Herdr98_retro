// The System tab: this Mac's CPU, memory, GPU, disk, top programs, network latency and temperature.
// One /usr/bin/python3 script (measure.js) with separate jobs: the quick readings (CPU from the kernel's tick
// counters, compared with the reading before; vm_stat, sysctl, memory_pressure, ioreg for the Apple GPU, the Data
// volume, ps for the top programs, and the temperature), the network probes (router and 1.1.1.1 ping, three DNS
// queries to the Mac's DNS server), and once the model and volume names.
// When (measure.js, due): the quick readings every 15 s while the System tab is in view, else only the
// temperature once a minute; the network probes once a minute for as long as the layout runs, whatever tab is
// shown, so no graph has holes.
// The probes are all that leaves the Mac, and the Network box has a button that turns them off in every window
// (shared desk98.probes = "off"): then no ping or DNS query is sent and the box says so.
// Four boxes, each with a title strip that turns olive (warning) or red (problem), and a line under the header that
// names what is wrong, so a glance says where to look (levels.js decides, parts.js draws):
//   System       CPU, GPU, memory, swap, disk: readings only, no history
//   Programs     the three busiest and the three largest, by app (every helper of an app counts as that app)
//   Network      router, internet and DNS on one chart, the worst of each minute for the last 30
//   Temperature  the hottest CPU die a minute, with macOS's thermal pressure level
// Hidden, the tab measures but does not redraw. The order of the boxes is the Windows build's (Herdr-win98, F6).

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, shared, setShared } from "herdr";
import { C, unit, button, group, statusBar, page, win98Icon, missing, findBlock } from "../w98.js";
import { noPython, pythonMissing } from "../python.js";
import { SCRIPT, cpuPercent, due } from "./measure.js";
import { MEMORY, diagnose, heat, hogsCpu, hogsMemory, levels, megabytes, memoryUsed, percent } from "./levels.js";
import { PROBES, columnLegend, flag, heatChart, memoryBar, metric, networkChart, note, probeRow, programHead, programRow, section } from "./parts.js";

const HISTORY = 30; // minutes in the graphs
const MEMORY_PRESSURE = { 1: "Normal", 2: "Warning", 4: "Critical" };
const THERMAL_PRESSURE = ["Nominal", "Moderate", "Heavy", "Trapping", "Sleeping"];

const GB = (bytes) => (bytes / 2 ** 30).toFixed(1), MB = (bytes) => Math.round(bytes / 2 ** 20);
const minute = (t) => Math.floor(t / 60000);

export default class SystemTab extends View {
  init(_, cx) {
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
    this.net = shared("desk98.probes") !== "off";
    try {
      this.hist = JSON.parse(localStorage.getItem("hist") || "{}");
    } catch {
      this.hist = {};
    }
    // What is due is decided in measure.js.
    cx.timer.every(1000, (c) => this.tick(c));
  }
  tick(cx, force = false) {
    const net = shared("desk98.probes") !== "off"; // another window may have turned them off or on
    if (net !== this.net) this.setNet(net, cx);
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
  // ms (null when it failed), rl/il/dl = loss %, c = hottest CPU die °C, p = macOS thermal pressure (0 nominal
  // .. 4). Kept for HISTORY minutes in the mod's localStorage.
  record(d, at) {
    const k = minute(at),
      b = (this.hist[k] ??= { r: null, i: null, d: null, rl: 0, il: 0, dl: 0, c: null, p: 0 });
    const put = (x, v, l) => {
      if (x && !x.blocked) {
        if (x.avg != null) b[v] = Math.max(b[v] ?? 0, x.max ?? x.avg);
        b[l] = Math.max(b[l] ?? 0, x.loss);
      }
    };
    put(d.router, "r", "rl");
    put(d.inet, "i", "il");
    put(d.dns, "d", "dl");
    if (d.cpuTemp != null) b.c = Math.max(b.c ?? 0, d.cpuTemp);
    b.p = Math.max(b.p ?? 0, d.thermPressure ?? 0);
    for (const key of Object.keys(this.hist)) if (+key <= minute(Date.now()) - HISTORY) delete this.hist[key];
    try {
      localStorage.setItem("hist", JSON.stringify(this.hist));
    } catch { /* storage is full or off: the graphs start over after a restart */ }
  }
  closed() {
    return Boolean(findBlock("space-tools")?.hidden);
  }
  shown() {
    if (this.closed()) return false;
    // Only the tab matters: macOS reports the window as not visible whenever another app (a fullscreen game)
    // is in front, even on another display, and the panel then froze on its first reading.
    return (findBlock("panel-body")?.active ?? "explorer") === "desk";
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
    setShared("desk98.probes", on ? "on" : "off");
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
    const read = Boolean(d?.ramTotal), state = levels(d), network = diagnose(d);
    const boxes = read
      ? [this.machine(u, d, state.system), d.procs && this.programs(u, d, state.programs), this.network(u, d, state.network, network), this.temperature(u, d, state.temperature)].filter(Boolean)
      : [this.missing ? missing(u, pythonMissing(null)) : group(u, div().child(this.error || "Reading..."))];
    const body = v_flex().size_full().min_h(0).p(u(6)).gap(u(6))
      .child(this.header(u, d))
      .when(read, (el) => el.child(this.summary(u, state, network)))
      .child(div().id("sys-rows").flex_1().min_h(0).overflow_y_scrollbar().child(v_flex().gap(u(6)).children(boxes)))
      .when(Boolean(this.error && d), (el) => el.child(div().id("sys-error").text_color(C.warnText).truncate().tooltip(this.error).child(this.error)))
      .child(statusBar(u, [
        d?.diskFree != null ? `${GB(d.diskFree)} GB free on ${d.vol ?? "Macintosh HD"}` : "",
        [this.busy ? "Updating..." : d?.ms != null ? `15 s · ${d.ms} ms` : "Every 15 sec", 84],
        [d?.time ?? "--:--:--", 52],
      ]));
    return page(u, body);
  }

  // The machine and a standard 75 x 23 button; the details are in the status bar, as in a Win98 window.
  header(u, d) {
    const name = d?.chip || d?.model || "This Mac";
    return h_flex().gap(u(6)).items_center()
      .child(win98Icon(u, "computer", 16))
      .child(v_flex().flex_1().min_w(0)
        .child(div().id("sys-chip").truncate().font_weight(700).tooltip(name).child(name))
        .child(div().truncate().child(d?.model && d.ramTotal ? `${d.model} · ${GB(d.ramTotal)} GB RAM` : "Reading...")))
      .child(button(u, "sys-refresh", "Refresh", (_, c) => this.refresh(c), { w: 75, h: 23, disabled: this.busy }));
  }

  // What is wrong now, worst first, or that all is well. For the network it says where the problem likely is rather
  // than "Loss". It is cut short in a narrow panel: its tooltip has it all.
  summary(u, state, [where, trouble]) {
    const wrong = [["System", state.system], ["Programs", state.programs], ["Network", state.network], ["Temperature", state.temperature]]
      .filter(([, box]) => box.level > 0).sort((a, b) => b[1].level - a[1].level);
    const worst = wrong[0]?.[1].level ?? 0;
    const said = wrong.map(([name, box]) => `${name}: ${name === "Network" && trouble ? where : box.why.join(", ")}`).join("  ·  ");
    return h_flex().gap(u(6)).items_center().px(u(4)).py(u(2))
      .when(worst > 0, flag(worst))
      .when(!worst, (e) => e.text_color(C.dim))
      .child(div().id("sys-summary").flex_1().min_w(0).truncate()
        .when(worst > 0, (e) => e.tooltip(said))
        .child(worst ? `${worst > 1 ? "⚠" : "!"} ${said}` : "✓ All normal"));
  }

  machine(u, d, state) {
    const used = memoryUsed(d), tight = used >= MEMORY || d.pressure >= 4;
    const memory = memoryBar(u, `${MEMORY_PRESSURE[d.pressure] ?? "Normal"} · ${GB(d.ramUsed)} / ${GB(d.ramTotal)} GB`, tight, [
      [`App ${GB(d.ramApp)}`, percent(d.ramApp, d.ramTotal), tight ? C.warn : C.navy],
      [`Wired ${GB(d.ramWired)}`, percent(d.ramWired, d.ramTotal), C.blue],
      [`Comp. ${GB(d.ramComp)}`, percent(d.ramComp, d.ramTotal), C.mid],
    ], `${d.memFree ?? Math.round(100 - used)}% free`);
    return section(u, "System", state, "CPU, memory, GPU, disk", v_flex().gap(u(4))
      .child(metric(u, "CPU", d.cpu == null ? "--" : `${Math.round(d.cpu)}%`, d.cpu ?? 0))
      .child(metric(u, "GPU busy", d.gpuBusy == null ? "--" : `${d.gpuBusy}%`, d.gpuBusy ?? 0))
      .child(metric(u, "GPU memory", d.gpuAlloc == null ? "--" : `${GB(d.gpuUse ?? 0)} / ${GB(d.gpuAlloc)} GB`, percent(d.gpuUse, d.gpuAlloc)))
      .child(memory)
      .child(metric(u, "Swap", d.swapTotal ? `${MB(d.swapUsed)} / ${MB(d.swapTotal)} MB` : "Not used", percent(d.swapUsed, d.swapTotal)))
      .child(metric(u, "Disk", `${GB(d.diskFree)} GB free of ${GB(d.diskTotal)}`, percent(d.diskUsed, d.diskTotal))));
  }

  programs(u, d, state) {
    const name = (p) => (p.c > 1 ? `${p.n} (${p.c})` : p.n); // how many processes were added up
    const busy = d.procs.cpu.filter((p) => p.v >= 0.1);
    return section(u, "Programs", state, "by app", v_flex().gap(u(1))
      .child(programHead("Top CPU", "% of all cores"))
      .children(busy.length ? busy.map((p, i) => programRow(u, `sys-proc-cpu-${i}`, name(p), `${p.v.toFixed(1)}%`, hogsCpu(p))) : [note("No program above 0.1%")])
      .child(programHead("Top memory", "resident"))
      .children(d.procs.mem.map((p, i) => programRow(u, `sys-proc-mem-${i}`, name(p), megabytes(p.v), hogsMemory(p, d)))));
  }

  // The last HISTORY minutes, oldest first; undefined where nothing was measured.
  minutes() {
    const now = minute(Date.now());
    return Array.from({ length: HISTORY }, (_, n) => this.hist[now - HISTORY + 1 + n]);
  }

  network(u, d, state, [where, trouble]) {
    const [router, internet, dns] = PROBES;
    const box = v_flex().gap(u(2))
      .children(networkChart(u, this.minutes()))
      .child(h_flex().gap(u(6)).items_center()
        .child(columnLegend(u))
        .child(button(u, "sys-net", this.net ? "Turn off" : "Turn on", (_, c) => this.setNet(!this.net, c), {
          h: 18, pad: [0, 4],
          tooltip: this.net ? "Stop pinging the router and 1.1.1.1 and querying DNS" : "Ping the router and 1.1.1.1 and query DNS once a minute",
        }).flex_none()));
    if (!this.net) box.child(note("Probes are off: no ping or DNS query is sent."));
    else if (d.inet) {
      box.child(probeRow(u, "sys-net-router", router, d.gateway ?? "--", d.router))
        .child(probeRow(u, "sys-net-inet", internet, "1.1.1.1", d.inet))
        .child(probeRow(u, "sys-net-dns", dns, d.dnsServer ?? "--", d.dns));
      // Where the problem is: said once, in the header line. Here only when there is none.
      if (!trouble) box.child(note(where));
      if (d.router?.blocked) box.child(note("Router ping needs Local Network access for Herdr (System Settings > Privacy & Security)."));
    }
    return section(u, "Network latency", state, this.net ? "every minute" : "off", box);
  }

  // The hottest CPU die a minute, on 0-110 °C: idle is about 40-55, heavy work 70-95. Where it cannot be read
  // (an Intel Mac), macOS's thermal pressure instead.
  temperature(u, d, state) {
    const pressure = THERMAL_PRESSURE[d.thermPressure], minutes = this.minutes();
    const chart = d.cpuTemp != null
      ? { label: "CPU temp", value: `${Math.round(d.cpuTemp)}°C · ${pressure ?? "Nominal"}`, hot: heat(d.cpuTemp, d.thermPressure) === 2,
        points: minutes.map((m) => [m?.c, heat(m?.c, m?.p)]), max: 110, scale: "0-110 °C · hot 90+" }
      : { label: "Thermal", value: pressure ?? (d.therm < 100 ? `CPU limited to ${d.therm}%` : "Nominal"), hot: d.thermPressure >= 2 || d.therm < 100,
        points: minutes.map((m) => [m && (m.p ?? 0) * 25, heat(null, m?.p)]), max: 100, scale: "pressure" };
    return section(u, "Temperature", state, pressure ?? "Nominal", heatChart(u, chart));
  }
}
