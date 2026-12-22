// Test-only host for the real herdr-app mods. Product files are not edited.
// From senna-lang/herdr-agent-usage (app/test-support/host-harness.js, MIT: licenses/herdr-agent-usage-MIT.txt),
// fitted to Herdr98_retro: the panel's column is "space-tools" and its local.json is under mods/herdr-tools/usage,
// herdr has writeTextFile (the usage history; it checks `expected` as the app does), gpui-kit has PathBuilder and
// Background (w98.js, the trend graph), shared() has no default value but the shown layout's name, and cx.timer
// has after() beside every() (the System tab). watchFolder's promise has cancel(), which resolves it with [].
// For rendering every part of the two mods (render.test.js): gpui's window (paint_path, viewport_size), the
// input, text and scroll pieces of gpui-base, and herdr's knownAgents, layouts, machines, placement, playSound, updates.
// It lives outside mods/ so that copying mods/ into Herdr's home does not install it.
// Load with vm.SourceTextModule so gpui-kit / gpui-base / herdr resolve to
// stubs. Time advances only through Host.advance; there is no wall clock.
// nextCommand waits until deliverCommand. The host routes a mod command as
// its unprefixed name. layout.select, layout.show, and layout.hide update
// the raw layout tree.
import vm from "node:vm";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
// What Herdr really has, by name (tools/herdr-api.mjs). A stand-in that took any method would hide a misspelled one.
export const API = JSON.parse(readFileSync(new URL("./herdr-api.json", import.meta.url), "utf8"));
const METHODS = new Set(API.methods);
function known(method) {
  if (typeof method === "string" && !METHODS.has(method)) throw new TypeError(`Herdr has no method ${method}(): see tools/herdr-api.mjs`);
}

export const HOME = "/home/user-1";
const APP_HOME = "/herdr-app";
export const VISIBLE_MS = 15000;
export const HIDDEN_MS = 60000;
export const DEBOUNCE_MS = 3000;
export const LOCAL_JSON = `${APP_HOME}/mods/herdr-tools/usage/local.json`;

const ORIGINALS = {
  Date,
  localStorage: Object.prototype.hasOwnProperty.call(globalThis, "localStorage")
    ? globalThis.localStorage
    : undefined,
  hadLocalStorage: Object.prototype.hasOwnProperty.call(globalThis, "localStorage"),
};

export function layoutWith({ panelHidden = false, active = "files" } = {}) {
  return {
    id: "root",
    type: "row",
    children: [{
      id: "space-tools",
      type: "column",
      ...(panelHidden && { hidden: true }),
      children: [{
        id: "panel-body",
        type: "stack",
        active,
        children: [
          { id: "files", type: "block", content: { mod: "files" } },
          { id: "changes", type: "block", content: { mod: "changes" } },
          { id: "usage", type: "block", content: { mod: "agent-usage" } },
        ],
      }],
    }],
  };
}

export function jsonResult(value, code = 0, stderr = "") {
  return { code, stdout: JSON.stringify(value), stderr };
}

export function parentDir(file) {
  const i = String(file).lastIndexOf("/");
  return i <= 0 ? String(file) : String(file).slice(0, i);
}

function norm(p) {
  const s = String(p);
  return s.length > 1 ? s.replace(/\/+$/, "") : s;
}

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function chain() {
  const node = { attrs: {}, elements: [] };
  const proxy = new Proxy(node, {
    get(target, prop) {
      if (prop === "then") return undefined;
      if (Object.hasOwn(target, prop)) return target[prop];
      known(prop);
      return (value, action) => {
        if (prop === "map") return value(proxy);
        if (prop === "when") {
          if (value) action(proxy);
        } else if (prop === "child") {
          node.elements.push(value);
        } else if (prop === "children") {
          node.elements.push(...value);
        } else if (typeof action === "function") {
          node.attrs[`${prop}:${value}`] = action; // .on_mouse_down("left", fn)
        } else {
          node.attrs[prop] = value;
        }
        return proxy;
      };
    },
  });
  return proxy;
}

// v_virtual_list(id, count, sizes, key, render): Herdr asks only for the rows in view. Here those are the first
// IN_VIEW, so a test reads what a list shows when it opens.
const IN_VIEW = 60;
function virtualList(id, count, _sizes, _key, render) {
  const list = chain();
  list.attrs.id = id;
  list.elements.push(...render({ start: 0, end: Math.min(count, IN_VIEW) }));
  return list;
}

