// What the panels of both mods share: the Win98 colors and parts (bevels, buttons, title bar, progress bar), first
// taken from herdr-app's win98/kit.js, and finding a block in the layout.
// Kept twice, in herdr-desk and herdr-tools, because mods do not import from each other. Keep both identical:
// edit mods/herdr-desk/w98.js, then run `node tools/sync-shared.mjs` (tools/shared-copies.test.mjs checks it).

import { div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings, shared, layout, focused, openOverlay } from "herdr";

/** The colors by name. */
export const C = {
  face: "#c0c0c0", light: "#dfdfdf", hi: "#ffffff", shadow: "#808080", dark: "#0a0a0a",
  text: "#000000", gray: "#808080", white: "#ffffff", navy: "#000080", blue: "#1084d0",
  title: "#ffffff", tip: "#ffffe1", warn: "#c00000", mid: "#808000",
  // Text. gray, warn and mid are for fills, borders and strokes: as text on the face they are 2.2:1, 3.6:1 and
  // 2.3:1. These read at 4.5:1 or better on the face and on white (tools/contrast.test.mjs): dim for what is
  // secondary, warnText and midText for the two warning levels, okText for what is new or done. disabled is a
  // control that cannot be used.
  dim: "#404040", warnText: "#800000", midText: "#505000", okText: "#005000", disabled: "#808080",
  hover: "#dcdcf0", // the row under the pointer
};
/**
 * Always false. There was a second, System 7 skin; it is gone, but the Skillshare panel (mods/herdr-tools/skills,
 * kept as close to its original as possible) still asks.
 */
export const mac = () => false;

// Herdr98 Sans = Pixelated MS Sans Serif + Galmuri11's Hangul, Herdr98 VGA = PxPlus IBM VGA 8x16 + NeoDunggeunmo's
// (built by tools/build-fonts.py so one font pixel is one screen pixel at 11 px and 16 px). One family draws both scripts.
/** The panels' font. A function, as the Skillshare panel calls it. */
export const font = () => "Herdr98 Sans";
/** The fixed-width font for file text and code: [family, size in Win98 px, line height]. */
export const mono = () => ["Herdr98 VGA", 16, 16];
const ICONS = "mods/herdr-desk/base/icons";

const zoom = () => Number(settings()?.zoom) || 1;

/** u(n): n Win98 pixels in layout px, so a line stays a whole number of screen pixels at any zoom. */
export function unit() {
  const k = (shared("win98.scale") === 2 ? 2 : 1) / zoom();
  return (n) => n * k;
}

/** The layout's node with this id, searched from `from` (the whole layout) down, or null. */
export function findBlock(id, from = layout()) {
  if (from?.id === id) return from;
  for (const child of from?.children ?? []) {
    const found = findBlock(id, child);
    if (found) return found;
  }
  return null;
}

/** A press on a control is the control's: it does not move the window or reach what is under it. */
export const own = (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());

/** Whether the host can paint paths (charts): `herdr-app check` loads the mods without a window. */
export const canPaint = () => typeof window !== "undefined" && typeof window?.paint_path === "function";

/**
 * Opens the New Agent dialog (mods/herdr-tools/agent). p: folder to start in that folder (on: its machine), space
 * for a tab in that space. The focused terminal's folder goes with it: the dialog has the focus once it is open.
 */
export function openAgent(p = {}) {
  return openOverlay({ mod: "herdr-tools", kind: "dialog", modal: true, frame: "none", width: unit()(430), props: { part: "agent", cwd: focused()?.cwd ?? null, ...p } });
}

/** The root of a panel: the face, font and size. */
export function root(u, el) {
  return el.font_family(font()).text_size(u(11)).line_height(`${u(13)}px`).text_color(C.text).bg(C.face);
}

// Layers from outside in: [right+bottom color, top+left color].
const BEVEL = {
  raised: [[C.dark, C.hi], [C.shadow, C.light]],
  pressed: [[C.hi, C.dark], [C.light, C.shadow]],
  window: [[C.dark, C.light], [C.shadow, C.hi]],
  field: [[C.hi, C.shadow], [C.light, C.dark]],
  well: [[C.hi, C.shadow]],
  etched: [[C.hi, C.shadow], [C.shadow, C.hi]],
  flat: [],
};

