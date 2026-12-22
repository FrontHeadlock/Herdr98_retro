import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, focused, panes, exec, shared, setShared, checking, home } from "herdr";
import { openAgent, C, mono, unit, button, field, group, radio, statusBar, page, win98Icon, missing } from "../w98.js";
import { noPython, pythonMissing } from "../python.js";
// Rebuilt: the original embedded script was cut off in the photos. Same contract: argv mode, base, q; prints
// [[label, path, kind]] as JSON, kind "dir" | "file" | "" (a plain line). Limits per the guide, section 5.3.
const py = [
  "import os,sys,json,time",
  "from pathlib import Path",
  "mode,base,q=sys.argv[1:]",
  "root=Path(base).expanduser().resolve(strict=True)",
  "out=[]",
  "def add(label,path='',kind=''):out.append([label,path,kind])",
  "SKIP={'.git','node_modules','.venv','__pycache__','.cache'}",
  "HOME=Path.home().resolve()",
  "if mode=='Files' and q:",
  " f=Path(q).expanduser().resolve(strict=True)",
  " add('.. '+f.parent.name+'/',str(f.parent),'dir')",
  " data=f.open('rb').read(24000)",
  " if b'\\0' in data: add('(binary file - no preview)')",
  " else:",
  "  lines=data.decode('utf-8','replace').splitlines()",
  "  for l in lines[:250]: add(l.expandtabs(4)[:240] or ' ')",
  "  if len(lines)>250 or f.stat().st_size>24000: add('... (preview ends here)')",
  "elif mode=='Files':",
  " if root.parent!=root: add('..',str(root.parent),'dir')",
  " items=[]",
  " for e in os.scandir(root):",
  "  if e.is_symlink() or e.name=='.git': continue",
  "  items.append((not e.is_dir(),e.name.lower(),e.name,e.path,e.is_dir()))",
  " items.sort()",
  " for _,_,name,path,d in items[:500]: add(('\u25b8 '+name) if d else name,path,'dir' if d else 'file')",
  " if len(items)>500: add('... %d more not shown'%(len(items)-500))",
  "else:",
  " if str(root) in ('/','/Volumes','/Users','/System'): raise SystemExit('Pick a narrower folder to search.')",
  " needle=q.lower(); start=time.time(); hits=0; rel_match='/' in q",
  " for d,dirs,files in os.walk(root):",
  "  p=Path(d)",
  "  dirs[:]=sorted(x for x in dirs if x not in SKIP and not os.path.islink(os.path.join(d,x)) and not (root==HOME and p==HOME and x.startswith('.')))",
  "  if time.time()-start>7 or hits>=150: break",
  "  if mode=='Folder':",
  "   for name in dirs+sorted(files):",
  "    full=p/name; rel=str(full.relative_to(root))",
  "    if needle in (rel if rel_match else name).lower():",
  "     isd=full.is_dir(); add(('\u25b8 '+rel) if isd else rel,str(full),'dir' if isd else 'file'); hits+=1",
  "     if hits>=150: break",
  "  else:",
  "   for name in sorted(files):",
  "    full=p/name",
  "    try:",
  "     if full.is_symlink() or full.stat().st_size>4*1024*1024: continue",
  "     with full.open('rb') as fh:",
  "      if b'\\0' in fh.read(4096): continue",
  "     with full.open('r',encoding='utf-8',errors='replace') as fh:",
  "      for i,l in enumerate(fh,1):",
  "       if needle in l.lower():",
  "        add('%s:%d: %s'%(full.relative_to(root),i,l.strip()[:200]),str(full),'file'); hits+=1",
  "        if hits>=150: break",
  "    except OSError: continue",
  "    if hits>=150 or time.time()-start>7: break",
  " if hits>=150 or time.time()-start>7: add('... stopped at %d results'%hits)",
  "print(json.dumps(out))",
].join("\n");
// The Address popup's folders: argv typed path, the folder shown. Prints {dir, dirs: [path], up: [path]}: dir is
// the folder listed, dirs its subfolders whose names start with what follows the last "/" (case ignored; dot
// folders only when that starts with "."), up the folders that hold dir, outermost first.
const dirsPy = [
  "import os,sys,json",
  "t,base=sys.argv[1:]",
  "p=os.path.expanduser(t) if t.startswith('~') else (t if t.startswith('/') else os.path.join(base,t))",
  "d,pre=(p,'') if (not t or t.endswith('/')) else os.path.split(p)",
  "d=os.path.realpath(d or '/')",
  "try: names=sorted([n for n in os.listdir(d) if n.lower().startswith(pre.lower()) and (pre.startswith('.') or not n.startswith('.')) and os.path.isdir(os.path.join(d,n))],key=str.lower)[:80]",
  "except Exception: names=[]",
  "up=[]; x=d",
  "while True:",
  " up.insert(0,x); y=os.path.dirname(x)",
  " if y==x: break",
  " x=y",
  "print(json.dumps({'dir':d,'dirs':[os.path.join(d,n) for n in names],'up':up[:-1]}))",
].join("\n");

