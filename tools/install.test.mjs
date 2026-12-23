// tools/install.sh and tools/uninstall.sh on a made-up Herdr home in a temporary folder, with a small stand-in for
// this repository and for herdr-app, uv and uname. Nothing outside the temporary folder is read or written.
//   node --test tools/install.test.mjs                  HERDR98_SH=bash: with another shell than sh
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REAL = join(dirname(fileURLToPath(import.meta.url)), "..");
const SECTION = "layout:Herdr98_retro";
const OURS = { [SECTION]: { "cmd-alt-b": "layout.toggle:space-tools", "cmd-b": "herdr-desk.prefix" } };
// The person's keys.json as someone might type it: its own spacing, which must survive.
const KEYS = `{\n  "global":   { "cmd-t": "tab.new", "cmd-w": "tab.close" },\n  "terminal": { "cmd-c": "terminal.copy" }\n}\n`;
let dir, repo, app, bin;

const put = (root, file, text = file) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
const get = (root, file) => readFileSync(join(root, file), "utf8");
const has = (root, file) => existsSync(join(root, file));
function files(root, at = "") {
  return readdirSync(join(root, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(root, join(at, e.name)) : [join(at, e.name)])).sort();
}
const everything = (root) => Object.fromEntries(files(root).map((f) => [f, get(root, f)]));
function program(name, body) { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); }

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "herdr98-install-")));
  repo = join(dir, "repo"); app = join(dir, "home app"); bin = join(dir, "bin"); // a space in the path, on purpose
  for (const d of [repo, app, bin, join(dir, "person")]) mkdirSync(d);
  for (const f of ["install.sh", "uninstall.sh", "install-lib.sh", "keys.py"]) { put(repo, `tools/${f}`); cpSync(join(REAL, "tools", f), join(repo, "tools", f)); }
  put(repo, "layouts/Herdr98_retro.json", '{ "v": 1 }'); put(repo, "layouts/Herdr98_retro.png"); put(repo, "themes/Herdr98_retro.json");
  put(repo, "mods/herdr-desk/main.js", "desk 1"); put(repo, "mods/herdr-desk/base/kit.js", "kit 1"); put(repo, "mods/herdr-desk/old/part.js", "old part");
  put(repo, "mods/herdr-tools/main.js", "tools 1"); put(repo, "mods/herdr-tools/usage/main.js", "usage 1");
  put(repo, "mods/herdr-tools/usage/local.json", "the developer's own"); put(repo, "mods/herdr-desk/.DS_Store", "x");
  put(repo, "mods/herdr-desk/gpui-kit.d.ts", "Herdr's"); put(repo, "mods/herdr-desk/jsconfig.json", "Herdr's"); // left by herdr-app check
  put(repo, "mods/herdr-desk/render.test.js", "a test"); put(repo, "mods/herdr-tools/usage/model.test.mjs", "a test");
  put(repo, "keys.json", JSON.stringify(OURS, null, 2));
  put(app, "keys.json", KEYS); put(app, "layouts/main.json", "{}"); put(app, "mods/files/main.js", "Herdr's own"); put(app, "settings.json", "{}");
  program("uname", "echo Darwin"); program("xcode-select", "echo /Library/Developer/CommandLineTools");
  program("herdr-app", 'echo "$@" >> "$HERDR_LOG"');
  // Builds nothing, but leaves the three files the real one does.
  program("uv", 'for a in "$@"; do out=$a; done; mkdir -p "$out"; for f in Herdr98Sans-Regular Herdr98Sans-Bold Herdr98VGA-Regular; do echo font > "$out/$f.ttf"; done');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function sh(script, args = [], { input = "", env = {} } = {}) {
  const r = spawnSync(process.env.HERDR98_SH || "sh", [join(repo, "tools", script), ...args], { input, encoding: "utf8", cwd: dir,
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: join(dir, "person"), HERDR_APP_HOME: app, HERDR_LOG: join(dir, "herdr.log"), ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
}
const install = (args = ["--yes"], o) => sh("install.sh", args, o);
const uninstall = (args = ["--yes"], o) => sh("uninstall.sh", args, o);
const backups = () => (has(app, "backups") ? files(join(app, "backups")).map((f) => f.replace(/^[^/]+\//, "")) : []);

test("a first install copies the layout, the theme and the mods, adds the keys, builds the fonts and checks the mods", () => {
  const r = install();
  assert.equal(r.code, 0, r.out);
  assert.equal(get(app, "mods/herdr-desk/base/kit.js"), "kit 1");
  assert.equal(get(app, "layouts/Herdr98_retro.json"), '{ "v": 1 }');
  assert.ok(has(app, "themes/Herdr98_retro.json") && has(app, "fonts/Herdr98VGA-Regular.ttf"));
  assert.ok(!has(app, "mods/herdr-tools/usage/local.json"), "a file written on each machine was copied from the clone");
  for (const f of [".DS_Store", "gpui-kit.d.ts", "jsconfig.json"]) assert.ok(!has(app, `mods/herdr-desk/${f}`), f);
  assert.deepEqual(files(app).filter((f) => f.includes(".test.")), [], "Herdr has no use for the tests");
  // The person's part of keys.json is as it was typed.
  assert.ok(get(app, "keys.json").startsWith(KEYS.trimEnd().slice(0, -1).trimEnd()), get(app, "keys.json"));
  assert.deepEqual(JSON.parse(get(app, "keys.json")), { ...JSON.parse(KEYS), ...OURS });
  assert.equal(get(dir, "herdr.log"), `check ${app}/mods/herdr-desk\ncheck ${app}/mods/herdr-tools\n`);
  assert.equal(get(app, "mods/files/main.js"), "Herdr's own");
  assert.doesNotMatch(r.out, /switch to another one first/, "it cannot be on the screen yet");
});

test("a dry run, no answer, and the answer no change nothing", () => {
  const was = everything(app);
  assert.equal(install(["--dry-run"]).code, 0);
  assert.deepEqual(everything(app), was);
  assert.equal(install([]).code, 1, "nobody to ask: it must not go on");
  assert.equal(install([], { input: "n\n", env: { HERDR98_ASK_STDIN: "1" } }).code, 1);
  assert.equal(install([], { input: "\n", env: { HERDR98_ASK_STDIN: "1" } }).code, 1, "Enter alone is no");
  assert.deepEqual(everything(app), was);
  assert.equal(install([], { input: "y\n", env: { HERDR98_ASK_STDIN: "1" } }).code, 0);
  assert.ok(has(app, "mods/herdr-desk/main.js"));
});

test("installing the same version again changes nothing and backs nothing up", () => {
  install();
  const was = everything(app), r = install();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /0 new, 0 replaced, 0 removed/);
  assert.deepEqual(everything(app), was);
});

test("an update replaces, adds and removes, keeps the person's files, and backs up what it replaced", () => {
  install();
  put(app, "mods/herdr-tools/usage/local.json", '{"binary":"/x"}'); put(app, "mods/herdr-desk/fonts/Mine.ttf", "my font"); put(app, "mods/herdr-desk/base/kit.js", "kit 1, edited");
  put(repo, "mods/herdr-desk/base/kit.js", "kit 2"); put(repo, "mods/herdr-desk/nav/main.js", "nav"); rmSync(join(repo, "mods/herdr-desk/old"), { recursive: true });
  const r = install();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /1 new, 1 replaced, 1 removed/);
  assert.match(r.out, /switch to another one first/);
  assert.equal(get(app, "mods/herdr-desk/base/kit.js"), "kit 2");
  assert.ok(has(app, "mods/herdr-desk/nav/main.js") && !has(app, "mods/herdr-desk/old"), "the file the layout dropped, and its folder, are gone");
  assert.equal(get(app, "mods/herdr-tools/usage/local.json"), '{"binary":"/x"}');
  assert.equal(get(app, "mods/herdr-desk/fonts/Mine.ttf"), "my font");
  // keys.json is from the first install, which edited it.
  assert.deepEqual(backups().sort(), ["keys.json", "mods/herdr-desk/base/kit.js", "mods/herdr-desk/old/part.js"]);
  assert.match(r.out, /not what this script installed[\s\S]*mods\/herdr-desk\/base\/kit\.js/, "an edited file is named before it is replaced");
});

test("over a copy made by hand: files it does not know stay, different ones are backed up", () => {
  cpSync(join(repo, "mods"), join(app, "mods"), { recursive: true });
  put(app, "mods/herdr-desk/main.js", "an older desk"); put(app, "mods/herdr-desk/older.js", "dropped long ago");
  const r = install();
  assert.equal(r.code, 0, r.out);
  assert.equal(get(app, "mods/herdr-desk/main.js"), "desk 1");
  assert.ok(has(app, "mods/herdr-desk/older.js"), "it cannot know whose file this is");
  assert.ok(backups().includes("mods/herdr-desk/main.js"));
});

test("keys.json: a key the person changed stays theirs, a missing one is added", () => {
  put(app, "keys.json", JSON.stringify({ global: {}, [SECTION]: { "cmd-b": "pane.zoom" } }));
  const r = install();
  assert.match(r.out, /add cmd-alt-b .*yours stay: cmd-b = pane\.zoom.*laid out anew/);
  assert.deepEqual(JSON.parse(get(app, "keys.json"))[SECTION], { "cmd-b": "pane.zoom", "cmd-alt-b": "layout.toggle:space-tools" });
  assert.ok(backups().includes("keys.json"));
});

test("keys.json that is not there or not JSON is left alone, and the rest is installed", () => {
  put(app, "keys.json", "{ // mine\n");
  let r = install();
  assert.equal(r.code, 0, r.out);
  assert.equal(get(app, "keys.json"), "{ // mine\n");
  assert.match(r.out, /by hand/);
  rmSync(join(app, "keys.json"));
  r = install();
  assert.equal(r.code, 0, r.out);
  assert.ok(!has(app, "keys.json"), "a keys.json with this section alone would hide Herdr's own shortcuts");
});

test("a keys.json that cannot be written is said, and does not stop the rest", () => {
  const broken = '{ "global": { "cmd-t": "\\ud83d" }, "layout:Herdr98_retro": {} }'; // half a character: JSON, but no text
  put(app, "keys.json", broken);
  let r = install();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /could not be written .*by hand/);
  assert.deepEqual([get(app, "keys.json"), readdirSync(app).filter((f) => f.startsWith(".keys-"))], [broken, []]);
  assert.ok(has(app, "fonts/Herdr98VGA-Regular.ttf"), "the steps after it are done, too");
  put(app, "keys.json", JSON.stringify(OURS));
  program("python3", 'case "$*" in *--write) echo "no room"; exit 1 ;; esac\nPATH=${PATH#*:} exec python3 "$@"');
  r = uninstall();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /no room.*by hand/);
  assert.ok(!has(app, "mods/herdr-desk/main.js") && has(app, "keys.json"));
});

test("an install that stops half way says to run it again, and can be taken out again", () => {
  put(app, "mods/herdr-tools/usage", "a file where a folder has to be");
  const was = everything(app), stopped = install();
  assert.equal(stopped.code, 1);
  assert.match(stopped.out, /run this again/);
  assert.ok(has(app, "mods/herdr-desk/main.js"));
  const r = uninstall();
  assert.equal(r.code, 0, r.out);
  rmSync(join(app, "backups"), { recursive: true });
  assert.deepEqual(everything(app), was);
});

test("links are not followed: a linked mod, a linked file inside one, and a home inside the clone stop it", () => {
  symlinkSync(join(repo, "mods/herdr-desk"), join(app, "mods/herdr-desk"));
  const was = everything(repo);
  for (const run of [install, uninstall]) { const r = run(); assert.equal(r.code, 1); assert.match(r.out, /symbolic link/); }
  assert.deepEqual(everything(repo), was);
  rmSync(join(app, "mods/herdr-desk"));
  install();
  rmSync(join(app, "mods/herdr-desk/main.js")); symlinkSync(join(repo, "mods/herdr-desk/main.js"), join(app, "mods/herdr-desk/main.js"));
  assert.equal(install().code, 1);
  assert.deepEqual(everything(repo), was);
  rmSync(join(app, "mods"), { recursive: true }); symlinkSync(join(repo, "mods"), join(app, "mods"));
  for (const run of [install, uninstall]) { const r = run(); assert.equal(r.code, 1, r.out); assert.match(r.out, /this repository/); }
  assert.deepEqual(everything(repo), was);
  mkdirSync(join(repo, "home"));
  assert.match(install(["--yes"], { env: { HERDR_APP_HOME: join(repo, "home") } }).out, /inside this repository/);
});

test("links of the person's own work: a mods folder and a local.json kept elsewhere", () => {
  cpSync(join(app, "mods"), join(dir, "dotfiles/mods"), { recursive: true }); rmSync(join(app, "mods"), { recursive: true });
  symlinkSync(join(dir, "dotfiles/mods"), join(app, "mods"));
  put(dir, "dotfiles/local.json", "{}"); mkdirSync(join(app, "mods/herdr-tools/usage"), { recursive: true });
  symlinkSync(join(dir, "dotfiles/local.json"), join(app, "mods/herdr-tools/usage/local.json"));
  for (const run of [install, install, uninstall]) { const r = run(); assert.equal(r.code, 0, r.out); }
  assert.deepEqual(files(join(dir, "dotfiles")), ["local.json", "mods/files/main.js", "mods/herdr-tools/usage/local.json"]);
});

test("no Herdr home, and an option it does not know, stop it", () => {
  assert.match(install(["--yes"], { env: { HERDR_APP_HOME: join(dir, "nowhere") } }).out, /no Herdr home/);
  assert.ok(!existsSync(join(dir, "nowhere")));
  assert.equal(install(["--force"]).code, 1);
  // Without HERDR_APP_HOME it is Herdr's usual place.
  mkdirSync(join(dir, "person/.config/herdr-app"), { recursive: true });
  assert.ok(install(["--dry-run"], { env: { HERDR_APP_HOME: "" } }).out.includes(join(dir, "person/.config/herdr-app")));
});

test("without uv the layout is installed and the fonts are said to be missing; built fonts are not built again", () => {
  rmSync(join(bin, "uv"));
  const path = `${bin}:/usr/bin:/bin`;
  let r = install(["--yes"], { env: { PATH: path } });
  assert.equal(r.code, 0, r.out);
  if (!has("/usr/bin", "uv") && !has("/bin", "uv")) assert.match(r.out, /uv is not installed/);
  put(app, "fonts/Herdr98Sans-Regular.ttf", "mine"); put(app, "fonts/Herdr98Sans-Bold.ttf"); put(app, "fonts/Herdr98VGA-Regular.ttf");
  program("uv", "exit 9");
  r = install();
  assert.match(r.out, /Fonts: already built/);
  assert.equal(get(app, "fonts/Herdr98Sans-Regular.ttf"), "mine");
});

test("a Mac without the Command Line Tools: it says so and does not run Apple's stand-in for python3", () => {
  program("xcode-select", "exit 2");
  const r = install(["--yes"], { env: { PATH: `${bin}:/usr/bin:/bin` } });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /xcode-select --install/);
  if (has("/usr/bin", "python3")) { assert.equal(get(app, "keys.json"), KEYS); assert.match(r.out, /by hand/); }
});