export function bevel(u, kind, content, o = {}) {
  const layers = BEVEL[kind] ?? [];
  const held = o.press ? BEVEL[o.press] : null;
  const pad = Array.isArray(o.pad) ? o.pad : [o.pad ?? 0, o.pad ?? 0];
  let inner = div().flex().flex_col().flex_1().min_w(0).min_h(0)
    .pt(u(pad[0])).pb(u(pad[0])).pl(u(pad[1])).pr(u(pad[1]));
  if (o.bg) inner = inner.bg(o.bg);
  if (o.id && held)
    inner = inner.id(`${o.id}~c`).active((s) => s.pt(u(pad[0] + 1)).pb(u(Math.max(0, pad[0] - 1))).pl(u(pad[1] + 1)).pr(u(Math.max(0, pad[1] - 1))));
  inner = inner.child(content);
  let el = inner;
  const press = Boolean(o.id && held);
  for (let i = layers.length - 1; i >= 0; i--) {
    const [rb, tl] = layers[i];
    const [hrb, htl] = press ? (held[i] ?? held[held.length - 1]) : [rb, tl];
    let a = (press ? div().id(`${o.id}~t${i}`) : div()).flex().flex_col().flex_1().min_w(0).min_h(0).border_t(u(1)).border_l(u(1)).border_color(tl);
    let b = (press ? div().id(`${o.id}~b${i}`) : div()).flex().flex_col().min_w(0).min_h(0).border_r(u(1)).border_b(u(1)).border_color(rb);
    if (press) { a = a.active((s) => s.border_color(htl)); b = b.active((s) => s.border_color(hrb)); }
    b = b.child(a.child(el));
    if (i > 0) b = b.flex_1();
    el = b;
  }
  if (!layers.length) el = div().flex().flex_col().child(inner);
  return el;
}

/** A push button. o: { w, h, toggled, disabled, bold, pad, tooltip }. */
export function button(u, id, content, onClick, o = {}) {
  const text = typeof content !== "string" ? content : o.disabled ? embossed(u, content) : div().when(Boolean(o.bold), (e) => e.font_weight(700)).text_color(C.text).child(content);
  const face = h_flex().flex_1().items_center().justify_center().gap(u(4)).child(text);
  let b = bevel(u, o.toggled ? "pressed" : "raised", face, {
    id: o.disabled || o.toggled ? undefined : id,
    press: o.disabled || o.toggled ? undefined : "pressed",
    pad: o.pad ?? [0, 6], bg: C.face,
  });
  b = b.id(`${id}~btn`);
  if (o.w) b = b.w(u(o.w));
  if (o.h) b = b.h(u(o.h));
  if (o.tooltip) b = b.tooltip(o.tooltip);
  b = b.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
  if (!o.disabled && onClick) b = b.on_click((e, cx) => onClick(e, cx));
  return b;
}

/** A sunken white field (lists, text boxes, graphs). */
export function field(u, content, o = {}) {
  return bevel(u, "field", content, { pad: o.pad ?? [2, 3], bg: o.bg ?? C.white });
}

/** A status bar panel. */
export function well(u, content, o = {}) {
  return bevel(u, "well", content, { pad: o.pad ?? [1, 3], bg: o.bg });
}

/** An etched group box. */
export function group(u, content, o = {}) {
  return bevel(u, "etched", content, { pad: o.pad ?? [6, 8], bg: C.face });
}

/**
 * What a panel shows in place of its content when a program it needs is not installed: which one, that the panel
 * is optional, and how to get it. An ordinary state, so nothing in it is red. o: { title, lines: [text] }.
 */
export function missing(u, o) {
  return group(u, v_flex().gap(u(4)).child(div().font_weight(700).child(o.title)).children(o.lines.map((text) => div().child(text))), { pad: [6, 8] });
}

// ---- title bar

const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close();
/** A left-to-right gradient that fills its parent (relative). */
export const gradient = (from, to) => layer(RECT(), Background.linear_gradient(90, from, to));

/**
 * A layer that fills its parent (relative) with diagonal lines of `color`: a bar or a legend mark that is told
 * apart by its pattern, not only by a paler color. One Win98 pixel wide, every fourth pixel, at any zoom.
 */
export function hatch(u, color) {
  const px = Math.max(1, u(1) * zoom());
  return layer(RECT(), Background.pattern_slash(color, px, px * 4));
}

/** The active title bar: navy-to-blue, bold white title, optional icon and right-side controls. */
export function titleBar(u, o) {
  return h_flex().id(o.id ?? "title").relative().flex_none().w_full().h(u(o.height ?? 18)).items_center().pl(u(3)).pr(u(2)).gap(u(3))
    .child(gradient(C.navy, C.blue))
    .when(Boolean(o.icon), (el) => el.child(div().relative().flex_none().child(o.icon)))
    .child(div().relative().flex_1().min_w(0).truncate().font_family(font()).font_weight(700).text_color(C.title).child(o.title ?? ""))
    .when(Boolean(o.right), (el) => el.child(div().relative().child(o.right)));
}

/** A 16 px window glyph button (min, max, close) for title bars. */
export function control(u, id, kind, onClick, tooltip) {
  const glyph = { min: "ctl-min", max: "ctl-max", restore: "ctl-restore", close: "ctl-close" }[kind];
  return button(u, id, svg(`${ICONS}/${glyph}.svg`).w(u(8)).h(u(7)).text_color(C.text), onClick, { w: 16, h: 14, pad: [0, 0], tooltip }).flex_none();
}

// ---- bars and charts

/** A Win98 segmented bar: 24 blocks in a sunken field, filled from the left. parts: [[percent, color]]. */
export function blockBar(u, parts) {
  const filled = parts.flatMap(([percent, color]) => Array(Math.round((Math.max(0, Math.min(100, percent)) / 100) * 24)).fill(color));
  const row = h_flex().size_full().gap(u(2)).items_center();
  for (let i = 0; i < 24; i++) row.child(div().flex_1().h_full().bg(filled[i] ?? C.white));
  return bevel(u, "field", row, { pad: [2, 2], bg: C.white }).h(u(16)).flex_1().min_w(0);
}

