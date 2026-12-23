// herdr-tools: the tool tabs of Herdr98_retro in one mod. A block says which part it is with
// its "part" prop; the part gets all of the block's props, as it did when it was a mod of its own.
//   skills   the Skillshare tab          usage   the Usage tab
//   git      the Git tab and diff window ("role")   agent   the New Agent dialog
// A mod of its own beside herdr-desk because mod.json's "focusable" is per mod: these take the keyboard from
// pane.go, the desk's parts (taskbar, title bar, Sessions) must not.
// Commands: "herdr-tools.<command>" reaches every shown copy; each part acts on its own and ignores the rest.
import { View, div } from "gpui-kit";
import { props } from "herdr";
import Skills from "./skills/main.js";
import Usage from "./usage/main.js";
import Git from "./git/main.js";
import Agent from "./agent/main.js";

const PARTS = { skills: Skills, usage: Usage, git: Git, agent: Agent };

export default class HerdrTools extends View {
  init(p) {
    const pr = props() ?? p ?? {};
    const P = PARTS[pr.part];
    this.part = P ? new P(pr) : null; // Herdr starts a View as it makes it: init() is not called here
  }
  update(p) { this.part?.update?.(p); }
  close(cx) { return this.part?.close?.(cx); }
  render(cx) {
    if (!this.part) return div().child(`herdr-tools: no part "${props()?.part}"`);
    return this.part.render(cx);
  }
}
