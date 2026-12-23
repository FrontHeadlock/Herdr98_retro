// Notepad: text in tabs, saved as .md or .txt files. One window for the whole desk, which the taskbar opens
// (shared desk98.notepad: "open", "min" or null). What is typed, saved or not, is kept in shared desk98.recovery as
// one types, so nothing is lost when Herdr closes.

import { div, image } from "gpui-kit";
import { h_flex, v_flex, Popover, Textarea, TextareaState, Input, InputState, ScrollHandle } from "gpui-base";
import { run, spaces, checking, shared, setShared, closeOverlay, readTextFile, writeTextFile, exec, settings, home } from "herdr";
import { C, unit, root, win, button, control, field, well, icon, own, bevel } from "../base/kit.js";
import { mono } from "../w98.js";

const APP = "desk98.notepad", DRAFT = "desk98.recovery", SIZE = "desk98.size", PLACE = "desk98.place", DRAG = "desk98.drag", MOVE = "desk98.move";
const WINDOW = "desk98.window"; // the id of the window the taskbar opened last
const NOTES = home() + "/Desktop/docs/Notepad";

// [label, command, shortcut]; null draws a line. A command that is a setting shows ✓ while it is on.
const MENUS = {
  File: [["New", "new", "Cmd+N"], ["Open...", "open", "Cmd+O"], ["Save", "save", "Cmd+S"], ["Save As...", "as", "Cmd+Shift+S"], ["Quick Save", "quick", "Cmd+Alt+S"], ["Save All", "all"],
    null, ["Notes Folder", "folder"], null, ["Exit", "exit"]],
  Edit: [["Find...", "find", "Cmd+F"], ["Select All", "select", "Cmd+A"], ["Copy", "copy", "Cmd+C"], ["Paste", "paste", "Cmd+V"], null, ["Rename Tab", "rename"], ["Close Tab", "close", "Cmd+W"]],
  Format: [["Word Wrap", "wrap"]],
  View: [["Status Bar", "status"]],
};
const KEYS = {
  "cmd-n": "new", "ctrl-tab": "next", "cmd-w": "close", "cmd-s": "save", "cmd-shift-s": "as", "cmd-alt-s": "quick",
  "cmd-o": "open", "cmd-f": "find", "escape": "escape",
};
// The dialogs with a text box; the others are "warning", "replace" and "error".
const ASKS_TEXT = ["find", "open", "rename", "save"];
const RESIZE = { n: "ns", s: "ns", e: "ew", w: "ew", nw: "nwse", se: "nwse", ne: "nesw", sw: "nesw" };

const baseName = (path) => path.split("/").pop();
const dirty = (tab) => tab.input.value() !== (tab.saved ?? "");

/** Now, as a file name: 2026-12-22_130501. */
function stamp() {
  const d = new Date(), pad = (n) => String(n).padStart(2, "0");
  const date = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(pad).join("-");
  return `${date}_${[d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join("")}`;
}

function fileName(tab) {
  const name = tab.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
  if (/^Memo \d+$/.test(name)) return stamp() + ".md";
  return /\.(txt|md)$/i.test(name) ? name : name + ".md";
}

async function makeNotesFolder() {
  const r = await exec("/bin/mkdir", ["-p", "--", NOTES]);
  if (r.code) throw Error(r.stderr);
}

/** The zoom, and the room the window has: Herdr's window without the taskbar. */
function screen() {
  const zoom = settings()?.zoom || 1, view = checking() ? { width: 1100, height: 800 } : window.viewport_size();
  return { zoom, w: view.width / zoom, h: view.height / zoom - unit()(54) };
}
const clamp = (u, room, { w, h }) => ({ w: Math.min(room.w, Math.max(u(340), w)), h: Math.min(room.h, Math.max(u(235), h)) });