test("a mod that herdr-app check refuses is said, the exit code tells, and the layout is not offered", () => {
  program("herdr-app", "exit 1");
  const r = install();
  assert.equal(r.code, 1);
  assert.match(r.out, /check failed for mods\/herdr-desk/);
  assert.doesNotMatch(r.out, /layout\.switch/);
});

test("another layout that uses the same mods is named, before it changes and before it breaks", () => {
  put(app, "layouts/My_layout.json", '{ "content": { "mod": "herdr-desk" } }');
  assert.match(install().out, /they change with them: My_layout/);
  assert.match(uninstall(["--dry-run"]).out, /will not work without them: My_layout/);
});

test("uninstall leaves Herdr's home as it was before the install", () => {
  const was = everything(app);
  install();
  const r = uninstall();
  assert.equal(r.code, 0, r.out);
  const now = everything(app);
  for (const f of Object.keys(now)) if (f.startsWith("backups/")) delete now[f];
  assert.deepEqual(now, was, "keys.json reads as it was typed, too");
  assert.ok(!has(app, "mods/herdr-desk") && !has(app, "mods/herdr-tools"));
  for (const left of [/history\.json/, /skillshare\.\*/, /data\/herdr-desk/]) assert.match(r.out, left);
});

test("uninstall keeps what the person changed or added", () => {
  install();
  put(app, "mods/herdr-desk/main.js", "my desk"); put(app, "mods/herdr-tools/usage/local.json", "{}");
  const keys = JSON.parse(get(app, "keys.json")); keys[SECTION]["cmd-b"] = "pane.zoom"; put(app, "keys.json", JSON.stringify(keys));
  assert.equal(uninstall(["--dry-run"]).code, 0);
  assert.equal(get(app, "mods/herdr-desk/main.js"), "my desk");
  const r = uninstall();
  assert.equal(r.code, 0, r.out);
  assert.ok(backups().includes("mods/herdr-desk/main.js"));
  assert.ok(has(app, "mods/herdr-tools/usage/local.json") && !has(app, "mods/herdr-tools/main.js"));
  assert.equal(JSON.parse(get(app, "keys.json"))[SECTION]["cmd-b"], "pane.zoom");
  assert.match(uninstall().out, /what was installed is not known/);
});

