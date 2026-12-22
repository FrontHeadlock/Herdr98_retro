import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAIRS } from "./shared-copies.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const [from, to] of PAIRS) {
  test(`${to} is the same as ${from}`, () => {
    assert.ok(readFileSync(join(root, from), "utf8") === readFileSync(join(root, to), "utf8"), `They differ. Edit ${from}, then run: node tools/sync-shared.mjs`);
  });
}
