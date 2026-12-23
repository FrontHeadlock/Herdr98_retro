// The Markdown Viewer (role viewer, the layout's markdown-viewer block) and syncDocument, which the always-shown
// taskbar calls on every render to show/hide `main` and `markdown-viewer` for the active tab:
//   desk98.docs[tab id] = { path, on, split }  (written by the Explorer tab's open(), ../explorer/main.js)
//   none → main only · split false → viewer only · split true → both (drag the border between them).
// The Git diff window (mods/herdr-tools/git, the layout's git-diff block) can hide `main` too: shared `desk-git.full`,
// which counts only while that block is shown, so a closed diff window never leaves the terminal hidden.
// Reads with readTextFile (UTF-8, at most 1 MiB). Local files: watchFolder on the parent folder plus a re-read
// about every 3 s; remote: about every 1.6 s. The 500 ms tick skips reads while the window isn't visible.

import { div } from "gpui-kit";
import { h_flex, v_flex, TextView, Input, InputState } from "gpui-base";
import { spaces, run, shared, setShared, readTextFile, checking, watchFolder, exec, window as appWindow } from "herdr";
import { C, unit, root, win, button, field, well, icon, own, bevel } from "../base/kit.js";
import { findBlock } from "../w98.js";

const DOCS = "desk98.docs", MAIN = "main", VIEW = "markdown-viewer", DIFF = "git-diff";
const LOCAL_MS = 3000, REMOTE_MS = 1600, TICK_MS = 500, LATE_MS = 3000, MOST_HITS = 500;

const activeTab = () => spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id ?? null;
const docOf = (tab) => (tab ? (shared(DOCS)?.[tab] ?? null) : null);
const setDoc = (tab, doc) => {
  const { [tab]: _old, ...others } = shared(DOCS) ?? {};
  setShared(DOCS, doc ? { ...others, [tab]: doc } : others);
};

/** Shows the blocks the active tab's document needs, then hides the others; nothing when the layout already matches. */
export function syncDocument() {
  const main = findBlock(MAIN), view = findBlock(VIEW), diff = findBlock(DIFF);
  if (!main || !view) return;
  const doc = docOf(activeTab()), diffIsFull = Boolean(diff) && !diff.hidden && shared("desk-git.full") === true;
  const wanted = [[main, (!doc || Boolean(doc.split)) && !diffIsFull], [view, Boolean(doc)]];
  for (const [block, want] of wanted) if (want && block.hidden) run("layout.show", { id: block.id });
  for (const [block, want] of wanted) if (!want && !block.hidden) run("layout.hide", { id: block.id });
}

/** The fenced code blocks of a Markdown text: [{ lang, text }]. */
function codeBlocks(markdown) {
  const blocks = [];
  let open = null;
  for (const line of markdown.split("\n")) {
    const [, fence, lang] = line.match(/^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)/) ?? [];
    if (!open) {
      if (fence) open = { fence, lang, lines: [] };
    } else if (fence?.startsWith(open.fence) && line.trim() === fence) {
      blocks.push({ lang: open.lang, text: open.lines.join("\n") });
      open = null;
    } else open.lines.push(line);
  }
  return blocks;
}