export default class Explorer extends View {
  init(_, cx) {
    this.map = new Map();
    this.prepare(cx);
  }
  state() {
    const sp = spaces().find((x) => x.active),
      f = focused(),
      root = panes().find((x) => x.pane === f?.pane)?.cwd || f?.cwd || sp?.folder || home() || "~";
    const key = JSON.stringify([sp?.id, f?.tab, f?.pane, root]);
    if (!this.map.has(key)) {
      if (this.map.size >= 40) this.map.delete(this.map.keys().next().value);
      this.map.set(key, { root, on: sp?.machine ?? null, dir: root, file: "", kind: "Folder", query: "", history: [], rows: [], seq: 0 });
    }
    return this.map.get(key);
  }
  prepare(cx) {
    const s = this.state();
    if (s.input) return;
    this.input(s, "");
    this.address(s);
    this.load(s, cx);
  }
  // The Address box: it shows the folder (or the previewed file) and takes a path to go to. Enter (or Go) goes:
  // ~ is the home folder, a relative path is from the folder shown; a folder opens, a file opens as Preview
  // (a .md file in the viewer). The path is checked where the files are (the space's machine).
  address(s) {
    s.addr = InputState.new({ value: s.file || s.dir });
    s.addrFor = s.file || s.dir;
    s.addr.on("submit", (_, c) => {
      s.drop = null;
      this.go(s, c);
    });
    // Typing shows the folders that match, a moment after the last key.
    s.addr.on("change", (_, c) => {
      const v = s.addr.value();
      if (v === s.addrFor) return;
      const n = ++s.dropSeq;
      c.timer.after(140, (cx) => {
        if (n === s.dropSeq) this.folders(s, cx, "complete", v.trim());
      });
    });
  }
  // Opens (or refreshes) the popup: mode "complete" (folders matching what is typed) or "browse" (the folders
  // that hold this one, then its subfolders).
  folders(s, c, mode, typed) {
    if (s.missing) return; // it reads with the same python3
    const n = ++s.dropSeq;
    c.spawn(async (cx) => {
      try {
        const r = await exec("/usr/bin/python3", ["-I", "-c", dirsPy, mode === "browse" ? s.dir + "/" : typed, s.dir], {
          on: s.on,
          timeout: 8000,
        });
        if (n !== s.dropSeq) return;
        const d = JSON.parse(r.stdout),
          name = (x) => (x === "/" ? "/" : x.split("/").pop());
        const items = [];
        if (mode === "browse") {
          d.up.forEach((x, i) => items.push({ path: x, label: name(x), indent: i, icon: "folder" }));
          items.push({ path: d.dir, label: name(d.dir), indent: d.up.length, icon: "folder-open", here: true });
          d.dirs.forEach((x) => items.push({ path: x, label: name(x), indent: d.up.length + 1, icon: "folder" }));
        } else d.dirs.forEach((x) => items.push({ path: x, label: name(x), indent: 0, icon: "folder" }));
        s.drop = items.length || mode === "browse" ? { mode, items, dir: d.dir } : null;
      } catch {
        if (n === s.dropSeq) s.drop = null;
      }
      cx.notify();
    });
  }
  go(s, c) {
    const typed = s.addr.value().trim();
    if (!typed || typed === (s.file || s.dir)) {
      s.addr.set_value(s.file || s.dir);
      return;
    }
    const sh =
      'p=$1; case $p in "~") p=$HOME;; "~/"*) p=$HOME/${p#"~/"};; /*) ;; *) p=$2/$p;; esac; ' +
      'if [ -d "$p" ]; then cd "$p" && echo "d"; pwd -P; elif [ -f "$p" ]; then cd "$(dirname "$p")" && echo "f"; echo "$(pwd -P)/$(basename "$p")"; else echo "n"; fi';
    s.addrNote = "";
    c.notify();
    c.spawn(async (cx) => {
      try {
        const r = await exec("/bin/sh", ["-c", sh, "sh", typed, s.dir], { on: s.on, timeout: 8000 });
        const [k, path] = r.stdout.trim().split("\n");
        if (k === "d" || k === "f") {
          this.open(s, cx, path, k === "f");
          s.addrFor = s.file || s.dir;
          s.addr.set_value(s.addrFor);
        } else s.addrNote = `Can't find "${typed}"`;
      } catch (e) {
        s.addrNote = String(e).slice(-120);
      }
      cx.notify();
    });
  }
  input(s, value) {
    s.input = InputState.new({ value });
    s.input.on("submit", (_, c) => this.search(s, c));
  }
  remember(s) {
    s.history.push({ dir: s.dir, file: s.file, kind: s.kind, query: s.query });
    if (s.history.length > 40) s.history.shift();
  }
  search(s, c) {
    const q = s.input.value().trim();
    if (q !== s.query || s.file) this.remember(s);
    s.query = q;
    s.file = "";
    this.load(s, c);
  }
  open(s, c, path, file = false) {
    s.drop = null;
    s.dropSeq = (s.dropSeq ?? 0) + 1;
    if (file && /[.]md$/i.test(path)) {
      const tab = spaces()
        .find((x) => x.active)
        ?.tabs.find((t) => t.active)?.id;
      if (tab) {
        const docs = shared("desk98.docs") || {};
        setShared("desk98.docs", { ...docs, [tab]: { path, on: s.on, split: !!docs[tab]?.split } });
        return;
      }
    }
    this.remember(s);
    if (file) s.file = path;
    else {
      s.dir = path;
      s.file = "";
      s.query = "";
      this.input(s, "");
    }
    this.load(s, c);
  }
  load(s, cx) {
    if (checking()) {
      s.note = "";
      return;
    }
    const n = ++s.seq,
      mode = s.query && !s.file ? s.kind : "Files",
      args = ["-I", "-c", py, mode, s.dir, mode === "Files" ? s.file : s.query];
    s.selectedRow = null;
    s.rows = [];
    s.note = "Loading...";
    s.missing = false;
    cx.notify();
    cx.spawn(async (c) => {
      try {
        const r = await exec("/usr/bin/python3", args, { on: s.on, timeout: 13000 });
        if (n !== s.seq) return;
        if (r.code) throw Error(noPython(r.stderr) ? r.stderr : r.stderr.trim().split("\n").pop());
        s.rows = JSON.parse(r.stdout);
        s.note = "No matches";
      } catch (e) {
        if (n === s.seq) {
          // No python3 where the files are: said as that, with how to install it.
          s.missing = noPython(e);
          s.note = s.missing ? "" : String(e).slice(-180);
        }
      }
      c.notify();
    });
  }
  render(cx) {
    const u = unit(),
      s = this.state();
    if (!s.input) {
      cx.timer.after(1, (c) => this.prepare(c));
      return div().child("Loading...");
    }
    const folder = shared("desk98.folder");
    if (folder && !s.on && !this.opening) {
      this.opening = true;
      cx.timer.after(1, (c) => {
        this.opening = false;
        setShared("desk98.folder", null);
        this.open(s, c, folder.path);
      });
    }
    if (!s.addr) this.address(s);
    s.dropSeq ??= 0;
    if (s.addrFor !== (s.file || s.dir)) {
      s.addrFor = s.file || s.dir;
      s.addr.set_value(s.addrFor);
      s.addrNote = "";
    }
    const tips = {
      go: "Go to the path typed in Address (Enter)",
      drop: "Folders: the ones that hold this one, and its subfolders",
      back: "Back",
      here: "Focused terminal's folder",
      home: "Home folder",
      refresh: "Refresh",
      agent: "Start an agent in this folder...",
      Folder: "Search file and folder names",
      Project: "Search inside files",
      find: "Search (Enter)",
      clear: "Clear search",
    };
    const btn = (id, t, fn, o = {}) =>
      button(
        u,
        id,
        t,
        (_, c) => {
          fn(c);
          c.notify();
        },
        { h: 23, tooltip: tips[id], ...o },
      );
    const go = (c) => this.load(s, c);
    const nav = h_flex()
      .gap(u(3))
      .child(
        btn(
          "back",
          "Back",
          (c) => {
            if (!s.history.length) return;
            Object.assign(s, s.history.pop());
            this.input(s, s.query);
            go(c);
          },
          { disabled: !s.history.length },
        ).flex_1(),
      )
      .child(btn("here", "Terminal", (c) => this.open(s, c, s.root)).flex_1())
      .child(btn("home", "Home", (c) => this.open(s, c, home())).flex_1())
      .child(btn("refresh", "Refresh", go).flex_1())
      .child(btn("agent", "Agent...", () => openAgent({ folder: s.dir, on: s.on ?? null })).flex_1());
    // Find: a group box with the text box, Find Now / Clear, and two option buttons for what to search.
    const pick = (k, c) => {
      if (k !== s.kind || s.file) {
        this.remember(s);
        s.file = "";
        s.kind = k;
        s.query = s.input.value().trim();
        go(c);
      }
    };
    const modes = h_flex()
      .gap(u(12))
      .items_center()
      .child(div().flex_none().child("Look in:"))
      .children(
        ["Folder", "Project"].map((k) =>
          radio(
            u,
            "mode-" + k,
            k === "Folder" ? "Names" : "File contents",
            k === s.kind,
            (_, c) => {
              pick(k, c);
              c.notify();
            },
            { tooltip: tips[k] },
          ),
        ),
      );
    const find = h_flex()
      .gap(u(3))
      .items_center()
      .child(
        field(u, Input.new(s.input).w_full().h(u(17)).px(u(2)).bg(C.white).text_color(C.text), { pad: [1, 1] })
          .flex_1()
          .min_w(0)
          .h(u(23)),
      )
      .child(btn("find", "Find Now", (c) => this.search(s, c), { w: 60 }).flex_none())
      .child(
        btn(
          "clear",
          "Clear",
          (c) => {
            this.input(s, "");
            this.search(s, c);
          },
          { w: 46, disabled: !s.query && !s.input.value() },
        ).flex_none(),
      );
    // Classic list: a click selects a row (navy), a double-click on the selected row opens it, a right-click
    // copies its full path (the status bar says so for 1.8 s). Selection is by row number, not path: search
    // results can list one path twice. Loading the list again clears it.
    const fileIcon = (n) =>
      /[.](sh|zsh|bash|bat|cmd|command|exe|py|js|ts|go|rb|pl)$/i.test(n)
        ? "dos"
        : /[.](json|ya?ml|toml|ini|conf|cfg|plist|env)$/i.test(n)
          ? "settings"
          : /[.](png|jpe?g|gif|bmp|svg|ico|webp)$/i.test(n)
            ? "display"
            : "documents";
    let list = v_flex()
      .id("explorer-" + s.seq)
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar();
    if (s.missing) list = list.child(missing(u, pythonMissing(s.on)));
    else if (!s.rows.length) list = list.child(div().p(u(4)).child(s.note));
    let dirs = 0,
      files = 0;
    s.rows.forEach(([label, path, k], i) => {
      const dir = String(label).startsWith("▸"),
        up = String(label).startsWith(".."),
        name = String(label || " ").replace(/^▸\s+/, "");
      if (k === "dir" && !up) dirs++;
      else if (k === "file") files++;
      let r;
      // A file's text: the DOS font, so columns and indents line up.
      if (!k && s.file) {
        const [mf, ms, ml] = mono();
        r = div()
          .id("e" + i)
          .flex_none()
          .h(u(ml))
          .px(u(3))
          .font_family(mf)
          .text_size(u(ms))
          .line_height(`${u(ml)}px`)
          .whitespace_nowrap()
          .child(name);
      } else {
        r = h_flex()
          .id("e" + i)
          .flex_none()
          .h(u(18))
          .px(u(3))
          .gap(u(4))
          .items_center()
          .child(k ? win98Icon(u, dir || up ? "folder" : fileIcon(name), 16) : div().w(u(16)).flex_none())
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .child(up && name === ".." ? "(up one level)" : name),
          );
        if (k)
          r = r
            .cursor_pointer()
            .tooltip(path + "\nDouble-click to open · Right-click to copy path")
            .on_mouse_down("right", (_, c) => {
              c.stop_propagation();
              c.write_to_clipboard(path);
              const notice = (s.copyNotice = {});
              c.notify();
              c.timer.after(1800, (cx) => {
                if (s.copyNotice === notice) {
                  s.copyNotice = null;
                  cx.notify();
                }
              });
            })
            .when(s.selectedRow === i, (x) => x.bg(C.navy).text_color(C.white))
            .on_click((e, c) => {
              const open = e.click_count === 2 && s.selectedRow === i;
              s.selectedRow = i;
              c.notify();
              if (open) this.open(s, c, path, k === "file");
            });
      }
      list = list.child(r);
    });
    const searching = s.query && !s.file;
    const count = s.file ? `${s.rows.length - 1} line(s)` : searching ? `${dirs + files} found` : `${dirs + files} object(s)`;
    const where =
      s.note === "Loading..." && !s.rows.length
        ? "Working..."
        : s.file
          ? "Preview"
          : searching
            ? (s.kind === "Folder" ? "Names" : "File contents") + ` matching "${s.query}"`
            : s.on
              ? `On ${s.on}`
              : "My Computer";
    const body = v_flex()
      .relative()
      .size_full()
      .min_h(0)
      .p(u(6))
      .gap(u(5))
      .child(
        h_flex()
          .gap(u(4))
          .items_center()
          .child(div().flex_none().child("Address"))
          .child(
            field(
              u,
              h_flex()
                .gap(u(3))
                .items_center()
                .child(win98Icon(u, s.file ? fileIcon(s.file) : "folder-open", 16))
                .child(Input.new(s.addr).flex_1().min_w(0).h(u(17)).bg(C.white).text_color(C.text)),
              { pad: [1, 2] },
            )
              .flex_1()
              .min_w(0)
              .h(u(23)),
          )
          .child(
            btn(
              "drop",
              "▾",
              (c) => {
                if (s.drop?.mode === "browse" || Date.now() - (s.dropClosed ?? 0) < 250) {
                  s.drop = null;
                  s.dropSeq++;
                  return;
                }
                this.folders(s, c, "browse");
              },
              { w: 22, pad: [0, 0] },
            ).flex_none(),
          )
          .child(
            btn(
              "go",
              "Go",
              (c) => {
                s.drop = null;
                this.go(s, c);
              },
              { w: 34 },
            ).flex_none(),
          ),
      )
      .when(Boolean(s.addrNote), (el) => el.child(div().text_color(C.warnText).truncate().child(s.addrNote)))
      .child(nav)
      .child(group(u, v_flex().gap(u(5)).child(find).child(modes), { pad: [6, 6] }))
      .child(
        field(u, list, { pad: [1, 1] })
          .flex_1()
          .min_h(0),
      )
      .child(statusBar(u, [s.copyNotice ? "Path copied" : count, [where, 150]]));
    if (s.drop) {
      const rows = s.drop.items.map((it, i) =>
        h_flex()
          .id("dd" + i)
          .flex_none()
          .h(u(18))
          .pl(u(4 + it.indent * 10))
          .pr(u(6))
          .gap(u(4))
          .items_center()
          .cursor_pointer()
          .when(Boolean(it.here), (x) => x.font_weight(700))
          .hover((x) => x.bg(C.navy).text_color(C.white))
          .on_mouse_down("left", (_e, c) => c.stop_propagation())
          .on_click((_, c) => {
            s.drop = null;
            if (it.path !== s.dir) this.open(s, c, it.path);
            else c.notify();
          })
          .child(win98Icon(u, it.icon, 16))
          .child(div().flex_1().min_w(0).truncate().child(it.label)),
      );
      const list = v_flex()
        .id("addr-drop")
        .max_h(u(280))
        .overflow_y_scroll()
        .py(u(1))
        .children(rows.length ? rows : [div().px(u(6)).h(u(18)).text_color(C.dim).child("No folders")]);
      body.child(
        div()
          .absolute()
          .top(u(6 + 23 + 1))
          .left(u(52))
          .right(u(6))
          .child(
            div()
              .flex()
              .flex_col()
              .bg(C.white)
              .border(u(1))
              .border_color(C.dark)
              .shadow_md()
              .on_mouse_down_out((_e, c) => {
                s.drop = null;
                s.dropClosed = Date.now();
                s.dropSeq++;
                c.notify();
              })
              .on_key_down((e, c) => {
                if (e.key === "escape") {
                  s.drop = null;
                  s.dropSeq++;
                  c.stop_propagation();
                  c.notify();
                }
              })
              .child(list),
          ),
      );
    }
    return page(u, body);
  }
}
