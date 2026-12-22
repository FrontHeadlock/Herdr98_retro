// The Markdown Viewer (role viewer, the layout's markdown-viewer block) and syncDocument, which the always-shown
// taskbar calls on every render to show/hide `main` and `markdown-viewer` for the active tab:
//   desk98.docs[tab id] = { path, on, split }  (written by the Explorer tab's open(), ../explorer/main.js)
//   none → main only · split false → viewer only · split true → both (drag the border between them).
// The Git diff window (mods/herdr-tools/git, the layout's git-diff block) can hide `main` too: shared `desk-git.full`,
// which counts only while that block is shown, so a closed diff window never leaves the terminal hidden.
// Reads with readTextFile (UTF-8, at most 1 MiB). Local files: watchFolder on the parent folder plus a re-read
// about every 3 s; remote: about every 1.6 s. The 500 ms tick skips reads while the window isn't visible.

import { div, image } from "gpui-kit";
import { h_flex, v_flex, TextView, Input, InputState } from "gpui-base";
import { spaces, run, shared, setShared, readTextFile, checking, watchFolder, layout, exec, window as appWindow } from "herdr";
import { C, unit, root, win, button, field, well, icon, own, bevel } from "./kit.js";

const DOCS = "desk98.docs",
  MAIN = "main",
  VIEW = "markdown-viewer",
  MAX_HITS = 500;
const LOCAL_MS = 3000,
  REMOTE_MS = 1600,
  TICK_MS = 500;

function activeTab() {
  return (
    spaces()
      .find((s) => s.active)
      ?.tabs.find((t) => t.active)?.id ?? null
  );
}
export function currentDoc() {
  const t = activeTab();
  return t ? ((shared(DOCS) || {})[t] ?? null) : null;
}
function find(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) {
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}

/** Shows the target block first, then hides the other one; nothing when the layout already matches. */
export function syncDocument() {
  const l = layout(),
    main = find(l, MAIN),
    view = find(l, VIEW);
  if (!main || !view) return;
  const gd = find(l, "git-diff"),
    full = Boolean(gd) && !gd.hidden && shared("desk-git.full") === true;
  const d = currentDoc(),
    wantMain = (!d || Boolean(d.split)) && !full,
    wantView = Boolean(d);
  const shows = [],
    hides = [];
  if (wantMain && main.hidden) shows.push(MAIN);
  if (wantView && view.hidden) shows.push(VIEW);
  if (!wantMain && !main.hidden) hides.push(MAIN);
  if (!wantView && !view.hidden) hides.push(VIEW);
  for (const id of shows) run("layout.show", { id });
  for (const id of hides) run("layout.hide", { id });
}

