// The window's own Win98 title bar (the layout's 18 px desk-frame block, a Win98 caption's height): "Herdr98_retro
// - <active space>", and the minimize, maximize and close buttons. The block is window_drag, so a press on the bar
// moves the window and a double-click maximizes; the buttons stop their own presses. On macOS the system's traffic
// lights sit over the bar at the layout's traffic_lights, so it leaves them room, except in full screen, where
// macOS hides them.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, layout, run, settings, window as appWindow } from "herdr";
import { C, unit, root, gradient, control, win98Icon, own } from "../w98.js";

export default class Frame extends View {
  render() {
    const u = unit(), l = layout(), w = appWindow();
    const space = spaces().find((s) => s.active), name = l?.title || "Herdr98_retro";
    const title = space ? `${name} - ${space.name === "~" ? "Home" : space.name}` : name;
    const large = Boolean(w?.maximized || w?.fullscreen);
    // Three 12 px lights 20 px apart from traffic_lights x: about 60 px, plus a little air.
    const lights = w?.platform === "macos" && !w.fullscreen;
    const room = lights ? ((l?.traffic_lights?.[0] ?? 8) + 64) / (Number(settings()?.zoom) || 1) : u(3);
    const buttons = h_flex().relative().flex_none().items_center().gap(0)
      .child(control(u, "frame-min", "min", () => run("window.minimize", {}), "Minimize"))
      .child(control(u, "frame-max", large ? "restore" : "max", () => run("window.maximize", {}), large ? "Restore" : "Maximize"))
      .child(div().pl(u(2)).child(control(u, "frame-close", "close", () => run("window.close", {}), "Close")));
    return root(u, h_flex().id("desk-frame").relative().size_full().items_center().pl(room).pr(u(3)).gap(u(4)).bg(C.navy))
      .child(gradient(C.navy, C.blue))
      .child(div().relative().flex_none().child(win98Icon(u, "dos", 16)))
      .child(div().relative().flex_1().min_w(0).truncate().font_weight(700).text_color(C.title).child(title))
      .child(own(buttons));
  }
}
