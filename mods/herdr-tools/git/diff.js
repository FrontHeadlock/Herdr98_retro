// What `git diff` prints for one file, as rows to draw one under the other, with the words that changed inside
// a changed line. Adapted from Herdr Power Tools' git-diff mod (diff.js, Apache-2.0, see NOTICE): the parser, the
// row builder and the word comparison, without its side-by-side rows, expandable gaps and hunk patches.
// Nothing here touches the app, so it runs under `node --test` (diff.test.mjs).

// The most lines of one file's diff that are kept, and the longest line.
export const MOST = 6000, LONG = 2000;

// Text draws a tab as nothing: each is padded to the next 4-column stop.
export const untab = (text) => (text.includes("\t") ? text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4)) : text);
export const showLine = (text) => untab(text.length > LONG ? `${text.slice(0, LONG)}…` : text);

/**
 * A file's diff as git prints it: { hunks, binary, cut, conflict }. A hunk is { old, oldCount, next, nextCount
 * (line numbers and counts on each side), note (what git says after the @@), lines: [{ kind: " " | "+" | "-",
 * text }] }. `cut`: the diff was longer than MOST lines. `conflict`: a combined diff (@@@), which has no rows.
 */
export function parse(text) {
  const out = { hunks: [], binary: false, cut: false, conflict: false };
  let hunk = null, count = 0;
  for (const line of String(text ?? "").split("\n")) {
    // A file with Windows line ends: the \r is not something to show.
    const raw = line.endsWith("\r") ? line.slice(0, -1) : line;
    if (raw.startsWith("@@@")) { out.conflict = true; hunk = null; continue; }
    if (raw.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(raw);
      if (!m) continue;
      hunk = { old: Number(m[1]), oldCount: Number(m[2] ?? 1), next: Number(m[3]), nextCount: Number(m[4] ?? 1), note: m[5], lines: [] };
      out.hunks.push(hunk);
      continue;
    }
    if (!hunk) {
      if (raw.startsWith("Binary files ") || raw.startsWith("GIT binary patch")) out.binary = true;
      continue;
    }
    const kind = raw[0];
    // "\ No newline at end of file" is about the line before it, and is not a line.
    if (kind !== " " && kind !== "+" && kind !== "-") continue;
    if (++count > MOST) { out.cut = true; break; }
    hunk.lines.push({ kind, text: showLine(raw.slice(1)) });
  }
  return out;
}

/** How many lines a parsed diff adds and removes: { add, del }. */
export function counts(d) {
  let add = 0, del = 0;
  for (const h of d.hunks ?? []) for (const l of h.lines) { if (l.kind === "+") add++; else if (l.kind === "-") del++; }
  return { add, del };
}

/** A file git doesn't have yet, as one hunk of added lines. */
export function added(text) {
  const all = text.replace(/\r?\n$/, "").split(/\r?\n/);
  const lines = all.slice(0, MOST).map((l) => ({ kind: "+", text: showLine(l) }));
  return { hunks: text ? [{ old: 0, oldCount: 0, next: 1, nextCount: all.length, note: "", lines }] : [], binary: false, cut: all.length > MOST, conflict: false };
}

// The lines of a hunk in groups: runs of unchanged lines, and changes as the lines taken out with the lines put
// in their place.
function groups(hunk) {
  const out = [];
  let old = hunk.old, next = hunk.next, i = 0;
  const lines = hunk.lines;
  while (i < lines.length) {
    if (lines[i].kind === " ") {
      out.push({ same: { text: lines[i].text, old: old++, next: next++ } });
      i++;
      continue;
    }
    const del = [], add = [];
    while (i < lines.length && lines[i].kind === "-") del.push({ text: lines[i++].text, n: old++ });
    while (i < lines.length && lines[i].kind === "+") add.push({ text: lines[i++].text, n: next++ });
    out.push({ del, add });
  }
  return out;
}

// How many unchanged lines lie between a hunk and the one before it (or the top of the file).
function gap(hunks, i) {
  const hunk = hunks[i], before = hunks[i - 1];
  const old = before ? before.old + Math.max(1, before.oldCount) : 1;
  const next = before ? before.next + Math.max(1, before.nextCount) : 1;
  return Math.max(0, Math.min(hunk.old + Number(hunk.oldCount === 0) - old, hunk.next + Number(hunk.nextCount === 0) - next));
}