function closeDoc(tab) {
  const docs = { ...(shared(DOCS) || {}) };
  delete docs[tab];
  setShared(DOCS, docs);
}
const base = (p) => String(p).split("/").pop();
const longestRun = (s, ch) => {
  let m = 0;
  for (const r of s.match(new RegExp(`\\${ch}+`, "g")) ?? []) m = Math.max(m, r.length);
  return m;
};
function codeBlocks(md) {
  const out = [],
    lines = md.split("\n");
  let open = null;
  for (const line of lines) {
    const m = line.match(/^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)/);
    if (open) {
      if (m && m[1][0] === open.ch && m[1].length >= open.len && !line.trim().slice(m[1].length).length) {
        out.push({ lang: open.lang, text: open.body.join("\n") });
        open = null;
      } else open.body.push(line);
    } else if (m) open = { ch: m[1][0], len: m[1].length, lang: m[2] || "", body: [] };
  }
  return out;
}
function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export default class Viewer {
  init(_, cx) {
    this.findState = InputState.new({ value: "" });
    this.findState.on("change", (_, c) => c.notify());
    this.findState.on("submit", (_, c) => c.notify());
    this.target = null;
    this.text = null;
    this.error = "";
    this.notice = "";
    if (checking()) return;
    cx.timer.every(TICK_MS, (c) => this.tick(c));
  }
  // The block is closing: stop watching the shown file's folder.
  cleanup() {
    this.watch?.cancel();
    this.watch = null;
    this.target = null;
  }
  key(d, tab) {
    return d ? `${tab}|${d.on ?? ""}|${d.path}` : null;
  }
  retarget(cx) {
    const tab = activeTab(),
      d = currentDoc(),
      k = this.key(d, tab);
    if (k === this.target?.key) return;
    this.watch?.cancel();
    this.watch = null;
    this.target = k ? { key: k, tab, path: d.path, on: d.on ?? null } : null;
    this.text = null;
    this.error = "";
    this.notice = "";
    this.selection = null;
    this.source = false;
    this.finding = false;
    this.codes = null;
    this.findState.set_value("");
    this.last = 0;
    this.dirty = true;
    if (this.target && !this.target.on) this.startWatch(cx, this.target);
  }
  startWatch(cx, t) {
    const dir = t.path.replace(/\/[^/]*$/, "") || "/";
    cx.spawn(async (c) => {
      while (this.target === t) {
        const w = watchFolder(dir);
        this.watch = w;
        let paths;
        try {
          paths = await w;
        } catch {
          return;
        }
        if (this.target !== t || !paths.length) return;
        if (paths.some((p) => p === t.path || p === dir)) this.dirty = true;
      }
    });
  }
  tick(cx) {
    const t = this.target;
    if (!t || this.reading) return;
    if (appWindow() && appWindow().visible === false) return;
    const every = t.on ? REMOTE_MS : LOCAL_MS;
    if (this.dirty || Date.now() - this.last >= every) this.read(cx);
  }
  read(cx) {
    const t = this.target;
    if (!t || this.reading) return;
    this.reading = true;
    this.dirty = false;
    const req = t;
    cx.spawn(async (c) => {
      let text = null,
        error = "";
      try {
        text = await readTextFile(req.path, { on: req.on });
        if (text === null) error = "File not found: " + req.path;
      } catch (e) {
        error = String(e);
      }
      this.reading = false;
      this.last = Date.now();
      if (this.target !== req) return;
      if (text === this.text && error === this.error) return;
      if (text !== null) this.text = text;
      this.error = error;
      c.notify();
    });
  }
  hits() {
    const q = this.findState.value();
    if (!this.finding || !q || this.text === null) return [];
    const out = [];
    let i = this.text.indexOf(q);
    while (i >= 0 && out.length < MAX_HITS) {
      out.push(i);
      i = this.text.indexOf(q, i + q.length);
    }
    return out;
  }
  copy(cx, text, what) {
    cx.write_to_clipboard(text);
    this.notice = `Copied ${what}`;
    cx.notify();
  }
  openLink(url) {
    if (/^https?:\/\//i.test(url)) exec("open", [url]).catch(() => { /* no browser came up: nothing here depends on it */ });
  }
  render(cx) {
    this.retarget(cx);
    const u = unit(),
      t = this.target;
    if (!t || checking()) return root(u, div().size_full().bg(C.face));
    if (this.text === null && !this.error && !this.reading) cx.timer.after(1, (c) => this.read(c));
    const d = currentDoc() ?? {},
      split = Boolean(d.split),
      raw = this.text ?? "";
    const fence = "`".repeat(Math.max(3, longestRun(raw, "`") + 1)),
      shift = fence.length + 1;
    const md = this.source ? `${fence}\n${raw}\n${fence}` : raw,
      off = this.source ? shift : 0;
    const q = this.findState.value(),
      hits = this.hits();
    const btn = (id, label, fn, o = {}) =>
      button(
        u,
        `dv-${id}`,
        label,
        (_, c) => {
          fn(c);
          c.notify();
        },
        { h: 22, pad: [0, 6], ...o },
      ).flex_none();
    const bar = h_flex()
      .flex_none()
      .gap(u(2))
      .px(u(2))
      .py(u(2))
      .items_center()
      .child(
        btn(
          "preview",
          "Preview",
          () => {
            this.source = false;
          },
          { toggled: !this.source },
        ),
      )
      .child(
        btn(
          "source",
          "Source",
          () => {
            this.source = true;
          },
          { toggled: this.source },
        ),
      )
      .child(btn("split", split ? "Full" : "Split", () => setShared(DOCS, { ...(shared(DOCS) || {}), [t.tab]: { ...d, split: !split } })))
      .child(
        btn("refresh", "Refresh", (c) => {
          this.notice = "";
          this.read(c);
        }),
      )
      .child(
        btn(
          "find",
          "Find",
          (c) => {
            this.finding = !this.finding;
            if (this.finding) c.timer.after(1, () => this.findState.focus());
          },
          { toggled: this.finding },
        ),
      )
      .child(
        btn("copy", "Copy", (c) => (this.selection?.text ? this.copy(c, this.selection.text, "selection") : this.copy(c, raw, "document"))),
      )
      .child(
        btn(
          "code",
          "Copy Code",
          () => {
            this.codes = this.codes ? null : codeBlocks(raw);
          },
          { toggled: Boolean(this.codes) },
        ),
      );
    let body;
    if (this.error && this.text === null) body = div().p(u(8)).text_color("#990000").child(this.error);
    else if (this.text === null) body = div().p(u(8)).child("Loading...");
    else {
      let view = TextView.markdown(`doc-${t.tab}-${hash(t.key)}-${this.source ? "src" : "md"}`, md)
        .raw_html(false)
        .selectable(true)
        .scrollable(true)
        .on_link_click((url) => this.openLink(url))
        .on_selection_change((sel, c) => {
          this.selection = sel;
          c.notify();
        });
      for (const i of hits) view = view.highlight_range(i + off, i + off + q.length, "#ffff00");
      body = div()
        .size_full()
        .min_h(0)
        .font_family(this.source ? "Courier New" : "Times New Roman")
        .text_size(u(this.source ? 13 : 16))
        .line_height(`${u(this.source ? 16 : 21)}px`)
        .text_color(C.text)
        .child(view.size_full());
    }
    const extra = v_flex().flex_none().gap(u(2));
    if (this.finding)
      extra.child(
        h_flex()
          .px(u(2))
          .gap(u(4))
          .items_center()
          .child(div().flex_none().child("Find what:"))
          .child(
            field(u, Input.new(this.findState).w_full().h(u(17)).bg(C.white).text_color(C.text), { pad: [1, 1] })
              .flex_1()
              .min_w(0)
              .h(u(22)),
          )
          .child(
            div()
              .flex_none()
              .w(u(90))
              .truncate()
              .child(q ? `${hits.length}${hits.length >= MAX_HITS ? "+" : ""} found` : ""),
          ),
      );
    if (this.codes) {
      const list = v_flex().id("dv-codes").max_h(u(160)).overflow_y_scrollbar();
      if (!this.codes.length) list.child(div().p(u(4)).child("No fenced code blocks."));
      this.codes.forEach((b, i) =>
        list.child(
          h_flex()
            .id(`dv-code-${i}`)
            .h(u(18))
            .px(u(4))
            .gap(u(6))
            .items_center()
            .hover((s) => s.bg(C.navy).text_color(C.white))
            .on_click((_, c) => {
              this.codes = null;
              this.copy(c, b.text, `code block ${i + 1}`);
            })
            .child(
              div()
                .flex_none()
                .w(u(22))
                .child(`${i + 1}.`),
            )
            .child(
              div()
                .flex_none()
                .w(u(60))
                .truncate()
                .child(b.lang || "text"),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .font_family("Courier New")
                .child(b.text.split("\n")[0] || " "),
            ),
        ),
      );
      extra.child(
        div()
          .px(u(2))
          .child(field(u, list, { pad: [1, 1] })),
      );
    }
    const page = bevel(u, "field", div().size_full().min_h(0).px(u(6)).py(u(4)).bg(C.white).child(body), { pad: 0, bg: C.white })
      .flex_1()
      .min_h(0);
    const status = well(
      u,
      div()
        .truncate()
        .child(this.notice || this.error || t.path),
    )
      .h(u(20))
      .flex_none();
    return root(
      u,
      div()
        .size_full()
        .bg(C.face)
        .child(
          win(u, {
            id: "viewer",
            title: `${base(t.path)} - Markdown Viewer`,
            icon: icon(u, "documents", 16),
            controls: [["close", () => closeDoc(t.tab), "Close document"]],
            menu: own(v_flex().child(bar).child(extra)),
            body: v_flex().size_full().min_h(0).px(u(2)).child(page),
            status: own(status),
          }).size_full(),
        ),
    );
  }
}
