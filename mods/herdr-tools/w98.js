// Drawing helpers for the custom Herdr98 panels, in two skins. The Win98 skin is a trimmed, self-contained copy of
// win98/kit.js (colors, bevels, buttons, title bar, progress bar). The System 7 skin draws the same parts as a
// classic Mac would (1 px black frames, striped title bars, rounded buttons) and is used while a layout whose file
// name starts with "Herdr7" is shown, so one set of panel mods serves both layouts.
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
};
// System 7: white windows, black lines, light gray chrome, lavender for what is filled or pressed.
const M = {
  face: "#ffffff", light: "#eeeeee", hi: "#ffffff", shadow: "#888888", dark: "#000000",
  text: "#000000", gray: "#888888", white: "#ffffff", navy: "#000000", blue: "#000000",
  title: "#000000", inactive: "#ffffff", inactive2: "#ffffff", inactiveText: "#888888",
  desktop: "#b4b4b4", tip: "#ffffcc", warn: "#cc0000", mid: "#666600",
  chrome: "#eeeeee", lav: "#ccccff", lavDark: "#9999cc", stripe: "#777777", bar: "#555555",
};

/** True while a System 7 layout (layouts/Herdr7*.json) is shown. */
export const mac = () => String(shared("layout") ?? "").startsWith("Herdr7");

/** The shown skin's colors by name. Read it while rendering, not at module load. */
export const C = new Proxy(W, { get: (t, k) => (mac() && k in M ? M[k] : t[k]) });

// Herdr98 Sans = Pixelated MS Sans Serif + Galmuri11's Hangul, Herdr98 VGA = PxPlus IBM VGA 8x16 + NeoDunggeunmo's
// (mods/herdr-desk/desk98/fonts, built so one font pixel is one screen pixel at 11 px and 16 px). One family draws both scripts.
// Herdr7 Sans (mods/herdr-desk/fonts) has the same Hangul and metrics with Geneva 9 as its regular face and Chicago 12
// as its bold one, so text that is bold in Win98 is Chicago on the Mac.
export const FONT = "Herdr98 Sans";
export const DOS = "Herdr98 VGA";
export const KO = FONT;
export const fam = (_s) => font();
export const ICONS = "mods/herdr-desk/base/icons";
export const font = () => (mac() ? "Herdr7 Sans" : FONT);
/** The fixed-width font for file text and code: [family, size in Win98 px, line height]. */
// System 7: Monaco, with AppleGothic's Hangul on two cells (fonts/Herdr7Mono-Regular.ttf, built on this Mac).
export const mono = () => (mac() ? ["Herdr7 Mono", 10, 13] : [DOS, 16, 16]);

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

/** The root of a panel: the skin's face, font and size. */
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

// System 7 has no bevels: a raised or sunken part is a 1 px black frame, a window adds its 1 px shadow on the
// right and bottom, a group box is a gray line, a status panel has no frame.
function macBevel(u, kind, content, o = {}) {
  const pad = Array.isArray(o.pad) ? o.pad : [o.pad ?? 0, o.pad ?? 0];
  let inner = div().flex().flex_col().flex_1().min_w(0).min_h(0)
    .pt(u(pad[0])).pb(u(pad[0])).pl(u(pad[1])).pr(u(pad[1]));
  if (kind === "pressed") inner = inner.bg(M.lav);
  else if (o.bg) inner = inner.bg(o.bg);
  if (o.center) inner = inner.items_center().justify_center();
  if (o.id && o.press) inner = inner.id(`${o.id}~c`).active((s) => s.bg(M.lavDark));
  inner = inner.child(content);
  let el = div().flex().flex_col().min_w(0).min_h(0).child(inner);
  if (kind === "window") el = el.border_t(u(1)).border_l(u(1)).border_r(u(2)).border_b(u(2)).border_color(M.dark);
  else if (kind === "raised" || kind === "pressed" || kind === "field") el = el.border(u(1)).border_color(M.dark);
  else if (kind === "etched") el = el.border(u(1)).border_color(M.shadow);
  return el;
}

