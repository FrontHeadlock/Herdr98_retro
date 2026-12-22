// The Explorer tab: the files where the focused terminal is, on this Mac or the space's machine.
//   Address     the folder, or a path to go to: ~ is the home folder, a relative path is from the folder shown. A
//               folder opens, a file opens as Preview (a .md file in the viewer). Typing lists the folders that match
//   Find Now    names under the folder, or the lines of its files
//   The list    a click selects a row, a double-click opens it, a right-click copies its full path
// Each place keeps its own state: folder, search, history (state()). The programs it runs are in scripts.js.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, focused, panes, exec, shared, setShared, checking, home } from "herdr";
import { openAgent, C, mono, unit, button, field, group, radio, statusBar, page, win98Icon, missing } from "../w98.js";
import { noPython, pythonMissing } from "../python.js";
import { LIST, FOLDERS, RESOLVE } from "./scripts.js";

const MOST_PLACES = 40, MOST_HISTORY = 40;
const SEARCHES = { Folder: ["Names", "Search file and folder names"], Project: ["File contents", "Search inside files"] };

const PYTHON = "/usr/bin/python3";
const baseName = (path) => (path === "/" ? "/" : path.split("/").pop());
/** What the Address box says: the previewed file, else the folder. */
const shownPath = (s) => s.file || s.dir;

function fileIcon(name) {
  if (/[.](sh|zsh|bash|bat|cmd|command|exe|py|js|ts|go|rb|pl)$/i.test(name)) return "dos";
  if (/[.](json|ya?ml|toml|ini|conf|cfg|plist|env)$/i.test(name)) return "settings";
  if (/[.](png|jpe?g|gif|bmp|svg|ico|webp)$/i.test(name)) return "display";
  return "documents";
}

export default class Explorer extends View {
  init(_, cx) {
    this.places = new Map();
    // The machines (null: this Mac) without python3: a new place there is not read by itself, as each run makes macOS
    // offer the install again (python.js).
    this.missing = new Set();
    this.prepare(cx);
  }

  // The state of the place shown: the active space, the focused terminal and its folder.
  state() {
    const space = spaces().find((x) => x.active), f = focused();
    const root = panes().find((x) => x.pane === f?.pane)?.cwd || f?.cwd || space?.folder || home() || "~";
    const key = JSON.stringify([space?.id, f?.tab, f?.pane, root]);
    if (!this.places.has(key)) {
      if (this.places.size >= MOST_PLACES) this.places.delete(this.places.keys().next().value);
      // seq, dropSeq: the newest read of the list and of the popup; an answer to an older one is dropped.
      this.places.set(key, { root, on: space?.machine ?? null, dir: root, file: "", kind: "Folder", query: "", history: [], rows: [], note: "Press Refresh to read this folder.", seq: 0, drop: null, dropSeq: 0 });
    }
    return this.places.get(key);
  }

  prepare(cx) {
    const s = this.state();
    if (s.search) return;
    this.setSearch(s, "");
    s.address = InputState.new({ value: shownPath(s) });
    s.addressFor = shownPath(s);
    s.address.on("submit", (_, c) => {
      s.drop = null;
      this.go(s, c);
    });
    // Typing shows the folders that match, a moment after the last key.
    s.address.on("change", (_, c) => {
      const typed = s.address.value();
      if (typed === s.addressFor) return;
      const n = ++s.dropSeq;
      c.timer.after(140, (cx) => {
        if (n === s.dropSeq) this.folders(s, cx, typed.trim());
      });
    });
    if (!this.missing.has(s.on)) this.load(s, cx);
  }

  setSearch(s, value) {
    s.search = InputState.new({ value });
    s.search.on("submit", (_, c) => this.find(s, c));
  }

  // ---- where to

  // Fills the popup under Address: the folders that match what is typed or, without it, the folders that hold this
  // one and then its subfolders.
  folders(s, c, typed) {
    if (this.missing.has(s.on)) return; // it reads with the same python3
    const browse = typed === undefined, n = ++s.dropSeq;
    c.spawn(async (cx) => {
      try {
        const r = await exec(PYTHON, ["-I", "-c", FOLDERS, browse ? s.dir + "/" : typed, s.dir], { on: s.on, timeout: 8000 });
        if (n !== s.dropSeq) return;
        const { dir, dirs, up } = JSON.parse(r.stdout);
        const row = (path, indent) => ({ path, label: baseName(path).normalize("NFC"), indent, icon: "folder" });
        const items = browse
          ? [...up.map(row), { ...row(dir, up.length), icon: "folder-open", here: true }, ...dirs.map((path) => row(path, up.length + 1))]
          : dirs.map((path) => row(path, 0));
        s.drop = items.length ? { browse, items } : null;
      } catch {
        if (n === s.dropSeq) s.drop = null;
      }
      cx.notify();
    });
  }