/**
 * Rows, one under the other: { kind: "gap", count } for the unchanged lines git left out, { kind: "hunk", old,
 * next, note }, and { kind: " " | "+" | "-", old?, next?, text, pair? }. `pair` is the text of the line this one
 * replaced or was replaced by: what words() compares it with.
 */
export function unified(d) {
  const rows = [];
  d.hunks.forEach((hunk, i) => {
    const count = gap(d.hunks, i);
    if (count > 0) rows.push({ kind: "gap", count });
    rows.push({ kind: "hunk", old: hunk.old, next: hunk.next, note: hunk.note });
    for (const g of groups(hunk)) {
      if (g.same) { rows.push({ kind: " ", ...g.same }); continue; }
      g.del.forEach((l, k) => rows.push({ kind: "-", old: l.n, text: l.text, pair: g.add[k]?.text ?? null }));
      g.add.forEach((l, k) => rows.push({ kind: "+", next: l.n, text: l.text, pair: g.del[k]?.text ?? null }));
    }
  });
  return rows;
}

// A line as words, the space between them, and every other character by itself (a whole one: `u` keeps the two
// halves of an emoji together).
const tokens = (text) => text.match(/[A-Za-z0-9_]+|\s+|[^A-Za-z0-9_\s]/gu) ?? [];
// Longer lines than this are not compared word by word: the table below is the square of it.
const WORDS = 300;

/**
 * Which parts of `text` are not in `other`: [[start, end]], or null when the two lines have too little in common
 * for that to say anything (then the whole line changed).
 */
export function words(text, other) {
  if (other === null || other === undefined || text === other) return null;
  const a = tokens(text), b = tokens(other);
  if (!a.length || !b.length || a.length > WORDS || b.length > WORDS) return null;
  // The longest run of tokens both lines have, in order.
  const w = b.length + 1, table = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * w + j] = a[i] === b[j] ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0, at = 0, kept = 0, total = 0;
  const mark = (from, to) => {
    const last = out[out.length - 1];
    if (last && last[1] === from) last[1] = to; else out.push([from, to]);
  };
  while (i < a.length) {
    const len = a[i].length, blank = !a[i].trim();
    if (j < b.length && a[i] === b[j]) { if (!blank) { kept += len; total += len; } i++; j++; }
    else if (j < b.length && table[i * w + j + 1] >= table[(i + 1) * w + j]) { j++; continue; }
    else { mark(at, at + len); if (!blank) total += len; i++; }
    at += len;
  }
  // Too little in common: the marks would be most of the line, and say nothing.
  if (!total || kept / total < 0.3) return null;
  return out;
}

/** A line cut at its marks: [{ text, mark }], in order, never an empty piece. No marks: the line as one piece. */
export function pieces(text, marks) {
  if (!marks?.length) return [{ text, mark: false }];
  const out = [];
  let at = 0;
  for (const [from, to] of marks) {
    if (from > at) out.push({ text: text.slice(at, from), mark: false });
    if (to > from) out.push({ text: text.slice(from, to), mark: true });
    at = to;
  }
  if (at < text.length) out.push({ text: text.slice(at), mark: false });
  return out;
}

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\p{Emoji_Presentation}]/gu;
/** How many fixed-width columns a line takes: Hangul, CJK and emoji count as two. */
export function cells(text) {
  let n = text.length;
  for (const g of text.match(WIDE) ?? []) if (g.length === 1) n++;
  return n;
}

/** The longest row of a row list, in columns. */
export function widest(rows) {
  let n = 0;
  for (const r of rows) if (r.text !== undefined && r.text.length * 2 > n) n = Math.max(n, cells(r.text));
  return n;
}

/**
 * A number made from the lines a diff adds and removes, and not from the unchanged ones around them: it changes
 * when the change does. Used to tell that a file marked as viewed was edited again.
 */
export function changes(d) {
  let h = 5381;
  for (const hunk of d.hunks ?? []) {
    for (const l of hunk.lines) {
      if (l.kind === " ") continue;
      h = ((h << 5) + h + l.kind.charCodeAt(0)) | 0;
      for (let i = 0; i < l.text.length; i++) h = ((h << 5) + h + l.text.charCodeAt(i)) | 0;
    }
  }
  return h;
}
