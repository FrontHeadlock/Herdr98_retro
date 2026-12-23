// What the System tab's readings mean: how bad each of its boxes is, and where a network problem likely is.
// Pure, so `node --test` can run it (levels.test.mjs). `d` is what measure.js printed, one job laid over another.

/** Busy percent from which a bar is red; used percent from which memory is a problem; °C; ms. */
export const BUSY = 85, MEMORY = 70, WARM = 75, HOT = 90, SLOW = 100;
/** One program is named when it takes this percent of all cores, or this part of the memory. */
const HOG_CPU = 50, HOG_MEMORY = 0.25;

export const percent = (part, whole) => (whole ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0);
export const megabytes = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/** Used memory in percent: macOS's own figure when it gave one. */
export const memoryUsed = (d) => (d.memFree == null ? percent(d.ramUsed, d.ramTotal) : 100 - d.memFree);
export const hogsCpu = (program) => program.v >= HOG_CPU;
export const hogsMemory = (program, d) => program.v * 2 ** 20 >= d.ramTotal * HOG_MEMORY;

/** 0 fine, 1 warm, 2 hot, from the hottest CPU die (°C, null when it cannot be read) and macOS's thermal pressure. */
export function heat(celsius, pressure) {
  if ((celsius ?? 0) >= HOT || (pressure ?? 0) >= 2) return 2;
  return (celsius ?? 0) >= WARM || pressure === 1 ? 1 : 0;
}

/** Where a network problem likely is, from the latest probes: [sentence, whether it is a problem]. */
export function diagnose(d) {
  if (!d?.inet) return ["Waiting for the first network reading", false];
  const bad = (s) => s.loss > 0 || (s.max ?? 0) > SLOW;
  const router = d.router && !d.router.blocked ? d.router : null, { inet, dns } = d;
  if (router && router.loss >= 100 && inet.loss === 0) return ["Router does not answer ping, internet is fine (ICMP may be blocked)", false];
  if (router && bad(router) && bad(inet)) return ["Local side is unstable (Wi-Fi or router): both router and internet are bad", true];
  if (bad(inet)) return [router ? "Router is fine, internet is bad: the line or the ISP" : "Internet is bad (router not measured)", true];
  if (router && bad(router)) return ["Router is slow, internet is fine: check the Wi-Fi signal or the router's load", true];
  if (dns && (dns.loss > 0 || (dns.avg ?? 0) > SLOW)) return ["Ping is fine but DNS is slow or failing: check the DNS server", true];
  return ["Network looks normal", false];
}

/** How bad each box is: { level: 0 fine, 1 warning, 2 problem, why: [short reasons] }. */
export function levels(d) {
  const boxes = { system: { level: 0, why: [] }, programs: { level: 0, why: [] }, network: { level: 0, why: [] }, temperature: { level: 0, why: [] } };
  const flag = (box, level, why) => {
    boxes[box].level = Math.max(boxes[box].level, level);
    boxes[box].why.push(why);
  };
  if (!d?.ramTotal) return boxes;

  if (d.cpu > BUSY) flag("system", 1, `CPU ${Math.round(d.cpu)}%`);
  if (d.gpuBusy > BUSY) flag("system", 1, `GPU ${d.gpuBusy}%`);
  const used = memoryUsed(d);
  if (d.pressure >= 4) flag("system", 2, "Memory pressure critical");
  else if (d.pressure >= 2) flag("system", 1, "Memory pressure");
  else if (used >= MEMORY) flag("system", 1, `Memory ${Math.round(used)}% used`);
  if (d.swapTotal && d.swapUsed / d.swapTotal > 0.75) flag("system", 1, "Swap nearly full");
  const disk = percent(d.diskUsed, d.diskTotal);
  if (disk > 90) flag("system", disk > 95 ? 2 : 1, `Disk ${Math.round(disk)}% full`);

  const [busiest] = d.procs?.cpu ?? [], [largest] = d.procs?.mem ?? [];
  if (busiest && hogsCpu(busiest)) flag("programs", 1, `${busiest.n} ${busiest.v.toFixed(0)}% CPU`);
  if (largest && hogsMemory(largest, d)) flag("programs", 1, `${largest.n} ${megabytes(largest.v)}`);

  if (d.inet) {
    const router = d.router && !d.router.blocked ? d.router : null;
    const probes = [router, d.inet, d.dns].filter(Boolean);
    // A router that answers no ping at all while the internet is fine blocks ping: not a loss.
    const silent = router?.loss >= 100 && d.inet.loss === 0;
    if (probes.some((s) => s.loss > 0 && !(s === router && silent))) flag("network", 2, "Loss");
    else if (probes.some((s) => (s.max ?? 0) > SLOW) || (d.dns?.avg ?? 0) > SLOW) flag("network", 1, "Slow");
  }

  const hot = heat(d.cpuTemp, d.thermPressure);
  if (hot) flag("temperature", hot, d.cpuTemp != null ? `CPU ${Math.round(d.cpuTemp)}°C` : "Thermal pressure");
  return boxes;
}
