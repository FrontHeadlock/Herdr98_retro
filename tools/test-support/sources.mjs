// The mods' own source files, and what can be read off them.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
export const MODS = ["herdr-desk", "herdr-tools"];

/** Every .js file of the mods but the tests, from the repository's root. */
export const modFiles = () => MODS.flatMap((mod) => readdirSync(join(root, "mods", mod), { recursive: true })
  .filter((f) => f.endsWith(".js") && !f.includes(".test."))
  .map((f) => `mods/${mod}/${f}`)).sort();

/** The names sources (texts) give shared() and setShared(): written there, or a constant of the same file. */
export function sharedNames(sources) {
  return sources.flatMap((text) => {
    const constants = new Map([...text.matchAll(/\b([A-Z][A-Z_]*)\s*=\s*"([\w.-]+)"/g)].map((m) => [m[1], m[2]]));
    return [...text.matchAll(/\b(?:setShared|shared)\(\s*(?:"([\w.-]+)"|([A-Z][A-Z_]*))/g)].map((m) => m[1] ?? constants.get(m[2])).filter(Boolean);
  });
}
