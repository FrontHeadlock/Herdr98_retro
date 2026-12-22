// What is installed beside the mods' code: the layout, the theme, the manifests and the keys. Herdr reads them when
// it starts, and a slip in one leaves a panel empty or a key dead without a word.
// tools/test.sh tools/shipped.test.js
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { API, Host, texts } from "./test-support/host-harness.js";
import { layoutBlocks, loadMods, newSession, openPanel, panelName } from "./test-support/panels.js";
import { MODS, modFiles } from "./test-support/sources.mjs";
import { FOLDERS, LIST } from "../mods/herdr-desk/explorer/scripts.js";
import { SCRIPT } from "../mods/herdr-desk/system/measure.js";

const read = (file) => readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), "utf8");
const json = (file) => JSON.parse(read(file));
const KEYS = json("keys.json")["layout:Herdr98_retro"];
const host = new Host();
let mods;
before(async () => { mods = await loadMods(host); });
after(() => host.restoreGlobals());

test("the theme and the mods' manifests are JSON", () => {
  assert.match(json("themes/Herdr98_retro.json").background, /^#/);
  for (const mod of MODS) assert.equal(json(`mods/${mod}/mod.json`).place, "none");
});

test("every block of the layout is a part one of the mods has", async () => {
  const blocks = layoutBlocks();
  assert.ok(blocks.length >= 14, `${blocks.length} blocks`);
  for (const block of blocks) {
    assert.ok(MODS.includes(block.mod), `there is no mod ${block.mod}`);
    newSession(host, { tab: block.id });
    const view = await openPanel(host, mods, block);
    assert.doesNotMatch(texts(view.render(host.cx)).join(" "), /no (part|role) "/, panelName(block));
    await view.close?.(host.cx);
  }
});

test("every key does something: a command of the mods or of Herdr", () => {
  const sources = Object.fromEntries(MODS.map((mod) => [mod, modFiles().filter((f) => f.startsWith(`mods/${mod}/`)).map(read)]));
  for (const [key, command] of Object.entries(KEYS)) {
    const [, mod, name] = /^(herdr-desk|herdr-tools)\.(.+)$/.exec(command) ?? [];
    const there = mod ? sources[mod].some((s) => s.includes(`case "${name}"`)) : API.commands.includes(command.split(":")[0]);
    assert.ok(there, `${key} runs ${command}, which is not there`);
  }
});

test("a key a screen names is one that works", () => {
  const files = modFiles(), sources = files.map(read);
  // The layout's keys, Herdr's own on macOS, and those a panel answers itself: its code writes them as keys.json does.
  const own = sources.flatMap((s) => [...s.matchAll(/"((?:cmd|ctrl|alt|shift)(?:-[a-z0-9]+)+)"/g)].map((m) => m[1]));
  const works = new Set([...Object.keys(KEYS), ...Object.keys(API.keys), ...own]);
  // Not the layout's to give: a text box's own keys, and Alt+F4, which the menus show as Windows 98's did.
  const left = ["cmd-a", "cmd-c", "cmd-v", "alt-f4"];
  // "Ctrl+Shift+Esc" as keys.json writes it: ctrl-shift-escape.
  const asKey = (shown) => shown.toLowerCase().replaceAll("+", "-").replace(/-esc$/, "-escape");
  // A "\n" in a text is two letters in the source: without it a key at a line's start reads as part of a word.
  const dead = sources.flatMap((s, i) => [...s.replaceAll("\\n", " ").matchAll(/\b(?:Ctrl|Cmd|Alt|Shift)(?:\+(?:Ctrl|Cmd|Alt|Shift|Esc|F\d+|[A-Z0-9]))+\b/g)]
    .filter(([shown]) => !works.has(asKey(shown)) && !left.includes(asKey(shown))).map(([shown]) => `${files[i]}: ${shown}`));
  assert.deepEqual(dead, []);
});

test("the README tells of every key, and the files it names are there", () => {
  const readme = read("README.md").toLowerCase();
  // cmd-alt-1 stands for the four of them.
  for (const key of Object.keys(KEYS)) assert.ok(readme.includes(key.replace(/^cmd-alt-[2-4]$/, "cmd-alt-1")), `README.md does not name ${key}`);
  for (const doc of ["README.md", "RECIPE.md"]) {
    for (const [, path] of read(doc).matchAll(/`((?:docs|layouts|licenses|mods\/herdr-(?:desk|tools)|themes|tools)\/[\w./-]*\w)`/g)) {
      const written = path.endsWith("/local.json") || path.endsWith("/fonts"); // made on each Mac
      assert.ok(written || existsSync(fileURLToPath(new URL(`../${path}`, import.meta.url))), `${doc} names ${path}, which is not there`);
    }
  }
});

test("the Python programs are ones macOS's own python3, 3.9, can read", () => {
  const parse = "import ast, sys; ast.parse(sys.stdin.read(), feature_version=(3, 9))";
  const programs = { LIST, FOLDERS, SCRIPT, "tools/keys.py": read("tools/keys.py"), "tools/build-fonts.py": read("tools/build-fonts.py") };
  for (const [name, input] of Object.entries(programs)) {
    const r = spawnSync("python3", ["-I", "-c", parse], { input, encoding: "utf8" });
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
  }
});