  closeFolders(s) {
    s.drop = null;
    s.dropSeq++;
  }

  // Goes to the typed path, checked where the files are.
  go(s, c) {
    const typed = s.address.value().trim();
    if (!typed || typed === shownPath(s)) {
      s.address.set_value(shownPath(s));
      return;
    }
    s.addressNote = "";
    c.notify();
    const going = (s.going = {}); // a later Go, or anything opened meanwhile, drops this one's answer
    c.spawn(async (cx) => {
      try {
        const r = await exec("/bin/sh", ["-c", RESOLVE, "sh", typed, s.dir], { on: s.on, timeout: 8000 });
        if (s.going !== going) return;
        const [kind, path] = r.stdout.trim().split("\n");
        if (kind === "d" || kind === "f") {
          this.open(s, cx, path, kind === "f");
          s.addressFor = shownPath(s);
          s.address.set_value(s.addressFor);
        } else s.addressNote = `Can't find "${typed}"`;
      } catch (e) {
        if (s.going === going) s.addressNote = String(e).slice(-120);
      }
      cx.notify();
    });
  }

  open(s, c, path, file = false) {
    this.closeFolders(s);
    if (file && /[.]md$/i.test(path)) {
      const tab = spaces().find((x) => x.active)?.tabs.find((t) => t.active)?.id;
      if (tab) {
        const docs = shared("desk98.docs") || {};
        setShared("desk98.docs", { ...docs, [tab]: { path, on: s.on, split: Boolean(docs[tab]?.split) } });
        return;
      }
    }
    this.remember(s);
    if (file) s.file = path;
    else {
      Object.assign(s, { dir: path, file: "", query: "" });
      this.setSearch(s, "");
    }
    this.load(s, c);
  }

  remember(s) {
    s.history.push({ dir: s.dir, file: s.file, kind: s.kind, query: s.query });
    if (s.history.length > MOST_HISTORY) s.history.shift();
  }

  back(s, c) {
    if (!s.history.length) return;
    Object.assign(s, s.history.pop());
    this.setSearch(s, s.query);
    this.load(s, c);
  }

  // ---- what is there

  find(s, c, kind = s.kind) {
    const query = s.search.value().trim();
    if (query !== s.query || kind !== s.kind || s.file) this.remember(s);
    Object.assign(s, { query, kind, file: "" });
    this.load(s, c);
  }

  load(s, cx) {
    if (checking()) {
      s.note = "";
      return;
    }
    const n = ++s.seq, searching = s.query && !s.file;
    const args = searching ? [s.kind, s.dir, s.query] : ["Files", s.dir, s.file];
    Object.assign(s, { selected: null, rows: [], note: "Loading...", going: null });
    this.missing.delete(s.on);
    cx.notify();
    cx.spawn(async (c) => {
      try {
        const r = await exec(PYTHON, ["-I", "-c", LIST, ...args], { on: s.on, timeout: 13000 });
        if (n !== s.seq) return;
        if (r.code) throw Error(noPython(r.stderr) ? r.stderr : r.stderr.trim().split("\n").pop());
        const rows = JSON.parse(r.stdout);
        if (!Array.isArray(rows)) throw Error("The list could not be read.");
        s.rows = rows;
        s.note = "No matches";
      } catch (e) {
        if (n === s.seq) {
          // No python3 where the files are: said as that, with how to install it.
          if (noPython(e)) this.missing.add(s.on);
          s.note = String(e).slice(-180);
        }
      }
      c.notify();
    });
  }

  copyPath(s, c, path) {
    c.write_to_clipboard(path);
    const notice = (s.copyNotice = {});
    c.notify();
    c.timer.after(1800, (cx) => {
      if (s.copyNotice !== notice) return;
      s.copyNotice = null;
      cx.notify();
    });
  }

  // ---- drawing

