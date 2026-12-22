// Text must be readable on the Win98 gray face and on white: 4.5:1 or better (WCAG 2.1, 1.4.3).
//
// w98.js keeps two kinds of color. gray, warn and mid are for fills, borders and strokes; as text on the face they
// are 2.2:1, 3.6:1 and 2.3:1. dim, warnText and midText are the same meanings as text. This file checks the
// numbers and that no panel uses a fill color as a text color. The Skillshare panel (mods/herdr-tools/skills) is
// kept as its original and is not checked.
//
//   node --test tools/contrast.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(join(ROOT, file), "utf8");

const linear = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// The palettes, read from the source: the kits import the host's modules and cannot be loaded here.
const colors = (file, opening) => Object.fromEntries([...read(file).match(new RegExp(`${opening} = \\{([\\s\\S]*?)\\};`))[1].matchAll(/(\w+): "(#[0-9a-fA-F]{6})"/g)].map((m) => [m[1], m[2]]));
const palette = colors("mods/herdr-desk/w98.js", "const W");
// The desktop's two kits (herdr-app's win98 kit, and the copy the desktop of this layout draws with).
const KITS = { "mods/herdr-desk/base": colors("mods/herdr-desk/base/kit.js", "export const C"), "mods/herdr-desk/desk98": colors("mods/herdr-desk/desk98/kit.js", "export const C") };

function sources(dir, out = []) {
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const file = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "skills") sources(file, out); }
    else if (/\.js$/.test(e.name) && !/\.test\.js$/.test(e.name) && e.name !== "w98.js") out.push(file);
  }
  return out;
}

test("the contrast arithmetic is WCAG's", () => {
  assert.equal(contrast("#000000", "#ffffff").toFixed(1), "21.0");
  assert.equal(contrast("#808080", "#c0c0c0").toFixed(2), "2.17");
});

test("the text colors read on the face and on white", () => {
  for (const name of ["text", "dim", "warnText", "midText", "navy"]) {
    assert.ok(palette[name], `w98.js has no ${name}`);
    for (const ground of ["face", "white"]) {
      const ratio = contrast(palette[name], palette[ground]);
      assert.ok(ratio >= 4.5, `${name} ${palette[name]} on ${ground} ${palette[ground]} is ${ratio.toFixed(2)}:1`);
    }
  }
  // Letters on the fills that carry a label: white on red and navy, black on olive (white there is 4.2:1).
  assert.ok(contrast(palette.white, palette.warn) >= 4.5);
  assert.ok(contrast(palette.white, palette.navy) >= 4.5);
  assert.ok(contrast(palette.text, palette.mid) >= 4.5);
  assert.ok(contrast(palette.white, palette.mid) < 4.5);
});

test("no band is olive with white letters", () => {
  const found = [];
  for (const file of [...sources("mods/herdr-desk"), ...sources("mods/herdr-tools")]) {
    read(file).split("\n").forEach((line, n) => {
      if (/C\.mid\b[^;]*\.text_color\(C\.white\)/.test(line)) found.push(`${file}:${n + 1}`);
    });
  }
  assert.deepEqual(found, []);
});

test("the fill colors are not text colors: that is why the text colors exist", () => {
  for (const name of ["gray", "warn", "mid"]) assert.ok(contrast(palette[name], palette.face) < 4.5, `${name} would do as text`);
});

// Calls whose color argument ends up as a text color. The last five are small helpers in the Git tab.
const TEXT_CALLS = new Set(["text_color", "ink", "empty", "message", "fact", "rows", "caption"]);
// Names a color is kept under before it is used as text.
const TEXT_MAPS = /\b(letter|LETTER|tone|review)\b[^=]*=[^=]/;

/** The calls that are still open at `at` in `line`, innermost first: "a.b(c(x" at x gives ["c", "b"]. */
function enclosing(line, at) {
  const open = [];
  for (let i = 0; i < at; i++) {
    if (line[i] === "(") open.push((line.slice(0, i).match(/([A-Za-z_$][\w$]*)$/) ?? [])[1] ?? "");
    else if (line[i] === ")") open.pop();
  }
  return open.reverse();
}

test("no panel draws text in gray, warn, mid or amber", () => {
  const found = [];
  for (const file of [...sources("mods/herdr-desk"), ...sources("mods/herdr-tools")]) {
    read(file).split("\n").forEach((line, n) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
      for (const m of line.matchAll(/\bC\.(gray|warn|mid)\b|\bAMBER\b(?! =)/g)) {
        const asText = enclosing(line, m.index).some((name) => TEXT_CALLS.has(name)) || TEXT_MAPS.test(line.slice(0, m.index));
        if (asText) found.push(`${relative(ROOT, join(ROOT, file))}:${n + 1}  ${m[0]}`);
      }
    });
  }
  assert.deepEqual(found, []);
});

test("the Git tab's green reads on the face", () => {
  const greens = [];
  for (const file of sources("mods/herdr-tools/git")) for (const m of read(file).matchAll(/\bGREEN = "(#[0-9a-fA-F]{6})"/g)) greens.push([file, m[1]]);
  assert.ok(greens.length > 0);
  for (const [file, hex] of greens) assert.ok(contrast(hex, palette.face) >= 4.5, `${file}: GREEN ${hex} on the face is ${contrast(hex, palette.face).toFixed(2)}:1`);
});

test("every color a panel names is one its kit has", () => {
  const missing = [];
  for (const file of [...sources("mods/herdr-desk"), ...sources("mods/herdr-tools")]) {
    const text = read(file), from = (text.match(/import \{[^}]*\bC\b[^}]*\} from "([^"]+)"/) ?? [])[1];
    if (!from) continue;
    const known = /w98\.js$/.test(from) ? palette : KITS[dirname(file)];
    if (!known) continue;
    for (const m of text.matchAll(/\bC\.([a-zA-Z]\w*)\b/g)) if (!(m[1] in known)) missing.push(`${file}: C.${m[1]}`);
  }
  assert.deepEqual([...new Set(missing)], []);
});

test("the desktop's kit has the same secondary text color", () => {
  assert.equal(KITS["mods/herdr-desk/base"].dim, palette.dim);
});
