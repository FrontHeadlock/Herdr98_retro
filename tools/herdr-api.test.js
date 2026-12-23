// The mods against what Herdr really offers and what others around them already use (herdr-api.json, from Herdr's
// own API files by tools/herdr-api.mjs). The stand-in has only these methods too. tools/test.sh tools/herdr-api.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { API } from "./test-support/host-harness.js";
import { modFiles, sharedNames } from "./test-support/sources.mjs";

const read = (file) => readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), "utf8");
const sources = modFiles().map((file) => [file, read(file)]);
const extra = (names, known) => [...new Set(names)].filter((n) => !known.includes(n));

test("the modules have every name the mods import", () => {
  for (const [file, text] of sources) {
    for (const [, list, module] of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(herdr|gpui-kit|gpui-base)"/g)) {
      const names = list.split(",").map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      assert.deepEqual(extra(names, API.modules[module]), [], `${file}, from ${module}`);
    }
  }
});

test("every method that is called is Herdr's, the mods' own or JavaScript's", () => {
  // In every line, drawn by a test or not. The Python programs are not JavaScript.
  const code = sources.map(([file, text]) => [file, text.replace(/String\.raw`[^`]*`/g, "")]);
  const builtIn = [Array, Date, Error, Function, Map, Number, Object, Promise, RegExp, Set, String].flatMap((c) => [c, c.prototype]);
  const known = new Set([...API.methods, ...API.modules.herdr, ...[...builtIn, Math, JSON].flatMap(Object.getOwnPropertyNames), "getItem", "setItem", "removeItem"]);
  // name(…) {, name: …, names listed in { }, name = … and this.name = ….
  for (const [, text] of code) for (const [, name, set] of text.matchAll(/(?<![.\w])(\w+)\s*(?=\(|:|,|\})|(\w+)\s*=(?!=)/g)) known.add(name ?? set);
  for (const [file, text] of code) assert.deepEqual([...text.matchAll(/\.(\w+)\(/g)].map((m) => m[1]).filter((name) => !known.has(name)), [], file);
});

test("the commands of Herdr that the mods run are there", () => {
  // run("tab.new", …), { run: ["tab.new", …] }, command: { name: "tab.new" }.
  const shapes = [/\brun\("(\w+\.[\w.]+)"/g, /\brun: \["(\w+\.[\w.]+)"/g, /\bname: "([a-z]+\.[a-z_]+)"/g];
  for (const [file, text] of sources) {
    const commands = shapes.flatMap((shape) => [...text.matchAll(shape)].map((m) => m[1]));
    assert.deepEqual(extra(commands, API.commands), [], file);
  }
});

test("only these keys take the place of one of Herdr's own", () => {
  const ours = Object.keys(JSON.parse(read("keys.json"))["layout:Herdr98_retro"]);
  assert.deepEqual(ours.filter((key) => key in API.keys).sort(), ["cmd-b", "cmd-shift-l"]);
});

test("shared() names that other mods use too: those of the mods ours come from, and no others", () => {
  const ours = sharedNames(sources.map(([, text]) => text)), meant = /^(layout|win98\..+|skillshare\..+)$/;
  const taken = Object.values(API.shared).flat();
  assert.deepEqual(ours.filter((name) => taken.includes(name) && !meant.test(name)), []);
});

test("nothing that Herdr's JavaScript lacks: no Intl, no browser timers", () => {
  // toLocaleDateString and its like exist there but take no options (base/kit.js, MONTHS).
  const lacks = /\bIntl\.|\.toLocale(?:Date|Time)?String\([^)]*\{|\b(?:setTimeout|setInterval|structuredClone|requestAnimationFrame)\(/;
  for (const [file, text] of sources) assert.doesNotMatch(text, lacks, file);
});
