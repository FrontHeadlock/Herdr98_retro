// tools/build-fonts.py, when original fonts are missing: it names every missing file, writes nothing and exits 1.
// Runs a copy of the script in an empty tree, so the result does not depend on which originals this checkout has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "build-fonts.py");
const python = ["python3", "python"].find((p) => spawnSync(p, ["--version"]).status === 0);
const ORIGINALS = [
  "mods/herdr-desk/fonts/PixelatedMSSansSerif-Regular.ttf", "mods/herdr-desk/fonts/PixelatedMSSansSerif-Bold.ttf",
  "mods/herdr-desk/fonts/PxPlus_IBM_VGA_8x16.ttf", "fonts-src/Galmuri11.ttf", "fonts-src/Galmuri11-Bold.ttf", "fonts-src/neodgm.ttf",
];

function tree(present) {
  const root = mkdtempSync(join(tmpdir(), "herdr98-fonts-"));
  mkdirSync(join(root, "tools"));
  cpSync(script, join(root, "tools", "build-fonts.py"));
  for (const file of present) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), "");
  }
  return root;
}
// With a Herdr home of its own, so that this machine's Herdr is not looked in.
const build = (root) => spawnSync(python, [join(root, "tools", "build-fonts.py"), "--out", join(root, "out")], { encoding: "utf8", env: { ...process.env, HERDR_APP_HOME: join(root, "herdr") } });

test("with no originals it lists all six, builds nothing and exits 1", { skip: !python && "no python" }, () => {
  const root = tree([]);
  try {
    const r = build(root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /6 original fonts missing, nothing was built/);
    for (const file of ORIGINALS) assert.ok(r.stderr.includes(`  ${file}\n`), `${file} is not named in:\n${r.stderr}`);
    assert.ok(!r.stderr.includes("Traceback"), r.stderr);
    assert.ok(!existsSync(join(root, "out")), "the output folder was made");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("it names only the files that are missing", { skip: !python && "no python" }, () => {
  const root = tree(ORIGINALS.filter((f) => f.startsWith("fonts-src/")));
  try {
    const r = build(root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /3 original fonts missing/);
    assert.ok(!r.stderr.includes("fonts-src/Galmuri11.ttf"), r.stderr);
    assert.ok(r.stderr.includes("  mods/herdr-desk/fonts/PxPlus_IBM_VGA_8x16.ttf\n"), r.stderr);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the Latin originals Herdr's own win98 mod brings are found in the person's Herdr home", { skip: !python && "no python" }, () => {
  const latin = ORIGINALS.filter((f) => f.startsWith("mods/")).map((f) => f.split("/").pop());
  const root = tree([...ORIGINALS.filter((f) => f.startsWith("fonts-src/")), ...latin.map((f) => `herdr/mods/win98/fonts/${f}`)]);
  try {
    const r = build(root);
    assert.ok(!/original fonts? missing/.test(r.stderr), r.stderr);
    // The files here are empty, so it stops at fontTools: missing, or refusing the first one. Not at the search.
    assert.notEqual(r.status, 0);
    // One of the three gone: it is the only one named, by the repository's path.
    rmSync(join(root, "herdr/mods/win98/fonts/PxPlus_IBM_VGA_8x16.ttf"));
    const again = build(root);
    assert.equal(again.status, 1);
    assert.match(again.stderr, /1 original font missing[\s\S]*  mods\/herdr-desk\/fonts\/PxPlus_IBM_VGA_8x16\.ttf\n/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