export default class Notepad {
  init({ overlay }, cx) {
    this.overlay = overlay;
    this.focus = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.entry = InputState.new();
    this.entry.on("submit", (_, c) => this.accept(c));
    this.entry.on("change", (_, c) => {
      this.error = "";
      c.notify();
    });
    this.box = shared(SIZE) || { w: 550, h: 365 };
    // A left or top edge is being dragged, and this window was opened for it (grab): it goes on with the drag.
    this.drag = shared(DRAG) || null;
    this.far = Boolean(this.drag);
    this.spot = this.drag && { x: this.drag.px, y: this.drag.py };
    this.message = "";
    this.error = "";
    const draft = shared(DRAFT);
    this.wrap = draft?.wrap ?? true;
    this.status = draft?.status ?? true;
    this.tabs = [];
    this.memos = 0;
    this.wait = 0; // how many ticks of 350 ms a change waits before the draft is written
    for (const tab of draft?.tabs || []) this.add(tab);
    if (!this.tabs.length) this.add({});
    this.index = Math.min(draft?.index || 0, this.tabs.length - 1);
    if (checking()) return;
    this.visible = shared(APP) === "open";
    if (this.visible) this.activate(cx);
    // Keeps the draft, and the line and column in the status bar.
    cx.timer.every(350, (c) => {
      if (this.pending && --this.wait <= 0) this.persist();
      if (!this.visible || this.dialog || this.closed || !this.tabs.length) return;
      const caret = this.tab().input.selected_range().end;
      if (this.caret === caret) return;
      this.caret = caret;
      c.notify();
    });
  }

  // The window is closing: write the draft now, as the 350 ms tick will not come again.
  cleanup() {
    if (this.pending) this.persist();
  }

  // ---- tabs and the draft

  tab() {
    return this.tabs[this.index];
  }

  add(data) {
    const input = TextareaState.new({ value: data.text || "", rows: 5 });
    input.set_soft_wrap(this.wrap);
    let id = ++this.memos;
    while (this.tabs.some((t) => t.name === "Memo " + id)) id = ++this.memos;
    // In a draft, `same` stands for "saved as it is shown": the text is then kept once (persist).
    this.tabs.push({ id, input, name: data.name || "Memo " + id, path: data.path || "", saved: data.same ? data.text || "" : (data.saved ?? null) });
    if (data.range) input.set_selected_range(data.range);
    input.on("change", (_, c) => {
      this.message = "";
      this.pending = true;
      c.notify();
    });
    this.index = this.tabs.length - 1;
  }

  persist() {
    this.pending = false;
    if (checking() || this.closed || !shared(APP)) return;
    let size = 0;
    setShared(DRAFT, {
      index: this.index,
      wrap: this.wrap,
      status: this.status,
      // The draft is plain text in Herdr's shared.json, rewritten as one types: a tab that is saved as it
      // stands says so with `same` rather than holding its text a second time in `saved`.
      tabs: this.tabs.map((t) => {
        const text = t.input.value();
        size += text.length;
        return { name: t.name, path: t.path, ...(t.saved === text ? { same: true } : { saved: t.saved }), text, range: t.input.selected_range() };
      }),
    });
    // Each time all of it goes through shared.json and every mod draws again: 500,000 characters wait 5 s.
    this.wait = size / 35_000;
  }

  // Gives the keyboard to the text, or to the dialog over it.
  activate(c) {
    this.pending = true;
    c.timer.after(1, () => {
      if (this.closed || !this.visible) return;
      if (this.dialog) return this.focusDialog();
      this.tab().input.focus();
      this.scroll.scroll_to_item(this.index);
    });
    c.notify();
  }

  focusDialog() {
    if (ASKS_TEXT.includes(this.dialog?.kind)) this.entry.focus();
    else this.focus.focus();
  }

  // ---- dialogs

  ask(c, kind, title, value = "") {
    this.tab().input.blur();
    this.dialog = { kind, title };
    this.error = "";
    this.entry.set_value(value);
    c.timer.after(1, () => this.focusDialog());
    c.notify();
  }

  askError(c, error) {
    this.ask(c, "error", "Notepad");
    this.error = error;
  }

  cancel(c) {
    if (this.busy) return;
    this.dialog = null;
    this.queue = null;
    this.error = "";
    this.activate(c);
  }

  // OK, or Enter in the text box.
  accept(c) {
    if (this.busy || !this.dialog || this.dialog.kind === "warning") return;
    const { kind, path, expected } = this.dialog, typed = this.entry.value().trim();
    if (kind === "replace") return this.write(c, path, expected);
    if (kind === "find") return this.find(c, typed);
    if (kind === "open" || kind === "save") return this.pickFile(c, kind, typed);
    if (kind === "rename" && typed) this.tab().name = typed;
    this.cancel(c);
  }

