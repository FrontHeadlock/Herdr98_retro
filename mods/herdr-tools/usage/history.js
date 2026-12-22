// The usage history's shape and size: pure, so `node --test` can run it (history.test.mjs). main.js holds the
// file calls. history.json is { version: 1, at, series: { "<family>|<account>|<tag>": [[ms, percent], ...] } }.
// A series keeps every sample (one a minute) of the last 48 h, then one an hour, up to 30 days: about 72 KiB for
// a Mac that never sleeps. Herdr's readTextFile reads at most 1 MiB, so a file past that could never be read
// back: serialize() keeps it under BUDGET by shortening the detailed part when there are many series.

export const SAMPLE_MS = 60 * 1000;
/** The file is written this often, not at every sample: it is rewritten whole each time. */
export const SAVE_MS = 5 * 60 * 1000;
export const DETAIL_MS = 48 * 3600 * 1000, KEEP_MS = 30 * 24 * 3600 * 1000;
/** Characters (bytes, but for the few letters outside ASCII an account's name may hold): well under 1 MiB. */
export const BUDGET = 900 * 1024;
const HOUR = 3600 * 1000;
// Tried in turn until the text fits: hours of one-a-minute detail.
const DETAILS = [48, 24, 12, 6, 3, 1].map((h) => h * HOUR);

/** The file's text as a history. What is not one starts over: no file, or a damaged one, and a series that is no list. */
export function parse(text) {
  let h = null;
  try { h = JSON.parse(text); } catch { /* damaged: the next save replaces it */ }
  return { version: 1, at: Number(h?.at) || 0, series: Object.fromEntries(Object.entries(h?.series ?? {}).filter(([, points]) => Array.isArray(points))) };
}

/** One series thinned: all of the last `detail` ms, the last sample of each hour before that, none older than `keep`. */
export function thin(points, now, detail = DETAIL_MS, keep = KEEP_MS) {
  const kept = [], hours = new Map();
  for (const pt of points) {
    if (now - pt[0] > keep) continue;
    if (now - pt[0] <= detail) kept.push(pt);
    else hours.set(Math.floor(pt[0] / HOUR), pt);
  }
  return [...hours.values(), ...kept].sort((a, b) => a[0] - b[0]);
}

/** Thins every series of `history` in place and drops the ones left empty. */
export function prune(history, now, detail = DETAIL_MS, keep = KEEP_MS) {
  for (const [key, points] of Object.entries(history.series)) {
    const next = thin(points, now, detail, keep);
    if (next.length) history.series[key] = next; else delete history.series[key];
  }
  return history;
}

/**
 * `history` as the text to save, within `budget`: thinned in place as usual, and with a shorter detailed part
 * (24 h, 12 h ... 1 h) only when it would not fit otherwise; past that, a week of hourly samples instead of 30 days.
 */
export function serialize(history, now, budget = BUDGET) {
  for (const detail of DETAILS) {
    const text = JSON.stringify(prune(history, now, detail));
    if (text.length <= budget) return text;
  }
  return JSON.stringify(prune(history, now, DETAILS.at(-1), 7 * 24 * HOUR));
}
