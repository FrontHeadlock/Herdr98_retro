// Drawing helpers for the custom Herdr98 panels: a trimmed, self-contained copy of win98/kit.js (colors, bevels,
// buttons, title bar, progress bar).
// Kept twice, in herdr-desk and herdr-tools, because mods do not import from each other. Keep both identical:
// edit mods/herdr-desk/w98.js, then run `node tools/sync-shared.mjs` (tools/shared-copies.test.mjs checks it).

import { div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings, shared, openOverlay } from "herdr";

const W = {
  face: "#c0c0c0", light: "#dfdfdf", hi: "#ffffff", shadow: "#808080", dark: "#0a0a0a",
  text: "#000000", gray: "#808080", white: "#ffffff", navy: "#000080", blue: "#1084d0",
  title: "#ffffff", inactive: "#808080", inactive2: "#b5b5b5", inactiveText: "#c0c0c0",
  desktop: "#008080", tip: "#ffffe1", warn: "#c00000", mid: "#808000",
  // Text. gray, warn and mid are for fills, borders and strokes: as text on the face they are 2.2:1, 3.6:1 and
  // 2.3:1. These read at 4.5:1 or better on the face and on white (tools/contrast.test.mjs): dim for what is
  // secondary, warnText and midText for the two warning levels. disabled is a control that cannot be used.
  dim: "#404040", warnText: "#800000", midText: "#505000", disabled: "#808080",
};
/**
 * Always false. There was a second, System 7 skin for layouts named Herdr7*; it is gone. The function stays
 * because the Skillshare panel (mods/herdr-tools/skills, kept as close to its original as possible) still asks.
 */
export const mac = () => false;

/** The colors by name. */
export const C = W;

// Herdr98 Sans = Pixelated MS Sans Serif + Galmuri11's Hangul, Herdr98 VGA = PxPlus IBM VGA 8x16 + NeoDunggeunmo's
// (built by tools/build-fonts.py so one font pixel is one screen pixel at 11 px and 16 px). One family draws both scripts.
export const FONT = "Herdr98 Sans";
export const DOS = "Herdr98 VGA";
export const KO = FONT;
export const fam = (_s) => font();
export const ICONS = "mods/herdr-desk/base/icons";
/** The panels' font. A function, as the Skillshare panel calls it. */
export const font = () => FONT;
/** The fixed-width font for file text and code: [family, size in Win98 px, line height]. */
export const mono = () => [DOS, 16, 16];

export function unit() {
  const z = Number(settings()?.zoom) || 1;
  const k = (shared("win98.scale") === 2 ? 2 : 1) / z;
  const u = (n) => n * k;
  u.k = k;
  return u;
}

/** Opens the New Agent dialog (mods/herdr-tools/agent). p: { folder, on } to start in that folder (on: its machine). */
export function openAgent(p = {}) {
  return openOverlay({ mod: "herdr-tools", kind: "dialog", modal: true, frame: "none", width: unit()(430), props: { part: "agent", ...p } });
}

/** The root of a panel: the face, font and size. */
export function root(u, el) {
  return el.font_family(font()).text_size(u(11)).line_height(`${u(13)}px`).text_color(C.text).bg(C.face);
}

// Layers from outside in: [right+bottom color, top+left color].
const BEVEL = {
  raised: [[W.dark, W.hi], [W.shadow, W.light]],
  pressed: [[W.hi, W.dark], [W.light, W.shadow]],
  window: [[W.dark, W.light], [W.shadow, W.hi]],
  field: [[W.hi, W.shadow], [W.light, W.dark]],
  well: [[W.hi, W.shadow]],
  etched: [[W.hi, W.shadow], [W.shadow, W.hi]],
  flat: [],
};

