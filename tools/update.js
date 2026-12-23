// An update as a person has it: the version before (HERDR98_FROM, else the commit before this one) installed in a
// made-up Herdr home, this one over it, and then uninstalled. Not one of the tests that tools/test.sh runs by
// itself, as it needs the repository's history:
//   HERDR98_FROM=b69fff1 tools/test.sh tools/update.js
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url)), from = process.env.HERDR98_FROM || "HEAD^";
const SHIPPED = ["mods/herdr-desk", "mods/herdr-tools", "layouts", "themes"];
const PERSONS = { "keys.json": '{\n  "global": { "cmd-t": "tab.new" }\n}\n', "settings.json": "{}", "mods/files/main.js": "Herdr's own", "layouts/main.json": "{}" };
const LOCAL = "mods/herdr-tools/usage/local.json";
let dir, app;

const files = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(root.length + 1));
const run = (tree, script) => execFileSync("sh", [join(tree, "tools", script), "--yes"], { encoding: "utf8",
  env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, HOME: join(dir, "person"), HERDR_APP_HOME: app } });

before(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "herdr98-update-")));
  app = join(dir, "app");
  const old = join(dir, "old");
  for (const d of [old, join(dir, "person"), join(dir, "bin")]) mkdirSync(d);
  // Stand-ins that do nothing: the real uv would fetch fonttools from the network.
  for (const name of ["uv", "herdr-app"]) writeFileSync(join(dir, "bin", name), "#!/bin/sh\n", { mode: 0o755 });
  for (const [file, text] of Object.entries(PERSONS)) { mkdirSync(join(app, file, ".."), { recursive: true }); writeFileSync(join(app, file), text); }
  execFileSync("tar", ["-x", "-C", old], { input: execFileSync("git", ["-C", repo, "archive", from], { maxBuffer: 2 ** 28 }) });
  // Before there was a script the folders were copied by hand.
  if (existsSync(join(old, "tools/install.sh"))) run(old, "install.sh");
  else for (const folder of SHIPPED) cpSync(join(old, folder), join(app, folder), { recursive: true });
  writeFileSync(join(app, LOCAL), '{ "binary": "/opt/usagebar" }');
});
after(() => rmSync(dir, { recursive: true, force: true }));

test(`over ${from}: every file is this version's, and the person's stay`, () => {
  run(repo, "install.sh");
  for (const folder of SHIPPED) {
    for (const file of files(join(repo, folder)).filter((f) => !f.includes(".test.") && !f.endsWith("local.json") && !f.endsWith(".DS_Store"))) {
      assert.ok(readFileSync(join(app, folder, file)).equals(readFileSync(join(repo, folder, file))), `${folder}/${file} is not this version's`);
    }
  }
  assert.equal(readFileSync(join(app, LOCAL), "utf8"), '{ "binary": "/opt/usagebar" }');
  assert.equal(JSON.parse(readFileSync(join(app, "keys.json"), "utf8")).global["cmd-t"], "tab.new");
});

test("then uninstalled: what was the person's is as it was", () => {
  run(repo, "uninstall.sh");
  for (const [file, text] of Object.entries(PERSONS)) assert.equal(readFileSync(join(app, file), "utf8"), text, file);
  assert.ok(existsSync(join(app, LOCAL)));
  assert.ok(!existsSync(join(app, "mods/herdr-desk/main.js")) && !existsSync(join(app, "layouts/Herdr98_retro.json")));
});