  render(cx) {
    const u = unit(), s = this.state();
    if (!s.search) {
      cx.timer.after(1, (c) => this.prepare(c));
      return div().child("Loading...");
    }
    this.followRequest(s, cx);
    if (s.addressFor !== shownPath(s)) {
      s.addressFor = shownPath(s);
      s.address.set_value(s.addressFor);
      s.addressNote = "";
    }
    const body = v_flex().relative().size_full().min_h(0).p(u(6)).gap(u(5))
      .child(this.addressBar(u, s))
      .when(Boolean(s.addressNote), (el) => el.child(div().text_color(C.warnText).truncate().child(s.addressNote)))
      .child(this.placeButtons(u, s))
      .child(group(u, v_flex().gap(u(5)).child(this.findBox(u, s)).child(this.findIn(u, s)), { pad: [6, 6] }))
      .child(field(u, this.list(u, s), { pad: [1, 1] }).flex_1().min_h(0))
      .child(this.status(u, s));
    if (s.drop) body.child(this.foldersPopup(u, s));
    return page(u, body);
  }

  // Notepad's Notes Folder asks for its folder here (shared desk98.folder).
  followRequest(s, cx) {
    const asked = shared("desk98.folder");
    if (!asked || s.on || this.opening) return;
    this.opening = true;
    cx.timer.after(1, (c) => {
      this.opening = false;
      setShared("desk98.folder", null);
      this.open(s, c, asked.path);
    });
  }

  button(u, id, label, tooltip, onClick, o = {}) {
    return button(u, id, label, (_, c) => {
      onClick(c);
      c.notify();
    }, { h: 23, tooltip, ...o });
  }

  addressBar(u, s) {
    const box = h_flex().gap(u(3)).items_center()
      .child(win98Icon(u, s.file ? fileIcon(s.file) : "folder-open", 16))
      .child(Input.new(s.address).flex_1().min_w(0).h(u(17)).bg(C.white).text_color(C.text));
    const toggleFolders = (c) => {
      // The press on this button has just closed the popup (on_mouse_down_out): the click is not to open it again.
      if (s.drop?.browse || Date.now() - (s.dropClosed ?? 0) < 250) this.closeFolders(s);
      else this.folders(s, c);
    };
    const go = (c) => {
      s.drop = null;
      this.go(s, c);
    };
    return h_flex().gap(u(4)).items_center()
      .child(div().flex_none().child("Address"))
      .child(field(u, box, { pad: [1, 2] }).flex_1().min_w(0).h(u(23)))
      .child(this.button(u, "drop", "▾", "Folders: the ones that hold this one, and its subfolders", toggleFolders, { w: 22, pad: [0, 0] }).flex_none())
      .child(this.button(u, "go", "Go", "Go to the path typed in Address (Enter)", go, { w: 34 }).flex_none());
  }

  placeButtons(u, s) {
    return h_flex().gap(u(3)).children([
      this.button(u, "back", "Back", "Back", (c) => this.back(s, c), { disabled: !s.history.length }),
      this.button(u, "here", "Terminal", "Focused terminal's folder", (c) => this.open(s, c, s.root)),
      this.button(u, "home", "Home", "Home folder", (c) => this.open(s, c, home())),
      this.button(u, "refresh", "Refresh", "Refresh", (c) => this.load(s, c)),
      this.button(u, "agent", "Agent...", "Start an agent in this folder...", () => openAgent({ folder: s.dir, on: s.on })),
    ].map((b) => b.flex_1()));
  }

  findBox(u, s) {
    const box = Input.new(s.search).w_full().h(u(17)).px(u(2)).bg(C.white).text_color(C.text);
    const clear = (c) => {
      this.setSearch(s, "");
      this.find(s, c);
    };
    return h_flex().gap(u(3)).items_center()
      .child(field(u, box, { pad: [1, 1] }).flex_1().min_w(0).h(u(23)))
      .child(this.button(u, "find", "Find Now", "Search (Enter)", (c) => this.find(s, c), { w: 60 }).flex_none())
      .child(this.button(u, "clear", "Clear", "Clear search", clear, { w: 46, disabled: !s.query && !s.search.value() }).flex_none());
  }

  findIn(u, s) {
    const option = ([kind, [label, tooltip]]) => radio(u, "mode-" + kind, label, kind === s.kind, (_, c) => {
      if (kind !== s.kind || s.file) this.find(s, c, kind);
      c.notify();
    }, { tooltip });
    return h_flex().gap(u(12)).items_center().child(div().flex_none().child("Look in:")).children(Object.entries(SEARCHES).map(option));
  }