export function bevel(u, kind, content, o = {}) {
  const layers = BEVEL[kind] ?? [];
  const held = o.press ? BEVEL[o.press] : null;
  const pad = Array.isArray(o.pad) ? o.pad : [o.pad ?? 0, o.pad ?? 0];
  let inner = div().flex().flex_col().flex_1().min_w(0).min_h(0)
    .pt(u(pad[0])).pb(u(pad[0])).pl(u(pad[1])).pr(u(pad[1]));
  if (o.bg) inner = inner.bg(o.bg);
  if (o.center) inner = inner.items_center().justify_center();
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
  if (o.h) b = b.h(u(o.h ?? 23));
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

const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
export function gradient(from, to, angle = 90) {
  return window.paint_path(RECT(), Background.linear_gradient(angle, from, to)).absolute().top(0).left(0).size_full();
}

/**
 * A layer that fills its parent (relative) with diagonal lines of `color`: a bar or a legend mark that is told
 * apart by its pattern, not only by a paler color. One Win98 pixel wide, every fourth pixel, at any zoom.
 */
export function hatch(u, color) {
  const px = Math.max(1, u(1) * (Number(settings()?.zoom) || 1));
  return window.paint_path(RECT(), Background.pattern_slash(color, px, px * 4)).absolute().top(0).left(0).size_full();
}

/** The active title bar: navy-to-blue, bold white title, optional icon and right-side controls. */
export function titleBar(u, o) {
  return h_flex().id(o.id ?? "title").relative().flex_none().w_full().h(u(o.height ?? 18)).items_center().pl(u(3)).pr(u(2)).gap(u(3))
    .child(gradient(C.navy, C.blue))
    .when(Boolean(o.icon), (el) => el.child(div().relative().flex_none().child(o.icon)))
    .child(div().relative().flex_1().min_w(0).truncate().font_family(fam(o.title)).font_weight(700).text_color(C.title).child(o.title ?? ""))
    .when(Boolean(o.right), (el) => el.child(div().relative().child(o.right)));
}

/** A 16 px window glyph button (min, max, close) for title bars. */
export function control(u, id, kind, onClick, tooltip) {
  const glyph = { min: "ctl-min", max: "ctl-max", restore: "ctl-restore", close: "ctl-close" }[kind];
  return button(u, id, svg(`mods/herdr-desk/base/icons/${glyph}.svg`).w(u(8)).h(u(7)).text_color(C.text), onClick, { w: 16, h: 14, pad: [0, 0], tooltip }).flex_none();
}

// ---- progress bar

/** Win98 segmented progress bar: n blocks, `pct` percent filled, in a sunken well. */
export function progress(u, pct, o = {}) {
  const p = Math.max(0, Math.min(100, pct));
  const n = o.blocks ?? 24;
  const on = Math.round((p / 100) * n);
  const color = o.color ?? C.navy;
  const row = h_flex().size_full().gap(u(2)).items_center();
  for (let i = 0; i < n; i++) row.child(div().flex_1().h_full().bg(i < on ? color : C.white));
  return bevel(u, "field", row, { pad: [2, 2], bg: C.white }).h(u(o.h ?? 16)).flex_1().min_w(0);
}

/** A brand icon from the host (claude, codex, ...) or a Win98 icon by name. */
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

/** The top of the right panel's window (frame, no bottom): the tab row (herdr-desk/nav) puts the title bar and tabs in it. */
export function windowTop(u, content) {
  return div().size_full().flex().flex_col().bg(C.face).child(sides(u, "window", content, { top: true }));
}

/** The rest of that window, under the tabs: frame sides and bottom, then the tab page's own raised edge. */
export function page(u, content) {
  const inner = div().flex().flex_col().flex_1().min_w(0).min_h(0).child(content);
  const tabPage = div().flex().flex_col().flex_1().min_w(0).min_h(0).pl(u(3)).pr(u(3)).pb(u(3)).child(sides(u, "raised", inner, { bottom: true }));
  return div().size_full().flex().flex_col().bg(C.face).font_family(FONT).text_size(u(11)).line_height(`${u(13)}px`).text_color(C.text)
    .child(sides(u, "window", tabPage, { bottom: true }));
}

/** An option button with its label. */
export function radio(u, id, text, on, onClick, o = {}) {
  const dot = image(`mods/herdr-desk/base/icons/radio-${on ? "on" : "off"}.svg`).flex_none().w(u(12)).h(u(12));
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
export function embossed(u, text) {
  return div().relative().flex_none()
    .child(div().absolute().top(u(1)).left(u(1)).whitespace_nowrap().text_color(C.hi).child(text))
    .child(div().relative().whitespace_nowrap().text_color(C.shadow).child(text));
}

/** A horizontal etched line. */
export function etch(u) {
  return v_flex().flex_none().w_full().child(div().h(u(1)).w_full().bg(C.shadow)).child(div().h(u(1)).w_full().bg(C.hi));
}
