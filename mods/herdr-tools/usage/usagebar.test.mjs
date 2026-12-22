// Where usagebar is and how it is run. node --test mods/herdr-tools/usage/usagebar.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { usagebarPaths, usagebarCommand, openPanes } from "./usagebar.js";

const HOME = "/home/user-1";
const DEFAULTS = { binary: `${HOME}/.local/bin/usagebar`, configDir: `${HOME}/.config/agent-usage` };
const read = (local) => usagebarPaths(HOME, JSON.stringify(local));

test("usagebar gets its config folder through /usr/bin/env", () => {
  assert.deepEqual(usagebarCommand({ binary: "/opt/usagebar", configDir: "/opt/agent-usage" }, ["collect", "--all"]),
    ["/usr/bin/env", ["HERDR_PLUGIN_CONFIG_DIR=/opt/agent-usage", "/opt/usagebar", "collect", "--all"]]);
});

test("without a local.json, or with one that is no JSON object, the defaults hold", () => {
  for (const text of [null, "{}", "not json", "null", '"x"', "3", '["/opt/usagebar"]']) assert.deepEqual(usagebarPaths(HOME, text), { paths: DEFAULTS, refused: [] }, String(text));
});

test("local.json's full paths are taken and its other keys pass through", () => {
  const local = { binary: "/opt/usagebar", configDir: "/opt/agent usage", showPaneShare: true };
  assert.deepEqual(read(local), { paths: local, refused: [] });
  assert.equal(read({ configDir: "/opt/a=b" }).paths.configDir, "/opt/a=b");
});

test("a binary that env would not run as a program is refused", () => {
  for (const binary of ["usagebar", "./usagebar", "-S /bin/sh", "PATH=/tmp", "/opt/a=b/usagebar", "/opt/usage\nbar", "", 7, null, ["/opt/usagebar"]]) {
    assert.deepEqual(read({ binary }), { paths: DEFAULTS, refused: ["binary"] }, `took ${JSON.stringify(binary)}`);
  }
});

test("a config folder that is no full path is refused", () => {
  for (const configDir of ["agent-usage", "~/.config/agent-usage", "../x", "", 7, null, "/opt/a\nb"]) {
    assert.deepEqual(read({ configDir }), { paths: DEFAULTS, refused: ["configDir"] }, `took ${JSON.stringify(configDir)}`);
  }
});

test("Herdr's agents become --panes entries", () => {
  const agents = [
    { address: "a1", pane: 1, program: { key: "antigravity" }, tab_name: "api", space_name: "Project Alpha" },
    { address: "a2", pane: 2, program: { key: "claude" }, tab_name: "3", space_name: "Project Alpha" },
    { address: "a3", pane: 3, app: "codex", tab_name: "", space_name: "Project Beta" },
    { address: "a4", pane: 4, tab_name: "x", space_name: "y" },
    { address: "a5", pane: 5, program: { key: "constructor" }, tab_name: "built-in", space_name: "Project" },
    { address: "a6", pane: 6, program: { key: "__proto__" }, tab_name: "proto", space_name: "Project" },
  ];
  const panes = [{ pane: 2, cwd: "/work/alpha" }];
  assert.deepEqual(openPanes(agents, panes), [
    { paneId: "a1", agent: "agy", label: "api", cwd: null },
    { paneId: "a2", agent: "claude", label: "Project Alpha 3", cwd: "/work/alpha" },
    { paneId: "a3", agent: "codex", label: "Project Beta", cwd: null },
    { paneId: "a5", agent: "constructor", label: "built-in", cwd: null },
    { paneId: "a6", agent: "__proto__", label: "proto", cwd: null },
  ]);
});