  list(u, s) {
    const list = v_flex().id("explorer-" + s.seq).flex_1().min_h(0).overflow_y_scrollbar();
    if (!s.rows.length) list.child(this.missing.has(s.on) ? missing(u, pythonMissing(s.on)) : div().p(u(4)).child(s.note));
    return list.children(s.rows.map(([label, path, kind], i) => (!kind && s.file ? this.textLine(u, i, label) : this.entry(u, s, i, { label, path, kind }))));
  }

  // A line of the previewed file, in the DOS font so columns and indents line up.
  textLine(u, i, line) {
    const [family, size, height] = mono();
    return div().id("e" + i).flex_none().h(u(height)).px(u(3)).font_family(family).text_size(u(size)).line_height(`${u(height)}px`).whitespace_nowrap().child(line || " ");
  }

  // A file, a folder ("▸ name", ".. parent/") or a plain remark. Selected by its row, not its path: a search can
  // list one path twice.
  entry(u, s, i, { label, path, kind }) {
    const name = String(label || " ").replace(/^▸\s+/, "");
    const row = h_flex().id("e" + i).flex_none().h(u(18)).px(u(3)).gap(u(4)).items_center()
      .child(kind ? win98Icon(u, kind === "dir" ? "folder" : fileIcon(name), 16) : div().w(u(16)).flex_none())
      .child(div().flex_1().min_w(0).truncate().child(name === ".." ? "(up one level)" : name));
    if (!kind) return row;
    return row.cursor_pointer()
      .tooltip(path + "\nDouble-click to open · Right-click to copy path")
      .on_mouse_down("right", (_, c) => {
        c.stop_propagation();
        this.copyPath(s, c, path);
      })
      .when(s.selected === i, (x) => x.bg(C.navy).text_color(C.white))
      .on_click((e, c) => {
        const open = e.click_count === 2 && s.selected === i;
        s.selected = i;
        c.notify();
        if (open) this.open(s, c, path, kind === "file");
      });
  }

  status(u, s) {
    const searching = s.query && !s.file;
    const entries = s.rows.filter(([label, , kind]) => kind && !(kind === "dir" && label.startsWith(".."))).length;
    const count = s.file ? `${s.rows.length - 1} line(s)` : searching ? `${entries} found` : `${entries} object(s)`;
    let where = s.on ? `On ${s.on}` : "My Computer";
    if (s.note === "Loading..." && !s.rows.length) where = "Working...";
    else if (s.file) where = "Preview";
    else if (searching) where = `${SEARCHES[s.kind][0]} matching "${s.query}"`;
    return statusBar(u, [s.copyNotice ? "Path copied" : count, [where, 150]]);
  }

  foldersPopup(u, s) {
    const rows = s.drop.items.map((it, i) =>
      h_flex().id("dd" + i).flex_none().h(u(18)).pl(u(4 + it.indent * 10)).pr(u(6)).gap(u(4)).items_center().cursor_pointer()
        .when(Boolean(it.here), (x) => x.font_weight(700))
        .hover((x) => x.bg(C.navy).text_color(C.white))
        .on_mouse_down("left", (_e, c) => c.stop_propagation())
        .on_click((_, c) => {
          s.drop = null;
          if (it.path !== s.dir) this.open(s, c, it.path);
          else c.notify();
        })
        .child(win98Icon(u, it.icon, 16))
        .child(div().flex_1().min_w(0).truncate().child(it.label)));
    const box = div().flex().flex_col().bg(C.white).border(u(1)).border_color(C.dark).shadow_md()
      .on_mouse_down_out((_e, c) => {
        this.closeFolders(s);
        s.dropClosed = Date.now();
        c.notify();
      })
      .on_key_down((e, c) => {
        if (e.key !== "escape") return;
        this.closeFolders(s);
        c.stop_propagation();
        c.notify();
      })
      .child(v_flex().id("addr-drop").max_h(u(280)).overflow_y_scroll().py(u(1)).children(rows));
    // Under the Address box: the panel's padding, the box, a pixel.
    return div().absolute().top(u(6 + 23 + 1)).left(u(52)).right(u(6)).child(box);
  }
}
