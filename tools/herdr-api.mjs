#!/usr/bin/env node
// What the tests hold the mods against, by name: what Herdr offers (its modules, elements' methods and commands)
// and what is already taken around them (Herdr's own keys, the shared() names of its mods and of the original
// Skillshare panel). Reads the newest releases with git and rewrites tools/test-support/herdr-api.json:
//   node tools/herdr-api.mjs
// Run it when a test says that Herdr has no such method or command and it does. CI runs it once a week and then
// the tests, so a name that Herdr drops shows there. It also says which copies in mods/ have a newer original.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { modFiles, sharedNames } from "./test-support/sources.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (...path) => readFileSync(join(...path), "utf8");
const all = (text, pattern) => [...text.matchAll(pattern)].map((m) => m[1]);
const names = (list) => [...new Set(list)].sort();

// The originals of what mods/ holds copies of, and the release each copy was taken from.
const ORIGINALS = {
  "herdr-app": { repo: "herdrdev/herdr-app", folders: ["api", "defaults", "docs"], taken: "0.1.21" },
  skillshare: { repo: "runkids/skillshare", folders: ["herdr"], taken: /VERSION = "([^"]+)"/.exec(read(root, "mods/herdr-tools/skills/version.js"))[1] },
  "herdr-agent-usage": { repo: "senna-lang/herdr-agent-usage", folders: [], taken: "0.5.33" },
};

const git = (...args) => execFileSync("git", ["-c", "advice.detachedHead=false", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
function newest(repo) {
  const tags = all(git("ls-remote", "--tags", `https://github.com/${repo}`), /refs\/tags\/v(\d+\.\d+\.\d+)$/gm);
  return tags.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1);
}
function fetch(into, repo, version, folders) {
  git("clone", "-q", "--depth", "1", "--branch", `v${version}`, "--filter=blob:none", "--sparse", `https://github.com/${repo}`, into);
  git("-C", into, "sparse-checkout", "set", ...folders);
}

// An element's members: written as a method, name(...), or as a property that holds a function, name: (...) => ...;
// (Scrollbar.vertical). A parameter that takes a function reads alike but ends in a comma.
const members = (types) => [...all(types, /^\s*(?:static |readonly )?(\w+)(?:<[^>\n]*>)?\??\(/gm), ...all(types, /^\s*(?:readonly )?(\w+)\??: \([^\n]*\) => [^\n]*;$/gm)];
const scripts = (dir) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".js")).map((f) => read(dir, f));
// Herdr's key files are JSON with comments: { context: { key: command } }. The layout is for macOS: its file.
const keysOf = (file) => Object.assign({}, ...Object.values(JSON.parse(read(file).replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"))).filter((v) => typeof v === "object"));
const moduleOf = (types, name) => new RegExp(`declare module "${name}" \\{(.*?)\\n\\}`, "s").exec(types)[1];
const exportsOf = (types) => names(all(types, /^\s*export (?:declare )?(?:abstract )?(?:function|const|class|let) (\w+)/gm));

const tmp = mkdtempSync(join(tmpdir(), "herdr98-api-"));
try {
  const versions = {};
  for (const [name, { repo, folders, taken }] of Object.entries(ORIGINALS)) {
    versions[name] = newest(repo);
    if (versions[name] !== taken) {
      const text = `${name} ${versions[name]} is out, the copy here is from ${taken}: https://github.com/${repo}/compare/v${taken}...v${versions[name]}`;
      console.log(process.env.GITHUB_ACTIONS ? `::warning title=A newer original::${text}` : text);
    }
    if (folders.length) fetch(join(tmp, name), repo, versions[name], folders);
  }
  const app = join(tmp, "herdr-app"), kit = read(app, "api/released/gpui-kit.d.ts"), ours = modFiles().map((f) => read(root, f)).join("\n");
  // The methods are thousands: only those the mods write are kept, el.flex() or el[`cursor_${edge}_resize`]().
  const written = new Set(all(ours, /\.(\w+)\(/g));
  const built = [...ours.matchAll(/\[`(\w*)\$\{[^}]+\}(\w*)`\]/g)].map(([, head, tail]) => new RegExp(`^${head}\\w+${tail}$`));
  const inUse = (method) => written.has(method) || built.some((shape) => shape.test(method));
  const own = join(app, "defaults/mods"), panel = join(tmp, "skillshare/herdr/skillshare/mods/skillshare");
  const api = {
    versions,
    modules: { herdr: exportsOf(read(app, "api/released/herdr.d.ts")), "gpui-kit": exportsOf(moduleOf(kit, "gpui-kit")), "gpui-base": exportsOf(moduleOf(kit, "gpui-base")) },
    methods: names(members(kit).filter(inUse)),
    commands: names(all(read(app, "docs/commands.md"), /`([a-z]+(?:\.[a-z_]+)+)`/g)),
    keys: keysOf(join(app, "defaults/keys.macos.json")),
    shared: { "herdr-app": names(sharedNames(scripts(own))), skillshare: existsSync(panel) ? names(sharedNames(scripts(panel))) : [] },
  };
  writeFileSync(join(root, "tools/test-support/herdr-api.json"), `${JSON.stringify(api, null, 1)}\n`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
