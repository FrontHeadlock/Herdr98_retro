// When /usr/bin/python3 cannot run: what counts as that, and what the panels say. node --test mods/herdr-desk/python.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { noPython, pythonMissing } from "./python.js";

test("noPython knows a Mac without the Command Line Tools, and a machine without python3", () => {
  // What Apple's stand-in for python3 prints; its last line alone says nothing.
  assert.equal(noPython("xcode-select: note: No developer tools were found, requesting install.\nIf developer tools are located at a non-default location on disk, use `sudo xcode-select --switch path/to/Xcode.app` to specify the Xcode that you wish to use for command line developer tools, and cancel the installation dialog.\nSee `man xcode-select` for more details."), true);
  assert.equal(noPython("xcrun: error: invalid active developer path (/Library/Developer/CommandLineTools), missing xcrun at: /Library/Developer/CommandLineTools/usr/bin/xcrun"), true);
  assert.equal(noPython("sh: 1: /usr/bin/python3: not found"), true);
  assert.equal(noPython(new Error("cannot start /usr/bin/python3: No such file or directory (os error 2)")), true);
});

test("noPython leaves python's own errors alone", () => {
  assert.equal(noPython("FileNotFoundError: [Errno 2] No such file or directory: '/home/kim/work'"), false);
  assert.equal(noPython("PermissionError: [Errno 1] Operation not permitted: '/Users/kim/Desktop'"), false);
  assert.equal(noPython(""), false);
  assert.equal(noPython(undefined), false);
});

test("pythonMissing: how to install it on this Mac, and on another machine", () => {
  assert.deepEqual(pythonMissing(null), { title: "Python 3 is not installed", lines: [
    "This tab reads with /usr/bin/python3, which comes with Apple's Command Line Tools.",
    "Install them with: xcode-select --install",
    "Then press Refresh.",
  ] });
  assert.equal(pythonMissing("spark").title, "Python 3 was not found on spark");
  assert.ok(!pythonMissing("spark").lines.join(" ").includes("xcode-select"));
});
