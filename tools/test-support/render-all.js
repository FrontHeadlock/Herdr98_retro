// Renders one mod's parts on the test host, one test per part and role: each must draw without throwing and show
// the words that say it is the right screen. Used by mods/herdr-desk/render.test.js and
// mods/herdr-tools/render.test.js; `herdr-app check` cannot do this, since without props the two mods make no part.
// HERDR98_RENDER_DUMP=<file>: also appends every screen's words to that file as JSON lines, to compare a
// refactor's before and after (tools/test.sh with the variable set, twice, then diff the two files).
import { test, before, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { Host, loadDefault, flush, texts } from "./host-harness.js";

/** The layout of Herdr98_retro as far as the mods look at it: the right panel's stack and the document area. */
export function deskLayout(active = "explorer") {
  // As in the layout file: a shown block has no "hidden" at all.
  const block = (id, hidden = false) => ({ id, type: "block", ...(hidden && { hidden }) });
  return { id: "root", type: "column", children: [
    { id: "screen", type: "row", children: [
      { id: "document-area", type: "row", children: [block("main"), block("markdown-viewer", true), block("git-diff", true)] },
      { id: "space-tools", type: "column", children: [
        block("tool-nav"),
        { id: "panel-body", type: "stack", active, children: ["explorer", "desk", "skills", "usage", "git"].map((id) => block(id)) },
      ] },
    ] },
    block("taskbar"),
  ] };
}

/**
 * cases: [{ name, props, setup?(host), settle?(host), shows: [string | RegExp] }]. setup runs before init, settle
 * after it (to answer what the part asked for); the part is then drawn and its words compared.
 */
export function renderAll(mainFile, cases) {
  const host = new Host();
  let Mod;
  before(async () => { host.installGlobals(); Mod = await loadDefault(mainFile, host); });
  beforeEach(() => { host.reset(); host.installGlobals(); host.layout = deskLayout(); });
  afterEach(() => host.restoreGlobals());
  for (const c of cases) {
    test(`renders ${c.name}`, async () => {
      host.props = c.props;
      c.setup?.(host);
      const view = new Mod();
      view.init(c.props, host.cx);
      await flush();
      await c.settle?.(host, view);
      view.render(host.cx); // a first frame may only ask for data
      await host.advance(1);
      await flush();
      const words = texts(view.render(host.cx)).filter((t) => t.trim());
      assert.deepEqual(host.spawnErrors.map((e) => String(e?.stack ?? e)), [], "a task of the part threw");
      for (const want of c.shows) {
        const found = typeof want === "string" ? words.includes(want) : words.some((w) => want.test(w));
        assert.ok(found, `${want} is not among: ${words.join(" | ")}`);
      }
      if (process.env.HERDR98_RENDER_DUMP) appendFileSync(process.env.HERDR98_RENDER_DUMP, `${JSON.stringify({ name: c.name, words })}\n`);
    });
  }
}
