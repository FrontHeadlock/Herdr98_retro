// What the System tab is drawn with: a box with a title strip that says how it is, bars, and its two charts.

import { div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C, bevel, blockBar, canPaint, chartX, chartY, group, layer } from "../w98.js";
import { BUSY, SLOW } from "./levels.js";

const LOSS = "#f4c0c0", UNMEASURED = "#e4e4e4", GRID = "#d8d8d8";
const NETWORK_H = 90, HEAT_H = 28;

/**
 * The three network probes: their keys in a minute of the history (worst ms, loss %), and how each is told apart
 * on the chart, by color and, for whoever cannot tell the colors, by line: solid, dashed, dotted. mark: the same
 * line as a 14 px sample beside its reading, [piece width, gap, pieces].
 */
export const PROBES = [
  { name: "Router", key: "r", loss: "rl", color: C.navy, dash: null, mark: [14, 0, 1] },
  { name: "Internet", key: "i", loss: "il", color: C.blue, dash: [6, 3], mark: [5, 4, 2] },
  { name: "DNS", key: "d", loss: "dl", color: C.mid, dash: [2, 3], mark: [2, 2, 4] },
];

export const text = (s) => div().child(String(s));
export const note = (s) => div().text_color(C.dim).child(s);
const ends = (left, right) => h_flex().justify_between().child(left).child(right);
const red = (on) => (el) => el.when(Boolean(on), (e) => e.text_color(C.warnText));

/** The band of a warning (olive, black letters) or of a problem (red, white letters): white on the olive is 4.2:1. */
export const flag = (level) => (el) => el.bg(level > 1 ? C.warn : C.mid).text_color(level > 1 ? C.white : C.text);

/**
 * A box with a title strip: plain when fine, olive with "!" on a warning, red with "⚠" on a problem. A problem is
 * flagged there and in the header line.
 */
export function section(u, title, { level, why }, otherwise, body) {
  const said = why.join(" · ") || otherwise;
  const strip = h_flex().justify_between().items_center().gap(u(6)).px(u(4)).py(u(1))
    .when(level > 0, flag(level))
    .child(div().flex_none().font_weight(700).child(`${["", "! ", "⚠ "][level]}${title}`))
    .child(div().id(`sys-strip-${title.toLowerCase().replaceAll(" ", "-")}`).flex_1().min_w(0).text_right().truncate()
      .when(Boolean(said), (e) => e.tooltip(said))
      .when(!level, (e) => e.text_color(C.dim))
      .child(said));
  return group(u, v_flex().gap(u(5)).child(strip).child(body), { pad: [4, 6] });
}

/** A reading over its bar, which is red past BUSY. */
export const metric = (u, label, value, percent) => v_flex().gap(u(2))
  .child(ends(text(label), div().child(value)))
  .child(h_flex().h(u(16)).child(blockBar(u, [[percent, percent > BUSY ? C.warn : C.navy]])));

const legend = (u, items) => h_flex().gap(u(10)).children(items.map(([color, label]) =>
  h_flex().gap(u(3)).items_center().child(div().w(u(8)).h(u(8)).flex_none().bg(color)).child(text(label))));

/** What holds the memory, as Activity Monitor splits it; the rest is free or cached files. parts: [label, percent, color]. */
export const memoryBar = (u, value, bad, parts, free) => v_flex().gap(u(2))
  .child(ends(text("Memory"), red(bad)(div()).child(value)))
  .child(h_flex().h(u(16)).child(blockBar(u, parts.map(([, percent, color]) => [percent, color]))))
  .child(legend(u, parts.map(([label, , color]) => [color, label]))
    .child(div().flex_1().min_w(0).text_right().truncate().text_color(C.dim).child(free)));

/** The legend of the network chart's columns. */
export const columnLegend = (u) => legend(u, [[LOSS, "Packet loss"], [UNMEASURED, "Not measured"]]).flex_1().min_w(0).text_color(C.dim);

export const programRow = (u, id, name, value, bad) => red(bad)(h_flex().justify_between().gap(u(6)))
  .child(div().id(id).flex_1().min_w(0).truncate().tooltip(name).child(name))
  .child(div().flex_none().child(value));
export const programHead = (label, unit) => ends(text(label).font_weight(700), div().text_color(C.dim).child(unit));

const axis = (from, middle) => h_flex().justify_between().text_color(C.dim).child(text(from)).child(text(middle)).child(text("now"));

/** One bar a minute, oldest left. points: [value or null, heat level]; a hot minute without a value fills its slot. */
export function heatChart(u, { label, value, hot, points, max, scale }) {
  const bars = h_flex().h(u(HEAT_H)).w_full().items_end().gap(u(1)).children(points.map(([v, level]) => {
    const height = v == null ? (level === 2 ? HEAT_H : 0) : Math.max(1, Math.min(HEAT_H, (v / max) * HEAT_H));
    return div().flex_1().h(u(height)).bg([C.navy, C.mid, C.warn][level]);
  }));
  return v_flex().gap(u(2))
    .child(ends(text(label), div().text_color(hot ? C.warnText : C.text).child(value)))
    .child(bevel(u, "field", bars, { pad: [2, 2], bg: C.white }))
    .child(axis(`-${points.length} min`, scale));
}

