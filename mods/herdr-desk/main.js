// herdr-desk: the desk of Herdr98_retro in one mod (Herdr7_custom uses its parts too, beside its own mac7 mod). A block says which part it is with its
// "part" prop; the part gets all of the block's props, as it did when it was a mod of its own.
//   desk98    Herdr 98 desktop, taskbar, Notepad, viewer, prefix popup ("role" picks which)
//   base      the Win98 kit, Clippy, dialogs, Minesweeper and Solitaire (cloned from Herdr's win98 mod)
//   frame     the title bar on top of the window      sessions   the Sessions panel
//   nav       the tab row of the right panel          explorer   the Explorer tab
//   system    the System tab
// Commands: "herdr-desk.<command>" reaches every shown copy; each part acts on its own and ignores the rest.
import { View, div } from "gpui-kit";
import { props } from "herdr";
import Desk98 from "./desk98/main.js";
import Base from "./base/main.js";
import Frame from "./frame/main.js";
import Sessions from "./sessions/main.js";
import Nav from "./nav/main.js";
import Explorer from "./explorer/main.js";
import System from "./system/main.js";

const PARTS = { desk98: Desk98, base: Base, frame: Frame, sessions: Sessions, nav: Nav, explorer: Explorer, system: System };

export default class HerdrDesk extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const P = PARTS[pr.part];
    this.part = P ? new P(pr) : null;
    this.part?.init?.(pr, cx);
  }
  update(p) { this.part?.update?.(p); }
  close(cx) { return this.part?.close?.(cx); }
  render(cx) {
    if (!this.part) return div().child(`herdr-desk: no part "${props()?.part}"`);
    return this.part.render(cx);
  }
}