/** The text as one code block, for the Source view: its fence is longer than any run of backticks in it. */
function fenced(text) {
  const longest = (text.match(/`+/g) ?? []).reduce((most, run) => Math.max(most, run.length), 0);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return { markdown: `${fence}\n${text}\n${fence}`, offset: fence.length + 1 };
}

/** A short name for a string, for an element's id. */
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
    // target: the document shown, { key, tab, path, on, reading }; reading: the read that is out, { since }; late: it
    // has not answered for LATE_MS; text: what was read of the document, null until then;
    // fenced: that text for the Source view, kept while it stays, as making it goes through all of it.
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

  // ---- reading

  // Another tab, or another document in this one: start over with it.
  retarget(cx) {
    const tab = activeTab(), doc = docOf(tab), key = doc ? `${tab}|${doc.on ?? ""}|${doc.path}` : null;
    if (key === (this.target?.key ?? null)) return;
    this.cleanup();
    if (key) this.target = { key, tab, path: doc.path, on: doc.on ?? null };
    Object.assign(this, { text: null, fenced: null, error: "", notice: "", selection: null, source: false, finding: false, codes: null, last: 0, dirty: true, late: false });
    this.findState.set_value("");
    if (this.target && !this.target.on) this.startWatch(cx, this.target);
  }

  startWatch(cx, target) {
    const folder = target.path.replace(/\/[^/]*$/, "") || "/";
    cx.spawn(async () => {
      while (this.target === target) {
        this.watch = watchFolder(folder);
        let paths;
        try {
          paths = await this.watch;
        } catch {
          return; // it cannot be watched: tick() still reads it every 3 s
        }
        if (this.target !== target || !paths.length) return;
        if (paths.includes(target.path) || paths.includes(folder)) this.dirty = true;
      }
    });
  }

  tick(cx) {
    const target = this.target;
    if (!target || appWindow()?.visible === false) return;
    const late = Boolean(target.reading) && Date.now() - target.reading.since >= LATE_MS;
    if (late !== this.late) {
      this.late = late;
      cx.notify();
    }
    const every = target.on ? REMOTE_MS : LOCAL_MS;
    if (this.dirty || Date.now() - this.last >= every) this.read(cx);
  }

  // again: Refresh, which does not wait for a read that is out.
  read(cx, again = false) {
    const target = this.target;
    if (!target || (target.reading && !again)) return;
    const reading = { since: Date.now() };
    target.reading = reading; // kept on the document: one that does not answer holds up only itself
    this.dirty = false;
    cx.spawn(async (c) => {
      let text = null, error = "";
      try {
        text = await readTextFile(target.path, { on: target.on });
        if (text === null) error = "File not found: " + target.path;
      } catch (e) {
        error = String(e);
      }
      if (target.reading !== reading) return; // Refresh asked again since
      target.reading = null;
      this.last = Date.now();
      if (this.target !== target || (text === this.text && error === this.error)) return;
      if (text !== null) Object.assign(this, { text, fenced: null });
      this.error = error;
      c.notify();
    });
  }

  // ---- what its buttons do

  hits() {
    const words = this.findState.value(), at = [];
    if (!this.finding || !words || this.text === null) return at;
    for (let i = this.text.indexOf(words); i >= 0 && at.length < MOST_HITS; i = this.text.indexOf(words, i + words.length)) at.push(i);
    return at;
  }

  copy(cx, text, what) {
    cx.write_to_clipboard(text);
    this.notice = `Copied ${what}`;
    cx.notify();
  }

  copyShown(cx) {
    if (this.selection?.text) this.copy(cx, this.selection.text, "selection");
    else this.copy(cx, this.text ?? "", "document");
  }

  toggleFind(cx) {
    this.finding = !this.finding;
    if (this.finding) cx.timer.after(1, () => this.findState.focus());
  }

  // ---- drawing

  render(cx) {
    this.retarget(cx);
    const u = unit(), target = this.target;
    if (!target || checking()) return root(u, div().size_full().bg(C.face));
    if (this.text === null && !this.error && !target.reading) cx.timer.after(1, (c) => this.read(c));
    const hits = this.hits();
    const tools = v_flex().flex_none().gap(u(2));
    if (this.finding) tools.child(this.findBar(u, hits));
    if (this.codes) tools.child(div().px(u(2)).child(field(u, this.codeList(u), { pad: [1, 1] })));
    const paper = bevel(u, "field", div().size_full().min_h(0).px(u(6)).py(u(4)).bg(C.white).child(this.content(u, hits)), { pad: 0, bg: C.white });
    return root(u, div().size_full().bg(C.face).child(win(u, {
      id: "viewer",
      title: `${target.path.split("/").pop()} - Markdown Viewer`,
      icon: icon(u, "documents", 16),
      controls: [["close", () => setDoc(target.tab, null), "Close document"]],
      menu: own(v_flex().child(this.toolbar(u)).child(tools)),
      body: v_flex().size_full().min_h(0).px(u(2)).child(paper.flex_1().min_h(0)),
      status: own(well(u, div().truncate().child(this.late ? `No answer yet: ${target.path}` : this.notice || this.error || target.path)).h(u(20)).flex_none()),
    }).size_full()));
  }

  toolbar(u) {
    const { tab } = this.target, doc = docOf(tab) ?? {};
    const tool = (id, label, onClick, toggled) => button(u, `dv-${id}`, label, (_, c) => {
      onClick(c);
      c.notify();
    }, { h: 22, pad: [0, 6], toggled }).flex_none();
    return h_flex().flex_none().gap(u(2)).px(u(2)).py(u(2)).items_center()
      .child(tool("preview", "Preview", () => { this.source = false; }, !this.source))
      .child(tool("source", "Source", () => { this.source = true; }, this.source))
      .child(tool("split", doc.split ? "Full" : "Split", () => setDoc(tab, { ...doc, split: !doc.split })))
      .child(tool("refresh", "Refresh", (c) => { this.notice = ""; this.read(c, true); }))
      .child(tool("find", "Find", (c) => this.toggleFind(c), this.finding))
      .child(tool("copy", "Copy", (c) => this.copyShown(c)))
      .child(tool("code", "Copy Code", () => { this.codes = this.codes ? null : codeBlocks(this.text ?? ""); }, Boolean(this.codes)));
  }

  content(u, hits) {
    if (this.text === null) return this.error ? div().p(u(8)).text_color("#990000").child(this.error) : div().p(u(8)).child("Loading...");
    const { markdown, offset } = this.source ? (this.fenced ??= fenced(this.text)) : { markdown: this.text, offset: 0 };
    const [family, size, line] = this.source ? ["Courier New", 13, 16] : ["Times New Roman", 16, 21];
    let view = TextView.markdown(`doc-${this.target.tab}-${hash(this.target.key)}-${this.source ? "src" : "md"}`, markdown)
      .raw_html(false).selectable(true).scrollable(true)
      .on_link_click((url) => {
        if (/^https?:\/\//i.test(url)) exec("open", [url]).catch(() => { /* no browser came up: nothing here depends on it */ });
      })
      .on_selection_change((selection, c) => {
        this.selection = selection;
        c.notify();
      });
    const length = this.findState.value().length;
    for (const i of hits) view = view.highlight_range(i + offset, i + offset + length, "#ffff00");
    return div().size_full().min_h(0).font_family(family).text_size(u(size)).line_height(`${u(line)}px`).text_color(C.text).child(view.size_full());
  }

  findBar(u, hits) {
    const box = Input.new(this.findState).w_full().h(u(17)).bg(C.white).text_color(C.text);
    const found = this.findState.value() ? `${hits.length}${hits.length >= MOST_HITS ? "+" : ""} found` : "";
    return h_flex().px(u(2)).gap(u(4)).items_center()
      .child(div().flex_none().child("Find what:"))
      .child(field(u, box, { pad: [1, 1] }).flex_1().min_w(0).h(u(22)))
      .child(div().flex_none().w(u(90)).truncate().child(found));
  }

  // The document's code blocks, each with its first line: a click copies one.
  codeList(u) {
    const list = v_flex().id("dv-codes").max_h(u(160)).overflow_y_scrollbar();
    if (!this.codes.length) return list.child(div().p(u(4)).child("No fenced code blocks."));
    return list.children(this.codes.map((block, i) =>
      h_flex().id(`dv-code-${i}`).h(u(18)).px(u(4)).gap(u(6)).items_center()
        .hover((s) => s.bg(C.navy).text_color(C.white))
        .on_click((_, c) => {
          this.codes = null;
          this.copy(c, block.text, `code block ${i + 1}`);
        })
        .child(div().flex_none().w(u(22)).child(`${i + 1}.`))
        .child(div().flex_none().w(u(60)).truncate().child(block.lang || "text"))
        .child(div().flex_1().min_w(0).truncate().font_family("Courier New").child(block.text.split("\n")[0] || " "))));
  }
}
