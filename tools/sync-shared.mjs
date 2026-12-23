#!/usr/bin/env node
// Copies each file kept twice (tools/shared-copies.mjs) from its first place to its second.
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAIRS } from "./shared-copies.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const [from, to] of PAIRS) {
  const same = readFileSync(join(root, from), "utf8") === readFileSync(join(root, to), "utf8");
  if (!same) copyFileSync(join(root, from), join(root, to));
  console.log(`${same ? "same   " : "copied "} ${from} -> ${to}`);
}
