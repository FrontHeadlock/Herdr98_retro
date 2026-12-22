// The right panel's tabs (Explorer, System, Skillshare, Usage, Git): each selects its child of the
// panel-body stack, and a tab whose block the shown layout lacks is left out; × hides the whole space-tools column (layout.toggle:space-tools brings it back).
// It also owns the usage toasts: every 15 s `usagebar notify --json` (every 60 s while the window is not presented:
// minimized, covered, on another Space), posted with notify(); a click on one runs
// `herdr-desk.open-usage`, which shows the Usage tab. It asks less often when asking is pointless (poll.js): never
// while the Usage tab's Alerts option is off, every 5 minutes while no agent is open or usagebar is not installed.
// usage-model.js is the Usage tab's model.js (tools/shared-copies.mjs).

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, layout, agents, panes, exec, notify, nextCommand, readTextFile, home, appHome, window as appWindow, shared } from "herdr";
import { openPanes, toastNotifications, usagebarCommand, checkedPaths } from "./usage-model.js";
import { pollDue } from "./poll.js";
import { C, unit, root, control, titleBar, windowTop, win98Icon } from "../w98.js";

const ALL = [
  ["Explorer", "explorer", "folder-open"],
  ["System", "desk", "computer"],
  ["Skillshare", "skills", "programs"],
  ["Usage", "usage", "taskman"],
  ["Git", "git", "documents"],
];
const STACK = "panel-body",
  PANEL = "space-tools",
  TOAST_MS = 15000,
  AWAY_EVERY = 4; // ticks: 60 s while the window is out of sight
const show = (child) => {
  run("layout.select", { stack: STACK, child });
  run("layout.show", { id: PANEL });
};
function find(n, id) {
  if (n?.id === id) return n;
  for (const c of n?.children ?? []) {
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}

export default class DeskNav extends View {
  init(_, cx) {
    this.paths = {
      binary: `${home()}/.local/bin/usagebar`,
      configDir: `${home()}/.config/agent-usage`,
      openCommand: "herdr-desk.open-usage",
    };
    this.toastBusy = false;
    // lastPoll: when it last asked; missingAt: when usagebar last could not be started (poll.js, pollDue).
    this.lastPoll = 0;
    this.missingAt = 0;
    cx.spawn(async () => {
      for (;;) {
        if ((await nextCommand()) === "open-usage") show("usage");
      }
    });
    cx.spawn(async (c) => {
      // The Usage tab says when local.json holds a path that is not taken (checkedPaths); here the default is just used.
      try {
        this.paths = {
          ...checkedPaths(this.paths, JSON.parse((await readTextFile(`${appHome()}/mods/herdr-tools/usage/local.json`)) ?? "{}")).paths,
          openCommand: "herdr-desk.open-usage",
        };
      } catch { /* no local.json, or not JSON: the defaults */ }
      this.poll(c);
    });
    this.away = 0;
    cx.timer.every(TOAST_MS, (c) => {
      if (appWindow()?.visible === false) {
        if ((this.away = (this.away + 1) % AWAY_EVERY) !== 0) return;
      } else this.away = 0;
      this.poll(c);
    });
  }
  // Asks for toasts, unless that is pointless now: the toasts are off (the Usage tab's Alerts option, shared
  // "desk98.alerts"), usagebar is not installed, or no agent is open (poll.js).
  poll(cx) {
    if (this.toastBusy) return;
    const now = Date.now();
    if (!pollDue({ alerts: shared("desk98.alerts") !== "off", agents: agents().length, last: this.lastPoll, missingAt: this.missingAt }, now)) return;
    this.toastBusy = true;
    this.lastPoll = now;
    cx.spawn(async () => {
      try {
        const { command, args } = usagebarCommand(this.paths, [
          "notify",
          "--json",
          "--panes",
          JSON.stringify(openPanes(agents(), panes())),
        ]);
        const r = await exec(command, args, { on: null, timeout: 15000 });
        // 127: /usr/bin/env found no such program.
        this.missingAt = r.code === 127 ? Date.now() : 0;
        if (r.code === 0) for (const n of toastNotifications(JSON.parse(r.stdout).toasts, undefined, this.paths.openCommand)) notify(n);
      } catch {
        // exec itself could not start it, or its answer was not JSON: no toasts this time, and no hurry to retry.
        this.missingAt = Date.now();
      } finally {
        this.toastBusy = false;
      }
    });
  }
  // The top of the panel's window: title bar (the shown tab's name, × hides the panel), then a Win98 tab strip.
  // The shown tab stands 2 px taller and covers the page's top edge, so it reads as one piece with the page
  // that the panel mods draw below (w98.js page()).
  render() {
    const stack = find(layout(), STACK),
      have = new Set((stack?.children ?? []).map((c) => c.id));
    const TABS = have.size ? ALL.filter((t) => have.has(t[1])) : ALL.slice(0, 4);
    const u = unit(),
      active = stack?.active ?? "explorer";
    const own = (el) => el.on_mouse_down("left", (_, cx) => cx.stop_propagation());
    const tab = (name, id) => {
      const on = active === id,
        gap = (n) => div().flex_none().h(u(n));
      return own(
        h_flex()
          .id(`nav-${id}`)
          .flex_none()
          .h(u(on ? 21 : 18))
          .when(!on, (el) => el.mb(u(1)))
          .child(v_flex().h_full().flex_none().w(u(1)).child(gap(2)).child(div().flex_1().bg(C.hi)))
          .child(
            v_flex()
              .h_full()
              .flex_none()
              .w(u(1))
              .child(gap(1))
              .child(div().flex_none().h(u(1)).bg(C.hi))
              .child(div().flex_1().bg(C.face)),
          )
          .child(
            v_flex()
              .h_full()
              .child(div().flex_none().h(u(1)).bg(C.hi))
              .child(
                div()
                  .flex_1()
                  .bg(C.face)
                  .px(u(5))
                  .flex()
                  .items_center()
                  .pb(u(on ? 2 : 0))
                  .child(name),
              ),
          )
          .child(v_flex().h_full().flex_none().w(u(1)).child(gap(1)).child(div().flex_1().bg(C.shadow)))
          .child(v_flex().h_full().flex_none().w(u(1)).child(gap(2)).child(div().flex_1().bg(C.dark)))
          .on_click(() => show(id)),
      );
    };
    const strip = div()
      .relative()
      .flex_none()
      .w_full()
      .h(u(21))
      .child(div().absolute().bottom(0).left(u(3)).right(u(3)).h(u(1)).bg(C.hi))
      .child(
        h_flex()
          .relative()
          .size_full()
          .items_end()
          .pl(u(5))
          .children(TABS.map(([name, id]) => tab(name, id))),
      );
    const [name, , ico] = TABS.find((t) => t[1] === active) ?? TABS[0];
    const body = v_flex()
      .flex_1()
      .min_h(0)
      .pt(u(1))
      .px(u(1))
      .child(
        titleBar(u, {
          id: "tools-title",
          title: name,
          icon: win98Icon(u, ico, 16),
          right: own(div().child(control(u, "nav-close", "close", () => run("layout.hide", { id: PANEL }), "Close panel"))),
        }),
      )
      .child(div().flex_1())
      .child(div().mx(u(-1)).child(strip));
    return root(u, windowTop(u, body));
  }
}