// image(path) and svg(path): Herdr draws nothing for a file that is not there. Here it is an error.
function picture(path) {
  if (String(path).startsWith("mods/") && !existsSync(join(REPO, path))) throw new Error(`there is no picture ${path}`);
  return chain();
}

// Herdr's JavaScript is QuickJS, which has no Intl: a date's own formats take no options there.
const two = (n) => String(n).padStart(2, "0");
function quickjsDate() { return `${two(this.getMonth() + 1)}/${two(this.getDate())}/${this.getFullYear()}`; }
function quickjsTime() { return `${two(this.getHours() % 12 || 12)}:${two(this.getMinutes())}:${two(this.getSeconds())} ${this.getHours() < 12 ? "AM" : "PM"}`; }

// A class used only through its static builders (PathBuilder.stroke(), Input.new(), TextView.markdown()): each
// gives an element. Strings passed in (a markdown text) become its text, so a test can read them; attrs.builder
// and attrs.args say which builder made it (Background.pattern_slash("#000080", 1, 4)).
const builders = () => new Proxy(function () {}, {
  get: (_t, prop) => (prop === "then" ? undefined : (...args) => {
    known(prop);
    const el = args.filter((a) => typeof a === "string").reduce((e, a) => e.child(a), chain());
    el.attrs.builder = prop;
    el.attrs.args = args;
    return el;
  }),
  apply: () => chain(),
});

// window.paint_path(path, color): an element whose attrs.paint says what was painted: the color (a string, or a
// Background's element) and the path's dash pattern (null for a solid stroke or a fill).
function painted(path, color) {
  const el = chain();
  el.attrs.paint = { color, dash: path?.attrs?.dash_array ?? null };
  return el;
}

// InputState / TextareaState / ScrollHandle: new() gives a state that keeps its value and its listeners (a test
// fires one with state.emit("change")); every other method does nothing.
function stateClass() {
  return {
    new(options = {}) {
      let value = options.value ?? "", range = { start: 0, end: 0 };
      const listeners = new Map();
      const state = {
        value: () => value,
        set_value: (v) => { value = String(v ?? ""); },
        replace: (v) => { value += String(v ?? ""); },
        selected_range: () => range,
        set_selected_range: (next) => { range = next; },
        on: (name, fn) => { listeners.set(name, fn); },
        emit: (name, cx) => listeners.get(name)?.(value, cx),
      };
      return new Proxy(state, {
        get: (t, prop) => {
          if (prop in t || prop === "then") return t[prop];
          known(prop);
          return () => undefined;
        },
      });
    },
  };
}

// exec("/usr/bin/env", ["HERDR_PLUGIN_CONFIG_DIR=...", binary, "collect", ...]) as { binary, args, env, sub }.
function parseExec(command, args, options = {}) {
  const env = { ...options.env }, words = [];
  for (const part of [command, ...(args ?? [])]) {
    if (typeof part !== "string" || part === "/usr/bin/env") continue;
    const setting = words.length ? null : /^([A-Z_][A-Z0-9_]*)=(.*)$/s.exec(part);
    if (setting) env[setting[1]] = setting[2]; else words.push(part);
  }
  const [binary = "", ...rest] = words;
  return { binary, args: rest, env, sub: rest[0] ?? "", raw: { command, args, options } };
}

export class Host {
  constructor() {
    this.storage = {
      _m: new Map(),
      getItem: (k) => (this.storage._m.has(k) ? this.storage._m.get(k) : null),
      setItem: (k, v) => this.storage._m.set(k, String(v)),
      removeItem: (k) => this.storage._m.delete(k),
      clear: () => this.storage._m.clear(),
    };
    this.cx = {
      spawn: (fn) => {
        const p = Promise.resolve().then(() => fn(this.cx));
        this.spawns.push(p);
        p.catch((err) => { this.spawnErrors.push(err); });
        return p;
      },
      timer: {
        every: (ms, cb) => {
          const timer = { ms, elapsed: 0, cb };
          this.intervals.push(timer);
          return { cancel: () => { this.intervals = this.intervals.filter((t) => t !== timer); }, is_done: () => !this.intervals.includes(timer) };
        },
        after: (ms, cb) => {
          const id = ++this.seq;
          this.timeouts.set(id, { id, ms, elapsed: 0, fn: cb });
          return { cancel: () => { this.timeouts.delete(id); }, is_done: () => !this.timeouts.has(id) };
        },
      },
      sleep: (ms) => new Promise((resolve) => { const id = ++this.seq; this.timeouts.set(id, { id, ms, elapsed: 0, fn: resolve }); }),
      notify: () => { this.uiNotifies += 1; },
      focus_handle: () => ({ focus() {} }),
      stop_propagation: () => {},
      write_to_clipboard: (text) => { this.clipboard = text; },
      read_from_clipboard: () => this.clipboard ?? "",
      bind_keys: () => {},
    };
    this.reset();
  }

