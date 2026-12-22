// The trend of one quota window: % used as a line (the window's start marked), under it % used in each slot of the
// range as bars, and the totals. What the numbers are is worked out in trend.js.

import { div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { C, bevel, button, canPaint, chartX, chartY, hatch, layer } from "../w98.js";
import { SLOTS, line, slotLabel, slots, spanOf, usedBetween } from "./trend.js";
import { clock } from "./model.js";

const LINE_H = 50, BARS_H = 30, HOUR = 3600 * 1000;
// Bars across a gap nothing recorded, slots without a record, and the grid.
const ESTIMATED = "#9c9cd8", NO_RECORD = "#e4e4e4", GRID = "#d8d8d8";

const percent = (v) => `${v >= 10 || v === 0 ? Math.round(v) : v.toFixed(1)}%`;
const axis = (...labels) => h_flex().justify_between().text_color(C.dim).children(labels.map((label) => div().child(label)));
// Navy lines on white, so an estimate is told from a record by its pattern and not only by a paler color.
const estimated = (u, el) => (canPaint() ? el.relative().bg(C.white).child(hatch(u, C.navy)) : el.bg(ESTIMATED));

// points: trend.js line(). A rise over a long gap is a dashed line, an estimate; a fall there, a reset, stays open.
function paintLine(u, box, points) {
  const at = (p) => [chartX(p.x), chartY(p.u / 100)];
  let solid = PathBuilder.stroke(u(1.5)), dashed = null;
  points.forEach((p, i) => {
    const before = points[i - 1];
    if (p.gap && p.u > before?.u) dashed = (dashed ?? PathBuilder.stroke(u(1)).dash_array([2, 2])).move_to(...at(before)).line_to(...at(p));
    solid = !before || p.gap ? solid.move_to(...at(p)) : solid.line_to(...at(p));
  });
  if (points.length === 1) solid = solid.line_to(chartX(points[0].x + 0.01), chartY(points[0].u / 100));
  box.child(layer(solid, C.navy));
  if (dashed) box.child(layer(dashed, C.navy));
}

/**
 * o: { id, tags: the account's windows, tag: the one shown, onPick(tag), points: trend.js usedPoints(), start: when
 * the window began (ms) or null, range: "1h" ... "30d", now }.
 */
export function trendGraph(u, { id, tags, tag, onPick, points, start, range, now }) {
  const span = spanOf(range), from = now - span, cells = slots(points, now, span, SLOTS[range]), drawn = line(points, now, span);
  const startShown = start != null && start > from;
  const peak = Math.max(0, ...cells.map((c) => c.used)), top = [2, 5, 10, 20, 50, 100].find((s) => s >= peak) ?? 100;

  const picker = h_flex().gap(u(3)).items_center()
    .child(div().flex_1().min_w(0).truncate().child(`${tag} window, % used`))
    .children(tags.map((t, i) => button(u, `au-g-${id}-${i}`, t, (_e, cx) => onPick(t, cx), { h: 18, pad: [0, 4], toggled: t === tag }).flex_none()));

  const used = div().relative().w_full().h(u(LINE_H))
    .child(h_flex().absolute().top(0).left(0).size_full().children(cells.map((c) => div().flex_1().h_full().bg(c.seen ? C.white : NO_RECORD))));
  if (canPaint() && drawn.length) {
    for (const y of [0.25, 0.5, 0.75]) used.child(layer(PathBuilder.stroke(u(1)).dash_array([1, 3]).move_to("0%", chartY(y)).line_to("100%", chartY(y)), GRID));
    if (startShown) used.child(layer(PathBuilder.stroke(u(1)).dash_array([3, 2]).move_to(chartX((start - from) / span), "0%").line_to(chartX((start - from) / span), "100%"), C.gray));
    paintLine(u, used, drawn);
  }

  const bar = (c) => {
    const height = c.used > 0 ? Math.max(1, Math.min(BARS_H, (c.used / top) * BARS_H)) : 0, el = div().w_full().h(u(height));
    return c.est ? estimated(u, el) : el.bg(c.used / top > 0.5 ? C.warn : C.navy);
  };
  const bars = h_flex().h(u(BARS_H)).w_full().items_end().children(cells.map((c) =>
    div().flex_1().h_full().flex().flex_col().justify_end().bg(c.seen || c.est ? C.white : NO_RECORD).child(bar(c))));

  const square = () => div().w(u(8)).h(u(8)).flex_none();
  const legend = h_flex().gap(u(8)).text_color(C.dim).children([
    [square().bg(C.navy), "recorded"], [estimated(u, square()), "estimated"], [square().bg(NO_RECORD), "no record"],
  ].map(([mark, what]) => h_flex().gap(u(3)).items_center().child(mark).child(div().child(what))));

  const totals = [`Used: last 1h ${percent(usedBetween(points, now - HOUR, now))}`];
  if (range !== "1h") totals.push(`${range} ${percent(usedBetween(points, from, now))}`);
  if (start != null && start <= now) totals.push(`this window ${percent(usedBetween(points, start, now))}`);

  const sunken = (content) => bevel(u, "field", content, { pad: [2, 2], bg: C.white });
  return v_flex().gap(u(2)).pt(u(3))
    .child(picker)
    .child(sunken(used))
    .child(axis(`-${range}`, startShown ? `0-100% · window from ${clock(start)}` : "0-100%", "now"))
    .child(sunken(bars))
    .child(axis(`per ${slotLabel(range)}`, `top ${top}%`, `max ${percent(peak)}`))
    .child(legend)
    .child(div().child(points.length ? totals.join(" · ") : "No history yet"))
    .when(cells.some((c) => c.est), (el) => el.child(div().text_color(C.dim).child("Hatched bars: the app was not recording; the rise is spread over that time.")));
}
