// The Git tab and the diff window let their repository's folder watch go when Herdr closes their block.
// tools/test.sh mods/herdr-tools/git/cleanup.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
const REPO = "/home/user-1/cleanup-repo";
let Tools;

before(async () => { host.installGlobals(); Tools = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = deskLayout("git");
  host.spaces = [{ id: "s1", name: "work", active: true, folder: REPO, tabs: [{ id: "t1", name: "zsh", active: true }] }];
  host.panes = () => [{ pane: "p1", tab: "t1", space: "s1", cwd: REPO, title: "zsh", focused: true }];
  host.focused = { pane: "p1", tab: "t1", cwd: REPO };
});
afterEach(() => host.restoreGlobals());

test("closing the Git tab cancels the watch on the repository it shows", async () => {
  host.props = { part: "git" };
  const view = new Tools();
  view.init(host.props, host.cx);
  await host.advance(500);
  const top = host.calls.find((c) => c.raw.command === "git" && c.raw.args.includes("--show-toplevel"));
  assert.ok(top, "the tab looked for the repository");
  top.settle({ code: 0, stdout: `${REPO}\n`, stderr: "" });
  await flush();
  assert.ok(host.watchLog.includes(REPO), "the repository is watched while it is shown");
  await view.close(host.cx);
  await flush();
  assert.deepEqual(host.cancelled, [REPO]);
});

test("the diff window and the dialogs close without a word", async () => {
  for (const props of [{ part: "git", role: "diff" }, { part: "git", role: "commit", overlay: "o1" }, { part: "usage" }, { part: "skills", role: "toggle" }]) {
    host.props = props;
    const view = new Tools();
    view.init(props, host.cx);
    await flush();
    await view.close(host.cx);
  }
  assert.deepEqual(host.spawnErrors, []);
  assert.deepEqual(host.closedOverlays, [], "the host's close is not the dialog's own Cancel");
});
