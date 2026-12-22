// What the Usage tab's trend draws for one quota window, from its history samples: % used over time, how much
// was used in each slot of the range, and how much in the last hour, in the current window and in the range.
//
// Samples are [ms, displayPercent]; `used` says whether displayPercent is % used (else % left). Everything here
// is % used. The current window's start (resetsAt - windowMinutes) is a known point at 0 % used, so a burst that
// happened while nothing was recording (the app closed, the statusLine cache not refreshed) still shows: the
// rise from that start to the first sample is spread over the time between, marked as estimated.
// Only a rise above the highest % seen since the last reset counts: two sources that disagree (the statusLine
// cache and the app, a minute apart) make the line go up and down, and each climb back is not new use. A reset
// is the window's start, or a fall to under half of that highest %.

const MIN = 60000;
export const RANGES = [["1h", 60 * MIN], ["6h", 360 * MIN], ["24h", 1440 * MIN], ["7d", 7 * 1440 * MIN], ["30d", 30 * 1440 * MIN]];
// Slots per range: 1 min, 5 min, 15 min, 2 h, 12 h.
export const SLOTS = { "1h": 60, "6h": 72, "24h": 96, "7d": 84, "30d": 60 };
// Two samples further apart than this did not see what happened between them (sampling is once a minute,
// five in older history).
export const GAP = 12 * MIN;

export const spanOf = (range) => (RANGES.find(([k]) => k === range) ?? RANGES[2])[1];
export const slotLabel = (range) => ({ "1h": "1 min", "6h": "5 min", "24h": "15 min", "7d": "2 h", "30d": "12 h" })[range] ?? "slot";

/** The samples up to now as % used, sorted, with the current window's start added at 0 % when it is known. */
export function usedPoints(samples, used, windowStart, now = Infinity) {
  const pts = (samples ?? []).filter((s) => Array.isArray(s) && s[0] <= now && Number.isFinite(s[0]) && Number.isFinite(s[1]))
    .map(([t, v]) => ({ t, u: used ? v : 100 - v })).sort((a, b) => a.t - b.t);
  if (Number.isFinite(windowStart) && !pts.some((p) => Math.abs(p.t - windowStart) < MIN)) {
    pts.push({ t: windowStart, u: 0, start: true });
    pts.sort((a, b) => a.t - b.t);
  }
  return pts;
}

/** For each sample after the first, the % used it adds: how far it goes above the highest % since the last reset. */
export function rises(pts) {
  const out = [0];
  let high = pts[0]?.u ?? 0;
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i];
    if (b.start || b.u < high / 2) { out.push(0); high = b.u; continue; }
    out.push(Math.max(0, b.u - high));
    high = Math.max(high, b.u);
  }
  return out;
}

/** % used between t0 and t1: the rises between samples, a pair that crosses an edge counted pro rata. */
export function usedBetween(pts, t0, t1) {
  const r = rises(pts);
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = r[i];
    if (d <= 0 || b.t <= t0 || a.t >= t1 || b.t === a.t) continue;
    const lo = Math.max(a.t, t0), hi = Math.min(b.t, t1);
    sum += d * (hi - lo) / (b.t - a.t);
  }
  return sum;
}

/**
 * The range cut into n slots: for each, `used` (% used in it), `est` (true when part of it comes from a gap
 * that nothing recorded) and `seen` (a sample or a short step between samples falls in it).
 */
export function slots(pts, now, span, n) {
  const from = now - span, w = span / n;
  const out = Array.from({ length: n }, () => ({ used: 0, est: false, seen: false }));
  const at = (t) => Math.min(n - 1, Math.max(0, Math.floor((t - from) / w)));
  for (const p of pts) if (p.t >= from && p.t <= now && !p.start) out[at(p.t)].seen = true;
  const r = rises(pts);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (b.t <= from || a.t >= now) continue;
    const gap = b.t - a.t, d = r[i];
    if (gap <= GAP) {
      out[at(b.t)].used += d * (Math.min(b.t, now) - Math.max(a.t, from)) / (gap || 1);
      for (let k = at(Math.max(a.t, from)); k <= at(Math.min(b.t, now)); k++) out[k].seen = true;
      continue;
    }
    // A long gap: spread the rise evenly over it, and say so.
    if (d <= 0) continue;
    for (let k = at(Math.max(a.t, from)); k <= at(Math.min(b.t, now)); k++) {
      const lo = Math.max(a.t, from + k * w), hi = Math.min(b.t, from + (k + 1) * w);
      if (hi <= lo) continue;
      out[k].used += d * (hi - lo) / gap;
      out[k].est = true;
    }
  }
  return out;
}

/** The line: points inside the range (with the one before it, clipped to its edge); `gap` marks a step over a long gap. */
export function line(pts, now, span) {
  const from = now - span, out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], prev = pts[i - 1];
    if (p.t < from) continue;
    if (!out.length && prev) {
      const u = prev.u + (p.u - prev.u) * (from - prev.t) / (p.t - prev.t || 1);
      out.push({ x: 0, u: p.u >= prev.u ? u : prev.u, gap: false });
    }
    out.push({ x: (p.t - from) / span, u: p.u, gap: Boolean(prev) && p.t - prev.t > GAP });
  }
  return out;
}