  find(c, words) {
    if (!words) return;
    const { input } = this.tab(), text = input.value();
    // From the caret on, then from the top.
    const ahead = text.indexOf(words, input.selected_range().end), start = ahead < 0 ? text.indexOf(words) : ahead;
    if (start < 0) {
      this.error = "Text not found";
      return c.notify();
    }
    this.lastFound = words;
    input.set_selected_range({ start, end: start + words.length });
    this.cancel(c);
  }

  pickFile(c, kind, path) {
    if (!/^\/.*\.(md|txt)$/i.test(path)) {
      this.error = "Enter an absolute .md or .txt path";
      return c.notify();
    }
    this.work(c, async () => {
      const existing = await readTextFile(path);
      if (kind === "open") {
        if (existing === null) throw Error("File not found");
        return (ctx) => {
          this.add({ name: baseName(path), text: existing, saved: existing, path });
          this.cancel(ctx);
        };
      }
      if (existing === null) return (ctx) => this.write(ctx, path, null);
      return (ctx) => {
        this.ask(ctx, "replace", "Replace existing file?");
        Object.assign(this.dialog, { path, expected: existing });
      };
    });
  }

  // ---- closing and saving

  // Closes this tab, or all and the window; asks first when something in them is not saved.
  close(c, all) {
    const unsaved = (all ? this.tabs : [this.tab()]).filter(dirty);
    if (!unsaved.length) return this.discard(c, all);
    this.ask(c, "warning", all ? "Close Notepad" : "Close Tab");
    Object.assign(this.dialog, { all, names: unsaved.map((t) => t.name) });
  }

  discard(c, all) {
    this.dialog = null;
    this.queue = null;
    if (all) {
      this.closed = true;
      this.pending = false;
      for (const t of this.tabs) t.input.release();
      this.tabs = [];
      setShared(DRAFT, null);
      setShared(APP, null);
      return;
    }
    this.tabs.splice(this.index, 1)[0].input.release();
    if (!this.tabs.length) this.add({});
    this.index = Math.min(this.index, this.tabs.length - 1);
    this.persist();
    this.activate(c);
  }

  // Saves this tab, or with mode "all" every unsaved one, one after the other. mode: "save", "as", "quick" (a new
  // file in the notes folder) or "all". then: closes afterwards, this tab (false) or all (true).
  save(c, mode, then = null) {
    this.queue = { tabs: mode === "all" ? this.tabs.filter(dirty) : [this.tab()], mode, then };
    this.saveNext(c);
  }

  saveNext(c) {
    const { tabs: [tab], mode, then } = this.queue;
    if (!tab) return then === null ? this.cancel(c) : this.discard(c, then);
    if (mode === "quick") return this.write(c, `${NOTES}/${stamp()}.md`, null, true);
    if (tab.path && mode !== "as") return this.write(c, tab.path, tab.saved);
    this.ask(c, "save", "Save As - " + tab.name, tab.path || `${NOTES}/${fileName(tab)}`);
  }

  // Writes the queue's first tab, unless the file no longer holds `expected`. fresh: never over a file that is there.
  write(c, path, expected, fresh = false) {
    const [tab] = this.queue.tabs, text = tab.input.value();
    this.work(c, async () => {
      if (path.startsWith(NOTES + "/")) await makeNotesFolder();
      if (fresh) {
        const stem = path.slice(0, -3);
        for (let i = 2; (await readTextFile(path)) !== null; i++) path = `${stem}_${i}.md`;
      }
      await writeTextFile(path, text, expected);
      Object.assign(tab, { path, name: baseName(path), saved: text });
      this.message = "Saved  " + path;
      this.queue.tabs.shift();
      this.persist();
      return (ctx) => this.saveNext(ctx);
    });
  }

  // Runs a job with the window saying "Please wait..."; what it returns runs after it, what it throws is shown.
  work(c, job) {
    this.tab().input.blur();
    this.busy = true;
    this.error = "";
    c.notify();
    c.spawn(async (ctx) => {
      let done;
      try {
        done = await job();
      } catch (e) {
        this.askError(ctx, String(e));
      }
      this.busy = false;
      done?.(ctx);
      ctx.notify();
    });
  }

  openNotesFolder(c) {
    if (spaces().find((s) => s.active)?.machine) return this.askError(c, "Open Notes Folder from a local Space.");
    this.work(c, async () => {
      await makeNotesFolder();
      return () => {
        run("layout.show", { id: "space-tools" });
        run("layout.select", { stack: "panel-body", child: "explorer" });
        setShared("desk98.folder", { path: NOTES, time: Date.now() });
      };
    });
  }