  reset() {
    this.now = 1_700_000_000_000;
    this.files = new Map();
    this.calls = [];
    this.waiters = [];
    this.pendingEvents = new Map();
    this.watched = new Set();
    this.watchLog = [];
    this.cancelled = [];
    this.reads = [];
    this.writes = [];
    this.intervals = [];
    this.timeouts = new Map();
    this.seq = 0;
    this.uiNotifies = 0;
    this.nativeNotifies = [];
    this.spawns = [];
    this.spawnErrors = [];
    this.commandWaiters = [];
    this.runs = [];
    this.layout = layoutWith();
    this.autoResolve = false;
    this.onRead = null;
    this.storage.clear();
    this.agents = () => [];
    this.panes = () => [];
    this.terminals = () => [];
    this.hc = () => jsonResult(null, 1);
    this.checking = false;
    this.windowVisible = true;
    this.props = {};
    this.overlays = [];
    this.closedOverlays = [];
    this.sounds = [];
    this.knownAgents = [];
    this.layoutNames = ["Herdr98_retro", "main"];
    this.machines = [];
    this.spaces = [{ id: "s1", active: true, tabs: [] }];
    this.focused = null;
    this.shared = new Map();
  }

  installGlobals() {
    // The host's clock, for `new Date()` as for Date.now(): a test must not depend on the day it runs.
    const host = this;
    globalThis.Date = class extends ORIGINALS.Date {
      constructor(...args) { super(...(args.length ? args : [host.now])); }
      static now() { return host.now; }
    };
    Date.prototype.toLocaleDateString = quickjsDate;
    Date.prototype.toLocaleTimeString = quickjsTime;
    globalThis.localStorage = this.storage;
    // gpui's window: what the mods paint paths on and ask the size of.
    globalThis.window = { paint_path: painted, viewport_size: () => ({ width: 1440, height: 900 }) };
  }

  restoreGlobals() {
    globalThis.Date = ORIGINALS.Date;
    if (ORIGINALS.hadLocalStorage) globalThis.localStorage = ORIGINALS.localStorage;
    else delete globalThis.localStorage;
    delete globalThis.window;
  }

  count(sub) {
    return this.calls.filter((c) => c.sub === sub).length;
  }
  pending(sub) {
    return this.calls.filter((c) => c.sub === sub && !c.settled);
  }
  debug() {
    return JSON.stringify({
      collects: this.count("collect"),
      notifies: this.count("notify"),
      pending: this.calls.filter((c) => !c.settled).map((c) => c.sub),
      watched: [...this.watched],
      errors: this.spawnErrors.map((e) => String(e?.message ?? e)),
    });
  }

  noteExec(command, args, options) {
    const parsed = parseExec(command, args, options);
    let resolve;
    const promise = new Promise((res) => { resolve = res; });
    const call = { ...parsed, settled: false, promise, resolve };
    call.settle = (result) => {
      if (call.settled) throw new Error(`exec already settled: ${call.sub}`);
      call.settled = true;
      call.resolve(result);
    };
    this.calls.push(call);
    if (this.autoResolve && (call.sub === "collect" || call.sub === "notify")) {
      const result = call.sub === "notify"
        ? jsonResult({ version: 1, toasts: [] })
        : this.autoResolve;
      queueMicrotask(() => { if (!call.settled) call.settle(result); });
    }
    return promise;
  }

  watchFolder(dir) {
    const key = norm(dir);
    this.watched.add(key);
    this.watchLog.push(key);
    const queued = this.pendingEvents.get(key);
    // As the app's: the promise has cancel(), which resolves this call with [] and frees it.
    if (queued?.length) return Object.assign(Promise.resolve(queued.shift()), { cancel() {} });
    let waiter;
    const pending = new Promise((resolve, reject) => {
      waiter = { dir: key, resolve, reject };
      this.waiters.push(waiter);
    });
    pending.cancel = () => {
      const i = this.waiters.indexOf(waiter);
      if (i < 0) return;
      this.waiters.splice(i, 1);
      this.cancelled.push(key);
      waiter.resolve([]);
    };
    return pending;
  }