// A probe's line: pieces of [{ x: 0..1, y: 0..1, i }] between minutes it was not measured in. A gap of one or two
// minutes is bridged with a thin dashed line, a longer one stays open; a single minute is a short dash.
function probeLine(u, pieces, probe) {
  let line = PathBuilder.stroke(u(1.5)), bridge = null;
  if (probe.dash) line = line.dash_array(probe.dash);
  pieces.forEach((piece, n) => {
    const [first] = piece, last = piece.at(-1), next = pieces[n + 1]?.[0];
    if (piece.length === 1) line = line.move_to(chartX(first.x - 0.006), chartY(first.y)).line_to(chartX(first.x + 0.006), chartY(first.y));
    else piece.forEach((p, i) => { line = i ? line.line_to(chartX(p.x), chartY(p.y)) : line.move_to(chartX(p.x), chartY(p.y)); });
    if (next && next.i - last.i <= 3)
      bridge = (bridge ?? PathBuilder.stroke(u(1)).dash_array([2, 2])).move_to(chartX(last.x), chartY(last.y)).line_to(chartX(next.x), chartY(next.y));
  });
  return [line, bridge].filter(Boolean).map((path) => layer(path, probe.color));
}

/**
 * The three probes on one chart, a slot a minute (minutes: the history's, undefined where there is none), over a
 * pale red column where a probe lost packets and a gray one where nothing was measured. 30 ms high unless a probe
 * goes past it, so a home network's 2-10 ms fill a third of it and their changes show.
 */
export function networkChart(u, minutes) {
  const peak = Math.max(0, ...minutes.flatMap((m) => PROBES.map(({ key }) => m?.[key] ?? 0)));
  const max = [30, 50, 100, 200, 500, 1000].find((step) => step >= peak) ?? peak;
  const grid = max <= 50 ? 10 : max <= 200 ? 50 : max / 4;
  const column = (m) => (PROBES.some(({ loss }) => m?.[loss] > 0) ? LOSS : PROBES.some(({ key }) => m?.[key] != null) ? C.white : UNMEASURED);
  const box = div().relative().w_full().h(u(NETWORK_H))
    .child(h_flex().absolute().top(0).left(0).size_full().children(minutes.map((m) => div().flex_1().h_full().bg(column(m)))));
  if (canPaint()) {
    const across = (ms, dash, color) => layer(PathBuilder.stroke(u(1)).dash_array(dash).move_to("0%", chartY(ms / max)).line_to("100%", chartY(ms / max)), color);
    for (let ms = grid; ms < max; ms += grid) box.child(across(ms, [1, 3], GRID));
    if (SLOW <= max) box.child(across(SLOW, [3, 3], C.warn));
    for (const probe of PROBES) {
      const pieces = [];
      minutes.forEach((m, i) => {
        const v = m?.[probe.key];
        if (v == null) return;
        const point = { x: (i + 0.5) / minutes.length, y: v / max, i };
        if (pieces.at(-1)?.at(-1).i === i - 1) pieces.at(-1).push(point); else pieces.push([point]);
      });
      if (pieces.length) box.children(probeLine(u, pieces, probe));
    }
  }
  return [bevel(u, "field", box, { pad: [2, 2], bg: C.white }), axis(`-${minutes.length} min`, `0-${max} ms · grid ${grid} ms`)];
}

const milliseconds = (v) => (v == null ? "--" : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`);

/**
 * One probe's latest reading, opening with a sample of its line in the chart. What is wrong with it (no reply, a
 * slow maximum, any loss; for DNS a slow average too) is bold. The parts do not shrink, so a narrow panel cuts the
 * line at its edge: the whole of it is the tooltip.
 */
export function probeRow(u, id, probe, address, s) {
  const [width, gap, pieces] = probe.mark;
  const mark = h_flex().flex_none().w(u(14)).h(u(8)).items_center().gap(u(gap))
    .children(Array.from({ length: pieces }, () => div().flex_none().w(u(width)).h(u(2)).bg(probe.color)));
  let parts; // [text, wrong]
  if (!s) parts = [["no data", true]];
  else if (s.blocked) parts = [["no access", false]];
  else {
    const time = s.avg == null ? [["no reply", true]] : [[milliseconds(s.avg), probe.name === "DNS" && s.avg > SLOW], [`(max ${milliseconds(s.max)})`, (s.max ?? 0) > SLOW]];
    parts = [...time, ["·"], [`loss ${s.loss}%`, s.loss > 0]];
  }
  const part = ([words, wrong]) => div().flex_none().when(Boolean(wrong), (e) => e.font_weight(700)).child(words);
  return h_flex().id(id).gap(u(4)).items_center().overflow_hidden()
    .tooltip(`${probe.name} ${address}  ${parts.map(([words]) => words).join(" ")}`)
    .child(mark).child(part([probe.name])).child(part([address])).children(parts.map(part));
}