  /** A menu item or a key. */
  command(name, c) {
    if (this.busy) return;
    if (this.dialog) {
      if (name === "escape") this.cancel(c);
      return;
    }
    this.menu = null;
    this.message = "";
    const { input } = this.tab();
    switch (name) {
      case "new": this.add({}); this.activate(c); break;
      case "next": this.index = (this.index + 1) % this.tabs.length; this.activate(c); break;
      case "close": this.close(c, false); break;
      case "exit": this.close(c, true); break;
      case "open": this.ask(c, "open", "Open", NOTES + "/"); break;
      case "rename": this.ask(c, "rename", "Rename Tab", this.tab().name); break;
      case "find": this.ask(c, "find", "Find", this.lastFound || ""); break;
      case "folder": this.openNotesFolder(c); break;
      case "save": case "as": case "quick": case "all": this.save(c, name); break;
      case "status": this.status = !this.status; this.pending = true; break;
      case "wrap":
        this.wrap = !this.wrap;
        for (const t of this.tabs) t.input.set_soft_wrap(this.wrap);
        this.pending = true;
        break;
      case "select": input.set_selected_range({ start: 0, end: input.value().length }); break;
      case "copy": {
        const { start, end } = input.selected_range();
        c.write_to_clipboard(input.value().slice(start, end));
        break;
      }
      case "paste": {
        const text = c.read_from_clipboard();
        if (text) input.replace(text);
      }
    }
    c.notify();
  }

  // ---- drawing

  render(cx) {
    // A taskbar that started again (Herdr reloads a mod whose file changed) opened a window of its own: this one goes.
    const newest = shared(WINDOW);
    if (newest && newest !== this.overlay && !this.closed) {
      this.closed = true;
      closeOverlay(this.overlay);
    }
    const open = checking() || shared(APP) === "open";
    if (open !== this.visible && !checking()) this.show(cx, open);
    if (!open || this.closed) return div();
    const u = unit(), room = screen(), { w, h } = clamp(u, room, this.max ? room : this.box);
    const maximize = (_, c) => {
      this.max = !this.max;
      c.notify();
    };
    const status = !this.busy && !this.dialog && (this.status || this.message) ? this.statusLine(u) : null;
    const panel = win(u, {
      id: "notepad",
      title: "Notepad",
      icon: image("mods/herdr-desk/desk98/paper.svg").w(u(16)).h(u(16)),
      onDouble: maximize,
      controls: [
        ["min", () => setShared(APP, "min"), "Minimize"],
        [this.max ? "restore" : "max", maximize, "Maximize"],
        ["close", (_, c) => this.command("exit", c), "Close"],
      ],
      body: own(this.busy ? div().p(u(15)).child("Please wait...") : this.dialog ? this.dialogBox(u) : this.editor(u)),
      status,
    }).w(w).h(h);
    const frame = div().relative().id("notepad-window").track_focus(this.focus).child(panel)
      .on_key_down((e, c) => {
        const name = KEYS[e.keystroke];
        if (!name) return;
        c.stop_propagation();
        this.command(name, c);
      })
      .on_window_mouse_move((e, c) => {
        if (e.pressed_button !== "left") this.dragTab = null;
        if (this.drag) return e.pressed_button === "left" ? this.resize(u, room, e.position, c) : this.drop();
        if (!e.pressed_button && !this.far && !this.moving) this.keepPlace(e.bounds);
      })
      .on_window_mouse_up("left", () => {
        if (this.drag) this.drop();
        this.dragTab = null;
      });
    const all = this.max ? frame : frame.children(this.grips(u));
    // Opened from the corner of Herdr's window for a drag of the left or top edge: the room up to where it is.
    return root(u, this.far ? div().pl(this.spot.x / room.zoom).pt(this.spot.y / room.zoom).child(all) : all);
  }

  // Minimized or brought back: from the taskbar, so a moment after this frame.
  show(cx, open) {
    this.visible = open;
    cx.timer.after(1, (c) => {
      if (this.closed) return;
      if (this.visible) return this.activate(c);
      this.tab().input.blur();
      this.entry.blur();
      this.persist();
    });
  }

  editor(u) {
    const text = Textarea.new(this.tab().input).size_full().font_family(mono()[0]).text_size(u(16)).line_height(u(18) + "px").text_color(C.text).bg(C.white);
    return v_flex().flex_1().min_h(0)
      .child(this.menuBar(u))
      .child(this.tabRow(u))
      .child(field(u, text, { pad: 4 }).flex_1().min_h(0));
  }

