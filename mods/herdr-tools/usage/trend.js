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

import { DETAIL_MS } from "./history.js";

const MIN = 60000;
export const RANGES = [["1h", 60 * MIN], ["6h", 360 * MIN], ["24h", 1440 * MIN], ["7d", 7 * 1440 * MIN], ["30d", 30 * 1440 * MIN]];
// Slots per range: 1 min, 5 min, 15 min, 2 h, 12 h.
export const SLOTS = { "1h": 60, "6h": 72, "24h": 96, "7d": 84, "30d": 60 };
// Two samples further apart than this did not see what happened between them (sampling is once a minute,
// five in older history). Past DETAIL_MS the history keeps one sample an hour: two of those are up to 2 h apart.
export const GAP = 12 * MIN;
const unseen = (a, b, now) => b.t - a.t > (now - b.t > DETAIL_MS ? 120 * MIN : GAP);
/** The line's points stand at least this far apart, in parts of its width: about a pixel. */
const STEP = 0.003;

export const spanOf = (range) => (RANGES.find(([k]) => k === range) ?? RANGES[2])[1];
export const slotLabel = (range) => ({ "1h": "1 min", "6h": "5 min", "24h": "15 min", "7d": "2 h", "30d": "12 h" })[range] ?? "slot";

/**
 * The samples up to now, in order: { t, u (% used), d (the % used it adds: how far it goes above the highest % since
 * the last reset) }, with the current window's start added at 0 % when it is known.
 */
export function usedPoints(samples, used, windowStart, now = Infinity) {
  const pts = [];
  let sorted = true, near = !Number.isFinite(windowStart);
  for (const s of samples ?? []) {
    if (!Array.isArray(s) || !(s[0] <= now) || !Number.isFinite(s[0]) || !Number.isFinite(s[1])) continue;
    if (pts.length && s[0] < pts[pts.length - 1].t) sorted = false;
    if (Math.abs(s[0] - windowStart) < MIN) near = true;
    pts.push({ t: s[0], u: used ? s[1] : 100 - s[1], d: 0 });
  }
  if (!near) {
    if (pts.length && windowStart < pts[pts.length - 1].t) sorted = false;
    pts.push({ t: windowStart, u: 0, d: 0, start: true });
  }
  if (!sorted) pts.sort((a, b) => a.t - b.t);
  let high = pts[0]?.u ?? 0;
  for (const p of pts) {
    if (p.start || p.u < high / 2) high = p.u;
    else if (p.u > high) { p.d = p.u - high; high = p.u; }
  }
  return pts;
}

/** % used between t0 and t1: the rises between samples, a pair that crosses an edge counted pro rata. */
export function usedBetween(pts, t0, t1) {
  let sum = 0;
  for (let i = pts.length - 1; i > 0 && pts[i].t > t0; i--) {
    const a = pts[i - 1], b = pts[i], d = b.d;
    if (d <= 0 || a.t >= t1 || b.t === a.t) continue;
    const lo = Math.max(a.t, t0), hi = Math.min(b.t, t1);
    sum += d * (hi - lo) / (b.t - a.t);
  }
  return sum;
}

/**
 * The range up to now, the last there is in `pts`, cut into n slots: for each, `used` (% used in it), `est` (true when part of it comes from a gap
 * that nothing recorded) and `seen` (a sample or a short step between samples falls in it).
 */
export function slots(pts, now, span, n) {
  const from = now - span, w = span / n;
  const out = Array.from({ length: n }, () => ({ used: 0, est: false, seen: false }));
  for (let i = 0, first = 0, last = 0; i < pts.length; i++, first = last) { // the slots of the point before and of this one
    const a = pts[i - 1], b = pts[i];
    if (b.t < from) continue;
    last = Math.min(n - 1, Math.floor((b.t - from) / w));
    if (!b.start) out[last].seen = true;
    if (!a) continue;
    const gap = b.t - a.t;
    if (!unseen(a, b, now)) {
      out[last].used += b.d * (b.t - Math.max(a.t, from)) / (gap || 1);
      for (let k = first; k <= last; k++) out[k].seen = true;
    } else if (b.d > 0) {
      // A long gap: spread the rise evenly over it, and say so.
      for (let k = first; k <= last; k++) {
        const lo = Math.max(a.t, from + k * w), hi = Math.min(b.t, from + (k + 1) * w);
        if (hi <= lo) continue;
        out[k].used += b.d * (hi - lo) / gap;
        out[k].est = true;
      }
    }
  }
  return out;
}

/**
 * The line: points inside the range (with the one before it, clipped to its edge); `gap` marks a step over a long gap.
 * Points closer than STEP are left out, but for the two ends of a gap or a fall (a reset) and the last one.
 */
export function line(pts, now, span) {
  const from = now - span, out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], prev = pts[i - 1], next = pts[i + 1], x = (p.t - from) / span;
    if (x < 0) continue;
    if (!out.length && prev) {
      const u = prev.u + (p.u - prev.u) * (from - prev.t) / (p.t - prev.t || 1);
      out.push({ x: 0, u: p.u >= prev.u ? u : prev.u, gap: false });
    }
    const gap = Boolean(prev) && unseen(prev, p, now);
    if (gap || !out.length || !next || x - out[out.length - 1].x >= STEP || p.u < prev?.u || next.u < p.u || unseen(p, next, now)) out.push({ x, u: p.u, gap });
  }
  return out;
}

/**
 * All a graph shows of one window's samples over a range: { from, span, cells: slots(), drawn: line(), and the % used
 * in the last hour, in the range and since `start` (when the window began, null: not known) }.
 */
export function trend(samples, used, start, range, now) {
  const points = usedPoints(samples, used, start, now), span = spanOf(range), from = now - span;
  return {
    from, span, cells: slots(points, now, span, SLOTS[range]), drawn: line(points, now, span),
    hour: usedBetween(points, now - 60 * MIN, now), whole: usedBetween(points, from, now), window: start === null ? null : usedBetween(points, start, now),
  };
}