/** A path (its builder), painted, as a layer over its whole parent, which is relative. */
export const layer = (path, color) => window.paint_path(path.build(), color).absolute().top(0).left(0).size_full();
/** A place in a chart as the path wants it: x from 0 (left) to 1, y from 0 (near the bottom) to 1 (near the top). */
export const chartX = (x) => `${(Math.max(0, Math.min(1, x)) * 100).toFixed(2)}%`;
export const chartY = (y) => `${(96 - Math.max(0, Math.min(1, y)) * 92).toFixed(2)}%`;

/** A brand icon from the host (claude, codex, ...). */
export function brand(file, size = 16) {
  return image(file).flex_none().size(size);
}

/** A Win98 icon by name, at 16 px (its small drawing) or 24 px and up. */
export function win98Icon(u, name, size = 16) {
  return image(`${ICONS}/${size >= 24 ? name : name + "-sm"}.svg`).flex_none().w(u(size)).h(u(size));
}

// ---- window pieces for panels that span several layout blocks

// Bevel layers on the left and right, and on the top and bottom only when asked: a window or tab page whose
// top is drawn by the block above it (the tab row, herdr-desk/nav) and whose bottom by the block below.
function sides(u, kind, content, o = {}) {
  let el = content;
  const layers = BEVEL[kind];
  for (let i = layers.length - 1; i >= 0; i--) {
    const [rb, tl] = layers[i];
    let a = div().flex().flex_col().flex_1().min_w(0).min_h(0).border_l(u(1)).border_color(tl);
    let b = div().flex().flex_col().flex_1().min_w(0).min_h(0).border_r(u(1)).border_color(rb);
    if (o.top) a = a.border_t(u(1));
    if (o.bottom) b = b.border_b(u(1));
    el = b.child(a.child(el));
  }
  return el;
}

/** The mark in a ticked check box. */
export const checkMark = (u, color = C.text) => svg(`${ICONS}/check.svg`).w(u(7)).h(u(7)).text_color(color);

/** The top of the right panel's window (frame, no bottom): the tab row (herdr-desk/nav) puts the title bar and tabs in it. */
export function windowTop(u, content) {
  return div().size_full().flex().flex_col().bg(C.face).child(sides(u, "window", content, { top: true }));
}

/** The rest of that window, under the tabs: frame sides and bottom, then the tab page's own raised edge. */
export function page(u, content) {
  const inner = div().flex().flex_col().flex_1().min_w(0).min_h(0).child(content);
  const tabPage = div().flex().flex_col().flex_1().min_w(0).min_h(0).pl(u(3)).pr(u(3)).pb(u(3)).child(sides(u, "raised", inner, { bottom: true }));
  return div().size_full().flex().flex_col().bg(C.face).font_family(font()).text_size(u(11)).line_height(`${u(13)}px`).text_color(C.text)
    .child(sides(u, "window", tabPage, { bottom: true }));
}

/** An option button with its label. */
export function radio(u, id, text, on, onClick, o = {}) {
  const dot = image(`${ICONS}/radio-${on ? "on" : "off"}.svg`).flex_none().w(u(12)).h(u(12));
  let r = h_flex().id(`${id}~radio`).flex_none().h(u(17)).gap(u(5)).items_center()
    .child(dot)
    .child(div().child(text))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => onClick(e, cx));
  if (o.tooltip) r = r.tooltip(o.tooltip);
  return r;
}

/** A status bar: sunken panels in a row; the first one grows, [text, width] gives a fixed one. */
export function statusBar(u, parts) {
  const row = h_flex().flex_none().w_full().h(u(19)).gap(u(2));
  parts.forEach((p, i) => {
    const [text, w] = Array.isArray(p) ? p : [p, 0];
    // A cell cuts its text at its edge: the whole text is its tooltip (ids sb-0, sb-1, ...: one bar a view).
    const say = String(text ?? "");
    const cell = bevel(u, "well", div().id(`sb-${i}`).truncate().when(Boolean(say), (e) => e.tooltip(say)).child(say), { pad: [1, 3] });
    row.child(w ? cell.flex_none().w(u(w)) : i === 0 ? cell.flex_1().min_w(0) : cell.flex_none());
  });
  return row;
}

/** Disabled (unavailable) text: gray with the white shadow one pixel down and right. */
function embossed(u, text) {
  return div().relative().flex_none()
    .child(div().absolute().top(u(1)).left(u(1)).whitespace_nowrap().text_color(C.hi).child(text))
    .child(div().relative().whitespace_nowrap().text_color(C.shadow).child(text));
}

/** A horizontal etched line. */
export function etch(u) {
  return v_flex().flex_none().w_full().child(div().h(u(1)).w_full().bg(C.shadow)).child(div().h(u(1)).w_full().bg(C.hi));
}