  statusLine(u) {
    const { input } = this.tab(), text = input.value();
    const lines = text.slice(0, input.selected_range().end).split("\n");
    const place = `Ln ${lines.length}, Col ${lines.at(-1).length + 1}      ${text.length} chars`;
    return own(well(u, div().truncate().child(this.message || place)).h(u(20)).flex_none());
  }

  menuBar(u) {
    const bar = h_flex().flex_none().h(u(21)).items_center();
    for (const [name, items] of Object.entries(MENUS)) {
      const open = this.menu === name;
      const title = div().px(u(6)).py(u(3)).bg(open ? C.navy : C.face).text_color(open ? C.white : C.text).hover((s) => s.bg(C.navy).text_color(C.white)).child(name);
      const list = v_flex().children(items.map((item) => {
        if (!item) return div().h(u(1)).bg(C.shadow).my(u(2));
        const [label, command, shortcut = ""] = item, on = (command === "wrap" || command === "status") && this[command];
        return h_flex().id("item-" + command).h(u(21)).px(u(9)).items_center().justify_between()
          .hover((s) => s.bg(C.navy).text_color(C.white))
          .on_click((_, c) => this.command(command, c))
          .child((on ? "✓ " : "") + label)
          .child(shortcut);
      }));
      bar.child(Popover.new("memo-menu-" + name)
        .open(open)
        .on_open_change((on, c) => {
          if (on) this.menu = name;
          else if (this.menu === name) this.menu = null;
          c.notify();
        })
        .trigger(title)
        .content(root(u, bevel(u, "raised", list, { pad: 1, bg: C.face }).w(u(188)))));
    }
    return bar;
  }

  // The tabs: a click shows one, a double-click renames it, dragging moves it.
  tabRow(u) {
    const tabs = this.tabs.map((t, i) => {
      const close = (_, c) => {
        this.index = i;
        this.close(c, false);
        c.notify();
      };
      const face = h_flex().items_center().gap(u(6))
        .child(div().max_w(u(125)).truncate().child((dirty(t) ? "*" : "") + t.name))
        .child(control(u, "del" + t.id, "close", close, "Close Tab"));
      return bevel(u, "raised", face, { pad: [2, 4], bg: i === this.index ? C.white : C.face }).id("tab" + t.id).flex_none().tooltip(t.path || t.name)
        .on_mouse_down("left", (e, c) => {
          c.stop_propagation();
          this.index = i;
          this.message = "";
          this.menu = null;
          if (e.click_count === 2) return this.command("rename", c);
          this.dragTab = t;
          this.activate(c);
        })
        .on_mouse_move((e, c) => {
          const from = this.tabs.indexOf(this.dragTab); // not this.index: a key can bring another tab to the front
          if (from < 0 || from === i || e.pressed_button !== "left") return;
          this.tabs.splice(from, 1);
          this.tabs.splice(i, 0, this.dragTab);
          this.index = i;
          this.pending = true;
          c.notify();
        });
    });
    return h_flex().flex_none().h(u(25))
      .child(h_flex().id("memo-tabs").flex_1().min_w(0).overflow_x_scroll().track_scroll(this.scroll).children(tabs))
      .child(button(u, "memo-add", "+", (_, c) => this.command("new", c), { w: 25, h: 23 }).flex_none());
  }

  dialogBox(u) {
    const { kind, title, all, names, path } = this.dialog;
    const box = v_flex().gap(u(9)).p(u(10)), actions = [];
    const action = (label, onClick) => actions.push(button(u, "dialog-" + label, label, (_, c) => onClick(c), { h: 23, minW: 65, disabled: this.busy }));
    if (kind === "warning") {
      const what = all ? `Close all ${this.tabs.length} tabs?` : "Close this tab?";
      box.child(h_flex().gap(u(8)).items_center().child(icon(u, "warning", 32)).child(div().flex_1().child(`${what} Unsaved changes will be lost.`)))
        .child(div().truncate().child(names.join(", ")));
      action(all ? "Save All" : "Save", (c) => this.save(c, all ? "all" : "save", all));
      action(all ? "Discard All" : "Discard", (c) => this.discard(c, all));
    } else if (kind === "replace") {
      box.child(div().truncate().child(path));
      action("Replace", (c) => this.accept(c));
    } else if (kind !== "error") {
      box.child(field(u, Input.new(this.entry).w_full().h(u(20)).text_size(u(13))).h(u(26)));
      action("OK", (c) => this.accept(c));
    }
    if (this.error) box.child(div().text_color("#990000").truncate().tooltip(this.error).child(this.error));
    action("Cancel", (c) => this.cancel(c));
    const heading = div().bg(C.navy).text_color(C.white).font_weight(700).p(u(4)).truncate().child(title);
    box.child(h_flex().justify_end().gap(u(5)).children(actions));
    return v_flex().flex_1().justify_center().px(u(8)).child(bevel(u, "window", v_flex().child(heading).child(box), { pad: 1, bg: C.face }));
  }

