import { div, image } from "gpui-kit";
import { h_flex, v_flex, Popover, Textarea, TextareaState, Input, InputState, ScrollHandle } from "gpui-base";
import { run, spaces, checking, shared, setShared, readTextFile, writeTextFile, exec, settings, home } from "herdr";
import { C, unit, root, win, button, control, field, well, icon, own, bevel } from "./kit.js";

const APP = "desk98.notepad",
  DRAFT = "desk98.recovery",
  SIZE = "desk98.size";
// Mac: notes live in ~/Desktop/docs/Notepad. The editor uses the MS-DOS pixel font (Fixedsys stand-in);
// Herdr98 VGA and Herdr98 Sans carry pixel Hangul (fonts/).
const DIR = home() + "/Desktop/docs/Notepad";
const EDIT = "Herdr98 VGA";
const fam = (_s) => "Herdr98 Sans";
const basename = (p) => p.split("/").pop();
const dirty = (t) => t.input.value() !== (t.saved ?? "");
function stamp() {
  const d = new Date(),
    pad = (n) => String(n).padStart(2, "0");
  return (
    d.getFullYear() +
    "-" +
    pad(d.getMonth() + 1) +
    "-" +
    pad(d.getDate()) +
    "_" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds())
  );
}
function filename(t) {
  const name = t.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim();
  return /^Memo \d+$/.test(name) ? stamp() + ".md" : name + (/\.(txt|md)$/i.test(name) ? "" : ".md");
}
function bounds() {
  const z = settings()?.zoom || 1,
    view = checking() ? { width: 1100, height: 800 } : window.viewport_size();
  return { z, w: view.width / z, h: view.height / z - unit()(54) };
}
export default class Notepad {
  init(_, cx) {
    this.focus = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.entry = InputState.new();
    this.entry.on("submit", (_, c) => this.accept(c));
    this.entry.on("change", (_, c) => {
      this.error = "";
      c.notify();
    });
    this.box = shared(SIZE) || { w: 550, h: 365 };
    this.seq = 0;
    this.tabs = [];
    this.wrap = true;
    this.status = true;
    this.message = "";
    this.error = "";
    const data = shared(DRAFT);
    this.wrap = data?.wrap ?? true;
    for (const t of data?.tabs || []) this.add(t);
    if (!this.tabs.length) this.add({});
    this.index = Math.min(data?.index || 0, this.tabs.length - 1);
    if (checking()) return;
    this.visible = shared(APP) === "open";
    if (this.visible) this.activate(cx);
    cx.timer.every(350, (c) => {
      if (this.pending) this.persist();
      if (!this.visible || this.dialog || this.closed || !this.tabs.length) return;
      const pos = this.tab().input.selected_range().end;
      if (this.pos !== pos) {
        this.pos = pos;
        c.notify();
      }
    });
  }
  // The window is closing: write the draft now, as the 350 ms tick will not come again.
  cleanup() {
    if (this.pending) this.persist();
  }
  tab() {
    return this.tabs[this.index];
  }
  add(data) {
    const input = TextareaState.new({ value: data.text || "", rows: 5 });
    input.set_soft_wrap(this.wrap);
    let id = ++this.seq;
    while (this.tabs.some((t) => t.name === "Memo " + id)) id = ++this.seq;
    // In a draft, `same` stands for "saved as it is shown": the text is then kept once (persist).
    const tab = { id, input, name: data.name || "Memo " + id, path: data.path || "", saved: data.same ? data.text || "" : (data.saved ?? null) };
    this.tabs.push(tab);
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
    setShared(DRAFT, {
      index: this.index,
      wrap: this.wrap,
      // The draft is plain text in Herdr's shared.json, rewritten as one types: a tab that is saved as it
      // stands says so with `same` rather than holding its text a second time in `saved`.
      tabs: this.tabs.map((t) => {
        const text = t.input.value(), same = t.saved !== null && t.saved === text;
        return { name: t.name, path: t.path, ...(same ? { same: true } : { saved: t.saved }), text, range: t.input.selected_range() };
      }),
    });
  }
  activate(c) {
    this.pending = true;
    c.timer.after(1, () => {
      if (!this.closed && this.visible) {
        if (this.dialog) {
          if (["find", "open", "rename", "save"].includes(this.dialog.kind)) this.entry.focus();
          else this.focus.focus();
        } else {
          this.tab().input.focus();
          this.scroll.scroll_to_item(this.index);
        }
      }
    });
    c.notify();
  }
  cancel(c) {
    if (this.busy) return;
    this.dialog = null;
    this.queue = null;
    this.error = "";
    this.activate(c);
  }
  ask(c, kind, title, value = "") {
    this.tab().input.blur();
    this.dialog = { kind, title };
    this.error = "";
    this.entry.set_value(value);
    c.timer.after(1, () => {
      if (["find", "open", "rename", "save"].includes(this.dialog?.kind)) this.entry.focus();
      else this.focus.focus();
    });
    c.notify();
  }
  request(c, all = false) {
    const targets = all ? this.tabs : [this.tab()];
    const changed = targets.filter(dirty);
    if (!changed.length) return this.remove(c, all);
    this.ask(c, "warning", all ? "Close Notepad" : "Close Tab");
    this.dialog.all = all;
    this.dialog.names = changed.map((t) => t.name);
  }
  remove(c, all) {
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
  start(c, mode, close = null) {
    const items = mode === "all" ? this.tabs.filter(dirty) : [this.tab()];
    this.queue = { items, mode, close };
    this.next(c);
  }
  next(c) {
    const { items, mode, close } = this.queue;
    if (!items.length) {
      if (close !== null) return this.remove(c, close);
      this.cancel(c);
      return;
    }
    const t = items[0];
    if (mode === "quick") return this.write(c, DIR + "/" + stamp() + ".md", null, true);
    if (t.path && mode !== "as") return this.write(c, t.path, t.saved);
    this.ask(c, "save", "Save As - " + t.name, t.path || DIR + "/" + filename(t));
  }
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
      if (done) done(ctx);
      ctx.notify();
    });
  }
  askError(c, error) {
    this.ask(c, "error", "Notepad");
    this.error = error;
  }
  write(c, path, expected, quick = false) {
    const t = this.queue.items[0],
      text = t.input.value();
    this.work(c, async () => {
      if (path.startsWith(DIR + "/")) {
        const r = await exec("/bin/mkdir", ["-p", "--", DIR]);
        if (r.code) throw Error(r.stderr);
      }
      if (quick) {
        const base = path.slice(0, -3);
        for (let i = 2; (await readTextFile(path)) !== null; i++) path = base + "_" + i + ".md";
      }
      await writeTextFile(path, text, expected);
      t.path = path;
      t.name = basename(path);
      t.saved = text;
      this.message = "Saved  " + path;
      this.queue.items.shift();
      this.persist();
      return (ctx) => this.next(ctx);
    });
  }
  accept(c) {
    if (this.busy || !this.dialog) return;
    const d = this.dialog,
      v = this.entry.value().trim(),
      t = this.tab();
    if (d.kind === "warning") return;
    if (d.kind === "replace") return this.write(c, d.path, d.expected);
    if (d.kind === "rename") {
      if (v) t.name = v;
      return this.cancel(c);
    }
    if (d.kind === "find") {
      if (!v) return;
      const text = t.input.value(),
        from = t.input.selected_range().end;
      let i = text.indexOf(v, from);
      if (i < 0) i = text.indexOf(v);
      if (i < 0) {
        this.error = "Text not found";
        c.notify();
        return;
      }
      this.lastQuery = v;
      t.input.set_selected_range({ start: i, end: i + v.length });
      return this.cancel(c);
    }
    if (d.kind === "open" || d.kind === "save") {
      if (!/^\/.*\.(md|txt)$/i.test(v)) {
        this.error = "Enter an absolute .md or .txt path";
        c.notify();
        return;
      }
      return this.work(c, async () => {
        const existing = await readTextFile(v);
        if (d.kind === "open") {
          if (existing === null) throw Error("File not found");
          return (ctx) => {
            this.add({ name: basename(v), text: existing, saved: existing, path: v });
            this.cancel(ctx);
          };
        }
        if (existing !== null)
          return (ctx) => {
            this.ask(ctx, "replace", "Replace existing file?");
            Object.assign(this.dialog, { path: v, expected: existing });
          };
        return (ctx) => this.write(ctx, v, null);
      });
    }
    this.cancel(c);
  }
  command(name, c) {
    if (this.busy) return;
    if (this.dialog) {
      if (name === "escape") this.cancel(c);
      return;
    }
    this.menu = null;
    this.message = "";
    switch (name) {
      case "new":
        this.add({});
        this.activate(c);
        break;
      case "next":
        this.index = (this.index + 1) % this.tabs.length;
        this.activate(c);
        break;
      case "close":
        this.request(c);
        break;
      case "exit":
        this.request(c, true);
        break;
      case "open":
        this.ask(c, "open", "Open", DIR + "/");
        break;
      case "rename":
        this.ask(c, "rename", "Rename Tab", this.tab().name);
        break;
      case "find":
        this.ask(c, "find", "Find", this.lastQuery || "");
        break;
      case "wrap":
        this.wrap = !this.wrap;
        for (const t of this.tabs) t.input.set_soft_wrap(this.wrap);
        this.pending = true;
        break;
      case "status":
        this.status = !this.status;
        break;
      case "select":
        this.tab().input.set_selected_range({ start: 0, end: this.tab().input.value().length });
        break;
      case "copy": {
        const a = this.tab().input,
          r = a.selected_range();
        c.write_to_clipboard(a.value().slice(r.start, r.end));
        break;
      }
      case "paste": {
        const text = c.read_from_clipboard();
        if (text) this.tab().input.replace(text);
        break;
      }
      case "folder":
        this.openFolder(c);
        break;
      case "save":
      case "as":
      case "quick":
      case "all":
        this.start(c, name);
        break;
    }
    c.notify();
  }
  openFolder(c) {
    if (spaces().find((s) => s.active)?.machine) return this.askError(c, "Open Notes Folder from a local Space.");
    this.work(c, async () => {
      const r = await exec("/bin/mkdir", ["-p", "--", DIR]);
      if (r.code) throw Error(r.stderr);
      return () => {
        run("layout.show", { id: "space-tools" });
        run("layout.select", { stack: "panel-body", child: "explorer" });
        setShared("desk98.folder", { path: DIR, time: Date.now() });
      };
    });
  }
  popup(u, cx) {
    const d = this.dialog;
    const box = v_flex().gap(u(9)).p(u(10));
    const actions = h_flex().justify_end().gap(u(5));
    const action = (label, fn) =>
      actions.child(button(u, "dialog-" + label, label, (_, c) => fn(c), { h: 23, minW: 65, disabled: this.busy }));
    if (d.kind === "warning") {
      box
        .child(
          h_flex()
            .gap(u(8))
            .items_center()
            .child(icon(u, "warning", 32))
            .child(
              div()
                .flex_1()
                .child((d.all ? "Close all " + this.tabs.length + " tabs?" : "Close this tab?") + " Unsaved changes will be lost."),
            ),
        )
        .child(
          div()
            .font_family(fam(d.names.join("")))
            .truncate()
            .child(d.names.join(", ")),
        );
      action(d.all ? "Save All" : "Save", (c) => this.start(c, d.all ? "all" : "save", d.all));
      action(d.all ? "Discard All" : "Discard", (c) => this.remove(c, d.all));
    } else if (d.kind === "replace") {
      box.child(div().font_family(fam(d.path)).truncate().child(d.path));
      action("Replace", (c) => this.accept(c));
    } else if (d.kind !== "error") {
      box.child(field(u, Input.new(this.entry).w_full().h(u(20)).text_size(u(13)).font_family(fam(this.entry.value()))).h(u(26)));
      action("OK", (c) => this.accept(c));
    }
    if (this.error) box.child(div().text_color("#990000").truncate().tooltip(this.error).child(this.error));
    action("Cancel", (c) => this.cancel(c));
    return v_flex()
      .flex_1()
      .justify_center()
      .px(u(8))
      .child(
        bevel(
          u,
          "window",
          v_flex()
            .child(div().bg(C.navy).text_color(C.white).font_weight(700).p(u(4)).truncate().child(d.title))
            .child(box.child(actions)),
          { pad: 1, bg: C.face },
        ),
      );
  }
  toolbar(u) {
    const menus = {
      File: [
        ["New", "new"],
        ["Open...", "open"],
        ["Save", "save"],
        ["Save As...", "as"],
        ["Quick Save", "quick"],
        ["Save All", "all"],
        ["Notes Folder", "folder"],
        ["Exit", "exit"],
      ],
      Edit: [
        ["Find...", "find"],
        ["Select All", "select"],
        ["Copy", "copy"],
        ["Paste", "paste"],
        ["Rename Tab", "rename"],
        ["Close Tab", "close"],
      ],
      Format: [[(this.wrap ? "✓ " : "") + "Word Wrap", "wrap"]],
      View: [[(this.status ? "✓ " : "") + "Status Bar", "status"]],
    };
    const top = h_flex().flex_none().h(u(21)).items_center();
    const shortcuts = {
      new: "Cmd+N",
      open: "Cmd+O",
      save: "Cmd+S",
      as: "Cmd+Shift+S",
      quick: "Cmd+Alt+S",
      close: "Cmd+W",
      copy: "Cmd+C",
      paste: "Cmd+V",
      find: "Cmd+F",
      select: "Cmd+A",
    };
    for (const [name, rows] of Object.entries(menus)) {
      const trigger = div()
        .px(u(6))
        .py(u(3))
        .bg(this.menu === name ? C.navy : C.face)
        .text_color(this.menu === name ? C.white : C.text)
        .hover((s) => s.bg(C.navy).text_color(C.white))
        .child(name);
      const options = v_flex();
      for (const [label, key] of rows) {
        if (key === "exit" || key === "folder" || key === "rename") options.child(div().h(u(1)).bg(C.shadow).my(u(2)));
        options.child(
          h_flex()
            .id("item-" + key)
            .h(u(21))
            .px(u(9))
            .items_center()
            .justify_between()
            .hover((s) => s.bg(C.navy).text_color(C.white))
            .on_click((_, c) => this.command(key, c))
            .child(label)
            .child(shortcuts[key] || ""),
        );
      }
      top.child(
        Popover.new("memo-menu-" + name)
          .open(this.menu === name)
          .on_open_change((on, c) => {
            if (on) this.menu = name;
            else if (this.menu === name) this.menu = null;
            c.notify();
          })
          .trigger(trigger)
          .content(root(u, bevel(u, "raised", options, { pad: 1, bg: C.face }).w(u(188)))),
      );
    }
    return top;
  }
  strip(u) {
    const row = h_flex().id("memo-tabs").flex_1().min_w(0).overflow_x_scroll().track_scroll(this.scroll);
    this.tabs.forEach((t, i) => {
      const face = h_flex()
        .items_center()
        .gap(u(6))
        .child(
          div()
            .font_family(fam(t.name))
            .max_w(u(125))
            .truncate()
            .child((dirty(t) ? "*" : "") + t.name),
        )
        .child(
          control(
            u,
            "del" + t.id,
            "close",
            (_, c) => {
              this.index = i;
              this.request(c);
              c.notify();
            },
            "Close Tab",
          ),
        );
      row.child(
        bevel(u, "raised", face, { pad: [2, 4], bg: i === this.index ? C.white : C.face })
          .id("tab" + t.id)
          .flex_none()
          .tooltip(t.path || t.name)
          .on_mouse_down("left", (e, c) => {
            c.stop_propagation();
            this.index = i;
            this.message = "";
            this.menu = null;
            if (e.click_count === 2) this.command("rename", c);
            else {
              this.dragTab = t;
              this.activate(c);
            }
          })
          .on_mouse_move((e, c) => {
            if (this.dragTab && e.pressed_button === "left" && i !== this.index) {
              this.tabs.splice(this.index, 1);
              this.tabs.splice(i, 0, this.dragTab);
              this.index = i;
              this.pending = true;
              c.notify();
            }
          }),
      );
    });
    return h_flex()
      .flex_none()
      .h(u(25))
      .child(row)
      .child(button(u, "memo-add", "+", (_, c) => this.command("new", c), { w: 25, h: 23 }).flex_none());
  }
  grips(u, frame) {
    for (const side of ["n", "s", "e", "w", "nw", "se", "ne", "sw"]) {
      const corner = side.length === 2;
      let g = div()
        .absolute()
        .id("grip-" + side);
      if (side.includes("n")) g = g.top(0);
      else if (side.includes("s")) g = g.bottom(0);
      else g = g.top(u(7)).bottom(u(7));
      if (side.includes("w")) g = g.left(0);
      else if (side.includes("e")) g = g.right(0);
      else g = g.left(u(7)).right(u(7));
      if (corner) g = g.w(u(8)).h(u(8));
      else if (side === "n" || side === "s") g = g.h(u(3));
      else g = g.w(u(3));
      g = corner
        ? side === "nw" || side === "se"
          ? g.cursor_nwse_resize()
          : g.cursor_nesw_resize()
        : side === "n" || side === "s"
          ? g.cursor_ns_resize()
          : g.cursor_ew_resize();
      frame.child(
        g.on_mouse_down("left", (e, c) => {
          c.stop_propagation();
          this.drag = { ...this.box, ...e.position, side };
        }),
      );
    }
    return frame;
  }
  render(cx) {
    const show = checking() || shared(APP) === "open";
    if (show !== this.visible && !checking()) {
      this.visible = show;
      cx.timer.after(1, (c) => {
        if (this.closed) return;
        if (this.visible) this.activate(c);
        else {
          this.tab().input.blur();
          this.entry.blur();
          this.persist();
        }
      });
    }
    if (!show || this.closed) return div();
    const u = unit(),
      screen = bounds(),
      t = this.tab();
    const size = this.max ? screen : this.box;
    const w = Math.min(screen.w, Math.max(u(340), size.w)),
      h = Math.min(screen.h, Math.max(u(235), size.h));
    const maximize = (_, c) => {
      this.max = !this.max;
      c.notify();
    };
    const actions = [
      ["min", () => setShared(APP, "min"), "Minimize"],
      [this.max ? "restore" : "max", maximize, "Maximize"],
      ["close", (_, c) => this.command("exit", c), "Close"],
    ];
    let body, status;
    if (this.busy) body = div().p(u(15)).child("Please wait...");
    else if (this.dialog) body = this.popup(u, cx);
    else {
      body = v_flex()
        .flex_1()
        .min_h(0)
        .child(this.toolbar(u))
        .child(this.strip(u))
        .child(
          field(
            u,
            Textarea.new(t.input)
              .size_full()
              .font_family(EDIT)
              .text_size(u(16))
              .line_height(u(18) + "px")
              .text_color(C.text)
              .bg(C.white),
            { pad: 4 },
          )
            .flex_1()
            .min_h(0),
        );
      const text = t.input.value(),
        before = text.slice(0, t.input.selected_range().end).split("\n");
      if (this.status || this.message)
        status = well(
          u,
          div()
            .truncate()
            .font_family(fam(this.message))
            .child(
              this.busy
                ? "Saving..."
                : this.message ||
                    "Ln " + before.length + ", Col " + (before[before.length - 1].length + 1) + "      " + text.length + " chars",
            ),
        )
          .h(u(20))
          .flex_none();
    }
    const panel = win(u, {
      id: "notepad",
      title: "Notepad",
      icon: image("mods/herdr-desk/desk98/paper.svg").w(u(16)).h(u(16)),
      onDouble: maximize,
      controls: actions,
      body: own(body),
      status: status ? own(status) : null,
    })
      .w(w)
      .h(h);
    let frame = div()
      .relative()
      .id("notepad-window")
      .track_focus(this.focus)
      .child(panel)
      .on_key_down((e, c) => {
        const key = {
          "cmd-n": "new",
          "ctrl-tab": "next",
          "cmd-w": "close",
          "cmd-s": "save",
          "cmd-shift-s": "as",
          "cmd-alt-s": "quick",
          "cmd-o": "open",
          "cmd-f": "find",
          "escape": "escape",
        }[e.keystroke];
        if (key) {
          c.stop_propagation();
          this.command(key, c);
        }
      })
      .on_window_mouse_move((e, c) => {
        if (e.pressed_button !== "left") {
          this.drag = this.dragTab = null;
          return;
        }
        const d = this.drag;
        if (!d) return;
        const dx = (e.position.x - d.x) / screen.z,
          dy = (e.position.y - d.y) / screen.z;
        const width = d.w + (d.side.includes("w") ? -dx : d.side.includes("e") ? dx : 0);
        const height = d.h + (d.side.includes("n") ? -dy : d.side.includes("s") ? dy : 0);
        this.box = { w: Math.min(screen.w, Math.max(u(340), width)), h: Math.min(screen.h, Math.max(u(235), height)) };
        c.notify();
      })
      .on_window_mouse_up("left", () => {
        if (this.drag) setShared(SIZE, this.box);
        this.drag = null;
        this.dragTab = null;
      });
    if (!this.max) frame = this.grips(u, frame);
    return root(u, frame);
  }
}
