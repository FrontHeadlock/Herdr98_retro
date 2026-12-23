// Files kept twice, identical, because a mod cannot import from another mod. Edit the first of a pair, then run
//   node tools/sync-shared.mjs
// tools/shared-copies.test.mjs fails while a pair differs.
export const PAIRS = [
  ["mods/herdr-desk/w98.js", "mods/herdr-tools/w98.js"],
  ["mods/herdr-tools/usage/usagebar.js", "mods/herdr-desk/nav/usagebar.js"],
];