  // Folder watches resolve an unknown payload unless a test passes one.
  // Tests must not treat a filename field as something the host can filter on.
  emitWatch(dir, payload = undefined) {
    const key = norm(dir);
    const idx = this.waiters.findIndex((w) => w.dir === key);
    if (idx >= 0) {
      const [waiter] = this.waiters.splice(idx, 1);
      waiter.resolve(payload);
      return;
    }
    const queued = this.pendingEvents.get(key) ?? [];
    queued.push(payload);
    this.pendingEvents.set(key, queued);
  }

  async readTextFile(p) {
    const value = this.files.has(p) ? this.files.get(p) : null;
    this.reads.push({ path: p, value });
    this.onRead?.(p, value);
    return value;
  }

  // As the app: only when the file still holds `expected` (null: there is no file yet), else it rejects.
  async writeTextFile(p, text, expected) {
    const current = this.files.has(p) ? this.files.get(p) : null;
    if (current !== expected) throw new Error(`stale snapshot of ${p}`);
    this.files.set(p, text);
    this.writes.push({ path: p, text });
    return null;
  }

  notify(n) { this.nativeNotifies.push(n); }

  // The mod compares nextCommand() to the unprefixed name ("open-usage").
  deliverCommand(name) {
    const resolve = this.commandWaiters.shift();
    if (!resolve) throw new Error(`nextCommand has no waiter for ${name}`);
    resolve(name);
  }

  // Mirror the layout commands the tabs mod issues. Other commands are recorded
  // and leave the tree unchanged.
  run(name, args) {
    this.runs.push({ name, args: args ?? null });
    if (!this.layout) return;
    if (name === "layout.select") {
      const node = findNode(this.layout, args?.stack);
      if (node) node.active = args?.child;
      return;
    }
    if (name === "layout.show" || name === "layout.hide") {
      const node = findNode(this.layout, args?.id);
      if (node) node.hidden = name === "layout.hide";
    }
  }

  async advance(ms) {
    this.now += ms;
    const jobs = [];
    for (const t of this.intervals.slice()) {
      if (!(t.ms > 0)) continue;
      t.elapsed += ms;
      while (t.elapsed >= t.ms) {
        t.elapsed -= t.ms;
        jobs.push(t.cb);
      }
    }
    for (const t of [...this.timeouts.values()]) {
      t.elapsed += ms;
      if (t.elapsed >= t.ms) {
        this.timeouts.delete(t.id);
        jobs.push(t.fn);
      }
    }
    for (const fn of jobs) fn(this.cx);
    await flush();
  }
}

/** Every string an element tree shows, in order. */
export function texts(tree) {
  if (typeof tree === "string") return [tree];
  return tree?.elements?.flatMap(texts) ?? [];
}

/** The element with this id in a tree, or null: its handlers are in attrs (attrs.on_click(event, cx)). */
export function node(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.attrs?.id === id) return tree;
  for (const el of tree.elements ?? []) { const found = node(el, id); if (found) return found; }
  return null;
}

export async function flush() {
  for (let i = 0; i < 80; i++) await Promise.resolve();
}

function synthetic(specifier, names, init) {
  return new vm.SyntheticModule(names, init, { identifier: `stub:${specifier}` });
}