test("a record that was tampered with cannot send uninstall anywhere else", () => {
  install();
  put(app, "secret.txt", "s"); put(dir, "outside.txt", "o");
  const record = get(app, "Herdr98_retro.installed");
  writeFileSync(join(app, "Herdr98_retro.installed"), `${record}1 1 secret.txt\n1 1 ../outside.txt\n1 1 mods/herdr-desk/../../secret.txt\n1 1 mods/files/main.js\n1 1 /etc/hosts\n`);
  const r = uninstall();
  assert.equal(r.code, 0, r.out);
  assert.ok(has(app, "secret.txt") && has(dir, "outside.txt") && has(app, "mods/files/main.js"));
  assert.deepEqual([...new Set(backups())], ["keys.json"]);
});

test("this repository itself installs: every file, with its content", () => {
  const r = spawnSync("sh", [join(REAL, "tools/install.sh"), "--yes"], { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, HOME: join(dir, "person"), HERDR_APP_HOME: app, HERDR_LOG: join(dir, "herdr.log") } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const f of ["mods/herdr-desk/main.js", "mods/herdr-tools/skills/main.js", "layouts/Herdr98_retro.png", "mods/herdr-tools/git/NOTICE", "mods/herdr-desk/base/sounds"]) assert.ok(has(app, f), f);
  assert.ok(readFileSync(join(app, "layouts/Herdr98_retro.png")).equals(readFileSync(join(REAL, "layouts/Herdr98_retro.png"))));
  assert.deepEqual(JSON.parse(get(app, "keys.json"))[SECTION], JSON.parse(readFileSync(join(REAL, "keys.json"), "utf8"))[SECTION]);
  assert.ok(statSync(join(REAL, "tools/install.sh")).mode & 0o100, "install.sh can be run as it is");
});