export function bevel(u, kind, content, o = {}) {
  if (mac()) return macBevel(u, kind, content, o);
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

// A System 7 push button: a rounded 1 px frame, its name in Chicago; lavender while pressed or kept in.
function macButton(u, id, content, onClick, o = {}) {
  const pad = o.pad ?? [0, 6];
  const off = Boolean(o.disabled);
  const text = typeof content !== "string" ? content : div().whitespace_nowrap().when(Boolean(o.bold), (e) => e.font_weight(700)).text_color(off ? M.shadow : M.text).child(content);
  let b = h_flex().id(`${id}~btn`).min_w(0).items_center().justify_center().gap(u(4))
    .pt(u(pad[0] + 1)).pb(u(pad[0] + 1)).pl(u(pad[1] + 1)).pr(u(pad[1] + 1))
    .rounded(u(o.radius ?? 5)).border(u(1)).border_color(off ? M.shadow : M.dark).bg(o.toggled ? M.lav : M.white)
    .child(text);
  if (!off && !o.toggled) b = b.active((s) => s.bg(M.lavDark));
  if (o.w) b = b.w(u(o.w));
  if (o.h) b = b.h(u(o.h));
  if (o.tooltip) b = b.tooltip(o.tooltip);
  b = b.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
  if (!off && onClick) b = b.on_click((e, cx) => onClick(e, cx));
  return b;
}

/** A push button. o: { w, h, toggled, disabled, bold, pad, tooltip }. */
export function button(u, id, content, onClick, o = {}) {
  if (mac()) return macButton(u, id, content, onClick, o);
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

// ---- title bar

const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();
export function gradient(from, to, angle = 90) {
  return window.paint_path(RECT(), Background.linear_gradient(angle, from, to)).absolute().top(0).left(0).size_full();
}

// The six lines of an active System 7 title bar.
function stripes(u) {
  const col = v_flex().min_w(0).gap(u(1));
  for (let i = 0; i < 6; i++) col.child(div().flex_none().h(u(1)).w_full().bg(M.stripe));
  return col;
}

// System 7: lines either side of a centered Chicago title; the window's box (close) sits on the left.
function macTitleBar(u, o) {
  const active = o.active !== false;
  const bar = h_flex().id(o.id ?? "title").relative().flex_none().w_full().h(u(o.height ?? 18)).items_center()
    .bg(active ? M.chrome : M.white).border_b(u(1)).border_color(M.dark).px(u(1));
  const title = div().flex_shrink_1().min_w(0).truncate().px(u(6)).font_weight(700).text_color(active ? M.text : M.shadow).child(o.title ?? "");
  if (!active) return bar.child(div().flex_1()).child(title).child(div().flex_1());
  return bar
    .child(stripes(u).flex_none().w(u(o.right ? 6 : 0)))
    .when(Boolean(o.right), (el) => el.child(div().flex_none().child(o.right)))
    .child(stripes(u).flex_1().min_w(u(4)))
    .child(title)
    .child(stripes(u).flex_1().min_w(u(4)));
}

/** The active title bar: navy-to-blue, bold white title, optional icon and right-side controls. */
export function titleBar(u, o) {
  if (mac()) return macTitleBar(u, o);
  return h_flex().id(o.id ?? "title").relative().flex_none().w_full().h(u(o.height ?? 18)).items_center().pl(u(3)).pr(u(2)).gap(u(3))
    .child(gradient(C.navy, C.blue))
    .when(Boolean(o.icon), (el) => el.child(div().relative().flex_none().child(o.icon)))
    .child(div().relative().flex_1().min_w(0).truncate().font_family(fam(o.title)).font_weight(700).text_color(C.title).child(o.title ?? ""))
    .when(Boolean(o.right), (el) => el.child(div().relative().child(o.right)));
}

// A System 7 window box, 11 px: empty (close), with the small inner box (zoom), or with a bar (collapse).
function macControl(u, id, kind, onClick, tooltip) {
  let box = div().id(`${id}~btn`).relative().flex_none().w(u(11)).h(u(11)).border(u(1)).border_color(M.dark).bg(M.lav)
    .active((s) => s.bg(M.dark))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
  if (kind === "max" || kind === "restore") box = box.child(div().absolute().top(0).left(0).w(u(kind === "max" ? 6 : 4)).h(u(kind === "max" ? 6 : 4)).border_r(u(1)).border_b(u(1)).border_color(M.dark));
  if (kind === "min") box = box.child(div().absolute().top(u(4)).left(u(1)).w(u(7)).h(u(1)).bg(M.dark));
  if (tooltip) box = box.tooltip(tooltip);
  if (onClick) box = box.on_click((e, cx) => onClick(e, cx));
  return div().flex_none().px(u(1)).bg(M.chrome).child(box);
}

/** A 16 px window glyph button (min, max, close) for title bars. */
export function control(u, id, kind, onClick, tooltip) {
  if (mac()) return macControl(u, id, kind, onClick, tooltip);
  const glyph = { min: "ctl-min", max: "ctl-max", restore: "ctl-restore", close: "ctl-close" }[kind];
  return button(u, id, svg(`mods/herdr-desk/base/icons/${glyph}.svg`).w(u(8)).h(u(7)).text_color(C.text), onClick, { w: 16, h: 14, pad: [0, 0], tooltip }).flex_none();
}

// ---- progress bar

/** Win98 segmented progress bar: n blocks, `pct` percent filled, in a sunken well. System 7: a framed solid bar. */
export function progress(u, pct, o = {}) {
  const p = Math.max(0, Math.min(100, pct));
  if (mac()) {
    return h_flex().flex_1().min_w(0).h(u((o.h ?? 16) - 4)).border(u(1)).border_color(M.dark).bg(M.lav)
      .child(div().h_full().w(`${p}%`).bg(o.color ?? M.bar));
  }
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

// System 7 art for the Win98 icon names (mods/mac7/icons, drawn at 4x): [file, width, height] at 32 px.
const MAC_ICONS = "mods/mac7/icons";
const ICON7 = {
  folder: ["folder", 31, 25], "folder-open": ["folder-open", 31, 25], netfolder: ["folder", 31, 25], documents: ["scrapbook", 30, 25],
  computer: ["mac", 24, 31], bin: ["trash", 17, 25], network: ["network", 25, 32], netdrive: ["network", 25, 32],
  programs: ["launcher", 31, 27], settings: ["prefs", 31, 25], control: ["control", 31, 25], taskman: ["control", 31, 25],
  dos: ["terminal", 32, 26], run: ["terminal", 32, 26], display: ["mac", 24, 31], rename: ["document", 22, 28],
  start: ["apple", 12, 15], update: ["system", 32, 26], find: ["extensions", 31, 25], taskbar: ["prefs", 31, 25],
};
export function win98Icon(u, name, size = 16) {
  const m = mac() ? ICON7[name] : null;
  if (!m) return image(`${ICONS}/${size >= 24 ? name : name + "-sm"}.svg`).flex_none().w(u(size)).h(u(size));
  const k = size / 32;
  return div().flex_none().w(u(size)).h(u(size)).flex().items_center().justify_center()
    .child(image(`${MAC_ICONS}/${m[0]}.png`).flex_none().w(u(m[1] * k)).h(u(m[2] * k)));
}

// ---- window pieces for panels that span several layout blocks

// Bevel layers on the left and right, and on the top and bottom only when asked: a window or tab page whose
// top is drawn by the block above it (desk-nav) and whose bottom by the block below.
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

/** The top of the right panel's window (frame, no bottom): desk-nav puts the title bar and tabs in it. */
export function windowTop(u, content) {
  if (mac()) return div().size_full().flex().flex_col().bg(M.face).border_t(u(1)).border_l(u(1)).border_r(u(2)).border_color(M.dark).child(content);
  return div().size_full().flex().flex_col().bg(C.face).child(sides(u, "window", content, { top: true }));
}

/** The rest of that window, under the tabs: frame sides and bottom, then the tab page's own raised edge. */
export function page(u, content) {
  if (mac())
    return div().size_full().flex().flex_col().bg(M.face).font_family(font()).text_size(u(11)).line_height(`${u(13)}px`).text_color(M.text)
      .border_l(u(1)).border_r(u(2)).border_b(u(2)).border_color(M.dark)
      .child(div().flex().flex_col().flex_1().min_w(0).min_h(0).child(content));
  const inner = div().flex().flex_col().flex_1().min_w(0).min_h(0).child(content);
  const tabPage = div().flex().flex_col().flex_1().min_w(0).min_h(0).pl(u(3)).pr(u(3)).pb(u(3)).child(sides(u, "raised", inner, { bottom: true }));
  return div().size_full().flex().flex_col().bg(C.face).font_family(FONT).text_size(u(11)).line_height(`${u(13)}px`).text_color(C.text)
    .child(sides(u, "window", tabPage, { bottom: true }));
}

/** An option button with its label. */
export function radio(u, id, text, on, onClick, o = {}) {
  const dot = mac()
    ? div().flex_none().w(u(12)).h(u(12)).rounded(u(6)).border(u(1)).border_color(M.dark).bg(M.white).flex().items_center().justify_center()
        .when(Boolean(on), (el) => el.child(div().w(u(6)).h(u(6)).rounded(u(3)).bg(M.dark)))
    : image(`mods/herdr-desk/base/icons/radio-${on ? "on" : "off"}.svg`).flex_none().w(u(12)).h(u(12));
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
  if (mac()) {
    // System 7: one line over the row, a thin rule between its parts.
    const row = h_flex().flex_none().w_full().h(u(19)).border_t(u(1)).border_color(M.dark).bg(M.white).items_center();
    parts.forEach((p, i) => {
      const [text, w] = Array.isArray(p) ? p : [p, 0];
      let cell = div().h_full().flex().items_center().px(u(4)).child(div().truncate().child(String(text ?? "")));
      if (i > 0) cell = cell.border_l(u(1)).border_color(M.shadow);
      row.child(w ? cell.flex_none().w(u(w)) : i === 0 ? cell.flex_1().min_w(0) : cell.flex_none());
    });
    return row;
  }
  const row = h_flex().flex_none().w_full().h(u(19)).gap(u(2));
  parts.forEach((p, i) => {
    const [text, w] = Array.isArray(p) ? p : [p, 0];
    const cell = bevel(u, "well", div().truncate().child(String(text ?? "")), { pad: [1, 3] });
    row.child(w ? cell.flex_none().w(u(w)) : i === 0 ? cell.flex_1().min_w(0) : cell.flex_none());
  });
  return row;
}

/** Disabled (unavailable) text: gray with the white shadow one pixel down and right. System 7: plain gray. */
export function embossed(u, text) {
  if (mac()) return div().flex_none().whitespace_nowrap().text_color(M.shadow).child(text);
  return div().relative().flex_none()
    .child(div().absolute().top(u(1)).left(u(1)).whitespace_nowrap().text_color(C.hi).child(text))
    .child(div().relative().whitespace_nowrap().text_color(C.shadow).child(text));
}

/** A horizontal etched line. */
export function etch(u) {
  if (mac()) return v_flex().flex_none().w_full().child(div().h(u(1)).w_full().bg(M.shadow)).child(div().h(u(1)).w_full());
  return v_flex().flex_none().w_full().child(div().h(u(1)).w_full().bg(C.shadow)).child(div().h(u(1)).w_full().bg(C.hi));
}