function herdrModule(host) {
  return synthetic("herdr", [
    "exec", "home", "appHome", "readTextFile", "writeTextFile", "watchFolder", "notify",
    "agents", "panes", "layout", "theme", "settings",
    "spaces", "run", "openOverlay", "window", "shared", "nextCommand",
    "terminals", "hc", "focused", "props", "setShared", "closeOverlay", "checking",
    "knownAgents", "layouts", "machines", "placement", "playSound", "updates",
  ], function () {
    this.setExport("exec", (command, args, options) => host.noteExec(command, args, options));
    this.setExport("home", () => HOME);
    this.setExport("appHome", () => APP_HOME);
    this.setExport("readTextFile", (p) => host.readTextFile(p));
    this.setExport("writeTextFile", (p, text, expected) => host.writeTextFile(p, text, expected));
    this.setExport("watchFolder", (dir) => host.watchFolder(dir));
    this.setExport("notify", (n) => host.notify(n));
    this.setExport("agents", () => host.agents());
    this.setExport("panes", () => host.panes());
    this.setExport("layout", () => host.layout);
    this.setExport("theme", () => ({ foreground: "#fff", muted: "#888", dim: "#666", border: "#333", background: "#111", chrome: "#222", hover: "#333", raised: "#444", selected: "#555", ansi1: "red", ansi2: "green", ansi3: "yellow", working: "#0ff", done: "#0f0", blocked: "#f80" }));
    this.setExport("settings", () => ({ font_family: "Test Mono", zoom: 1 }));
    this.setExport("spaces", () => host.spaces);
    this.setExport("run", (name, args) => host.run(name, args));
    this.setExport("openOverlay", (overlay) => host.overlays.push(overlay));
    this.setExport("window", () => ({
      platform: "macos", titlebar: "native", fullscreen: false, buttons: false,
      visible: host.windowVisible,
    }));
    this.setExport("shared", (name) => host.shared.get(name) ?? (name === "layout" ? "Herdr98_retro" : undefined));
    this.setExport("nextCommand", () => new Promise((resolve) => { host.commandWaiters.push(resolve); }));
    this.setExport("terminals", () => host.terminals());
    this.setExport("hc", (args) => host.hc(args));
    this.setExport("checking", () => host.checking);
    this.setExport("focused", () => host.focused);
    this.setExport("props", () => host.props);
    this.setExport("setShared", (name, value) => host.shared.set(name, value));
    this.setExport("closeOverlay", (id) => { host.closedOverlays.push(id); });
    this.setExport("knownAgents", async () => host.knownAgents);
    this.setExport("layouts", () => host.layoutNames);
    this.setExport("machines", () => host.machines);
    this.setExport("placement", () => null);
    this.setExport("updates", () => null);
    this.setExport("playSound", (name) => { host.sounds.push(name); });
  });
}

function kitModule(host) {
  return synthetic("gpui-kit", ["View", "div", "svg", "image", "PathBuilder", "Background"], function () {
    // As Herdr's: a view made with props is started there and then, so nobody calls its init() a second time.
    class View {
      constructor(props) { if (props) this.init?.(props, host.cx); }
    }
    this.setExport("View", View);
    this.setExport("div", chain);
    this.setExport("svg", picture);
    this.setExport("image", picture);
    this.setExport("PathBuilder", builders());
    this.setExport("Background", builders());
  });
}

function baseModule() {
  const names = ["Input", "Textarea", "TextView", "Popover", "HoverCard", "Scrollbar"], states = ["InputState", "TextareaState", "ScrollHandle"];
  return synthetic("gpui-base", ["v_flex", "h_flex", "v_virtual_list", ...names, ...states], function () {
    this.setExport("v_flex", chain);
    this.setExport("h_flex", chain);
    this.setExport("v_virtual_list", virtualList);
    for (const name of names) this.setExport(name, builders());
    for (const name of states) this.setExport(name, stateClass());
  });
}

/** The default export of a mod's main.js: its View class. */
export async function loadDefault(file, host) {
  return (await loadModule(file, host)).default;
}

/** Every export of a mod file, loaded against the stub host: for a part that is not a View of its own. */
export async function loadModule(file, host) {
  if (typeof vm.SourceTextModule !== "function") throw new Error("These tests load the real mods as vm modules. Run them with tools/test.sh (node --experimental-vm-modules --test).");
  const cache = new Map();
  const stubs = new Map([
    ["herdr", herdrModule(host)],
    ["gpui-kit", kitModule(host)],
    ["gpui-base", baseModule()],
  ]);
  async function linker(specifier, referencingModule) {
    if (stubs.has(specifier)) return stubs.get(specifier);
    const href = new URL(specifier, referencingModule.identifier).href;
    if (cache.has(href)) return cache.get(href);
    const source = await readFile(new URL(href), "utf8");
    const mod = new vm.SourceTextModule(source, { identifier: href });
    cache.set(href, mod);
    // Not linked here: the entry module's link() goes through the whole graph, and that also copes with
    // modules that import each other (the desk's kit.js and its parts).
    return mod;
  }
  const identifier = pathToFileURL(file).href;
  const source = await readFile(file, "utf8");
  const mod = new vm.SourceTextModule(source, { identifier });
  cache.set(identifier, mod);
  await mod.link(linker);
  await mod.evaluate();
  return mod.namespace;
}