  // ---- the window's size

  // Its edges and corners, to drag. A dialog or a save would not outlive the new window of a left or top edge (grab).
  grips(u) {
    const sides = Object.entries(RESIZE).filter(([side]) => !(this.dialog || this.busy) || !/[nw]/.test(side));
    return sides.map(([side, cursor]) => {
      const at = (edge) => side.includes(edge);
      let grip = div().absolute().id("grip-" + side);
      grip = at("n") ? grip.top(0) : at("s") ? grip.bottom(0) : grip.top(u(7)).bottom(u(7));
      grip = at("w") ? grip.left(0) : at("e") ? grip.right(0) : grip.left(u(7)).right(u(7));
      if (side.length === 2) grip = grip.w(u(8)).h(u(8));
      else grip = cursor === "ns" ? grip.h(u(3)) : grip.w(u(3));
      return grip[`cursor_${cursor}_resize`]().on_mouse_down("left", (e, c) => {
        c.stop_propagation();
        this.grab(side, e.position);
      });
    });
  }

  // An edge or corner is pressed. Herdr keeps a window's top left where it is and cuts off what is drawn outside
  // it, so for the left or top edge to follow the pointer the taskbar opens the window again from the corner of
  // Herdr's window, with the room to grow into (syncWindows), and once more where it ends up (drop).
  // shortcut: Undo and the scrolled place start over then, as Herdr frees a text box with its window; when Herdr can
  // move an open window, move it.
  grab(side, position) {
    this.box = clamp(unit(), screen(), this.box); // as it is drawn: the kept size may be from a bigger window
    const place = shared(PLACE), drag = { ...this.box, ...position, side };
    if (!/[nw]/.test(side)) return void (this.drag = drag);
    if (!place) return; // not known before the pointer has been over the window, and it is over it now
    setShared(DRAG, { ...drag, px: place.x, py: place.y });
    this.reopen();
  }

  reopen() {
    this.moving = true; // this window is about to close: where it is now is no longer its place
    this.persist(); // the caret too, which only a change of the text would have written
    setShared(MOVE, this.overlay);
  }

  resize(u, room, position, c) {
    const { side, w, h, x, y, px, py } = this.drag, dx = (position.x - x) / room.zoom, dy = (position.y - y) / room.zoom;
    const west = side.includes("w"), north = side.includes("n");
    // A left or top edge stops at the edge of Herdr's window.
    this.box = clamp(u, room, {
      w: west ? Math.min(w - dx, w + px / room.zoom) : w + (side.includes("e") ? dx : 0),
      h: north ? Math.min(h - dy, h + py / room.zoom) : h + (side.includes("s") ? dy : 0),
    });
    // The corner moves by what the size changed.
    if (this.far) this.spot = { x: px + (west ? (w - this.box.w) * room.zoom : 0), y: py + (north ? (h - this.box.h) * room.zoom : 0) };
    c.notify();
  }

  // Where the window is (window px): Herdr moves it by its title bar and does not say where to. The taskbar opens
  // it there the next time (syncWindows).
  // shortcut: taken to be the same px `at` is given in, which holds at zoom 1; check both if the zoom is used.
  keepPlace({ x, y }) {
    const place = shared(PLACE);
    if (place?.x !== x || place?.y !== y) setShared(PLACE, { x, y });
  }

  // The drag is over (or its button was let go where no release was seen): the size is kept, and a window opened
  // for the drag is opened again where it ended up.
  drop() {
    this.drag = null;
    setShared(SIZE, this.box);
    if (!shared(DRAG)) return;
    if (this.far) setShared(PLACE, this.spot);
    setShared(DRAG, null);
    this.reopen();
  }
}
