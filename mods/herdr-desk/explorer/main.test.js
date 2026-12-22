// The Explorer tab on the test host when python3 cannot run where the files are.
// tools/test.sh mods/herdr-desk/explorer/main.test.js
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Host, loadDefault, flush, texts, jsonResult } from "../../../tools/test-support/host-harness.js";
import { deskLayout } from "../../../tools/test-support/render-all.js";

const host = new Host();
let Desk;
before(async () => { host.installGlobals(); Desk = await loadDefault(fileURLToPath(new URL("../main.js", import.meta.url)), host); });
beforeEach(() => {
  host.reset(); host.installGlobals(); host.layout = deskLayout();
  host.spaces = [{ id: "s1", name: "work", active: true, tabs: [{ id: "t1", name: "zsh", active: true }] }];
});
afterEach(() => host.restoreGlobals());

async function open(answer) {
  host.props = { part: "explorer" };
  const view = new Desk();
  view.init(host.props, host.cx);
  await flush();
  view.render(host.cx);
  await host.advance(1);
  await flush();
  const asked = host.calls.filter((c) => !c.settled && c.raw.command === "/usr/bin/python3");
  assert.equal(asked.length, 1, host.debug());
  asked[0].settle(answer);
  await flush();
  return texts(view.render(host.cx));
}

test("without python3 the Explorer says what to install, not the last line of xcode-select's note", async () => {
  const words = await open({ code: 1, stdout: "", stderr: "xcode-select: note: No developer tools were found, requesting install.\nSee `man xcode-select` for more details.\n" });
  assert.ok(words.includes("Python 3 is not installed"), words.join(" | "));
  assert.ok(words.includes("Install them with: xcode-select --install"));
  assert.ok(!words.some((t) => t.includes("man xcode-select")));
});

test("an error of the script itself is shown in its own words", async () => {
  const words = await open({ code: 1, stdout: "", stderr: "Traceback (most recent call last):\nPermissionError: [Errno 1] Operation not permitted: '/Users/kim/Desktop'\n" });
  assert.ok(words.some((t) => t.includes("Operation not permitted")), words.join(" | "));
  assert.ok(!words.includes("Python 3 is not installed"));
});

test("a folder with nothing in it is not an error", async () => {
  assert.ok((await open(jsonResult([]))).includes("No matches"));
});
