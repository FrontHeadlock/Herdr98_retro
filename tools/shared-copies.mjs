// Files kept twice, identical, because a mod cannot import from another mod (and, in the desk, because each
// copy of window.js draws with the kit.js beside it). Edit the first of a pair, then run
//   node tools/sync-shared.mjs
// tools/shared-copies.test.mjs fails while a pair differs.
export const PAIRS = [
  ["mods/herdr-desk/w98.js", "mods/herdr-tools/w98.js"],
  ["mods/herdr-tools/usage/model.js", "mods/herdr-desk/nav/usage-model.js"],
  ["mods/herdr-desk/base/window.js", "mods/herdr-desk/desk98/window.js"],
];
