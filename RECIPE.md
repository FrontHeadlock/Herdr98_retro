# Herdr98_retro

A Windows 98 desktop on macOS for running coding agents: navy desktop with icons, gray beveled windows, a taskbar with a Start menu, and terminals in a VGA font that also draws Korean. Your spaces are folders, your tabs are taskbar buttons, and a panel on the right has Explorer, System, Skillshare, Usage and Git tabs.

![Herdr98_retro](preview.png)

## What you see

Sizes are layout px at zoom 1. The desktop behind everything is `#000080`; every window is `#c0c0c0` with Win98's two-step bevel (`#ffffff` and `#dfdfdf` on the lit side, `#808080` and `#0a0a0a` on the other). Panels are set in Herdr98 Sans at 11 px, terminals in Herdr98 VGA at 16 px.

- **Title bar**, 18 px, across the whole window: a `#000080` to `#1084d0` gradient, `Herdr98_retro - <space>` in bold white, and minimize, maximize and close buttons at the right. macOS's traffic lights sit at its left.
- **Left column**, 200 px, can be dragged wider:
  - the desktop's icons in two columns (My Computer, Recycle Bin, one folder for each space, Mines, Solitaire, Network Neighborhood), 4 parts of the height;
  - **Sessions**, 6 parts: every space as a folder with its terminals under it on dotted tree lines, in two columns, Name and Status (80 px), and a status bar with the count. A row is called what the person named its pane or tab; else what the agent in it says it is working on (the title it gives its terminal: Claude Code's is the conversation's subject); else the program. A name longer than its column ends in "..." on its one line, and the row's tip has all of it.
- **Terminals**, the rest of the width: each pane is black inside a 3 px gray frame with an 18 px title bar (blue gradient when focused, gray otherwise) that carries its own minimize, maximize and close buttons. Panes are 8 px apart. A Markdown viewer or a Git diff window can take this place or stand beside it.
- **Right panel**, about a fifth of the width: a 42 px head with a title bar and five Win98 tabs, and one page under it.
  - **Explorer**: Address box, Back / Terminal / Home / Refresh / Agent... buttons, a search box, and the file list.
  - **System**: four boxes for CPU, GPU, memory, swap and disk; the busiest and largest programs; 30 minutes of network latency; CPU temperature.
  - **Skillshare**: what [skillshare](https://github.com/runkids/skillshare) holds and whether it is in sync.
  - **Usage**: how much of each agent account's limits is left, with a trend graph for each.
  - **Git**: the focused terminal's repository in four views, Changes, History, Branches and PRs.
- **Taskbar**, 28 px: Start, quick launch (DOS Prompt, the first two installed agents, Notepad, Mines), a button for each tab of the space, and the tray with an icon for each agent, the speaker and the clock.
- **Office Assistant**, floating at the bottom left, until it is switched off.

## How it behaves

What an agent's status looks like:

| Status | Sessions | Taskbar button | Tray and desktop folder | Assistant |
|---|---|---|---|---|
| working | green tag `#008000`, "Working", an hourglass; it does not move | hourglass badge | hourglass badge | |
| blocked | red tag `#c00000`, "Needs you", the words blink in steps | navy with white text | warning badge | a balloon with "Take me there" |
| done | navy tag `#000080`, "Done" | check badge | check badge | a balloon with "Take me there" |
| idle, unknown | an icon and `#404040` text, no tag | plain | plain | |

A terminal whose program failed is tagged "Error" in red, and a plain shell says "Shell".

- **Clicks.** A folder on the desktop or in Sessions selects its space; a Sessions row goes to that terminal. A taskbar button selects its tab, or minimizes it when it is already shown. A pane's title bar maximizes on a double-click. In the Explorer a click selects, a double-click opens (a `.md` file in the viewer), a right-click copies the path. In Git a click on a file opens its diff beside the terminal. Icons, title bars and taskbar buttons have right-click menus.
- **Keys**, while this layout shows: `cmd-alt-1` both columns, `cmd-alt-2` the right panel only, `cmd-alt-3` the left column only, `cmd-alt-4` terminals only; `cmd-alt-b` the right panel; `cmd-shift-n` New Agent; `cmd-shift-l` back to Herdr's `main` layout; `ctrl-escape` the Start menu; `ctrl-shift-escape` Close Program, where Enter is Cancel. `cmd-b` shows a strip above the taskbar for 3 seconds and takes one key: `%` split right, `"` split down, arrows move, `z` zoom, `x` close, `c` new tab, `n` / `p` next and previous tab.
- **New Agent** starts one or more agents in a folder, each with a first message and, if asked, a Git worktree of its own, and warns when an agent is past 90% of its 5-hour limit.
- **Notepad** keeps several notes in tabs, resizes from every edge and corner, saves to `~/Desktop/docs/Notepad`, and gives back what was typed after a restart.
- **What moves**: the blinking "Needs you", and short transitions in the Skillshare tab. A working agent does not animate anything.
- **What a problem looks like** in System: the line under the header says what and where, the box it is in gets a red (problem) or olive (warning) title, and the value that is wrong is bold.
- Sounds, the assistant, the boot screen, usage toasts and the network probes can each be turned off.

## Built from

`layouts/Herdr98_retro.json`:

```text
root (column)
  desk-frame       18 px   herdr-desk  part frame
  screen (row, padding 8, gap 8; floats clippy: herdr-desk part base, role clippy)
    space-rail     200 px, at least 160; its right edge drags
      desk-spaces          herdr-desk  part desk98, role desktop, columns 2
      session-list         herdr-desk  part sessions
    work-area (row)
      document-area
        main               the active tab; pane header: herdr-desk part desk98, role window
        markdown-viewer    herdr-desk  part desk98, role viewer   (hidden)
        git-diff           herdr-tools part git, role diff        (hidden)
      space-tools
        tool-nav   42 px   herdr-desk  part nav
        panel-body (stack) explorer, desk (System): herdr-desk · skills, usage, git: herdr-tools
  taskbar          28 px   herdr-desk  part desk98, role taskbar
```

- **Two mods**, told apart by `part` and `role` in their props. `herdr-desk` draws the desk and never takes the keyboard; `herdr-tools` holds the tabs that do (`focusable` in `mod.json` is for a whole mod). No shipped mod is used at run time; `herdr-desk/base` is a copy of Herdr's `win98` mod.
- **From `herdr`**: `spaces`, `panes`, `agents`, `terminals`, `layout`, `run`, `shared`, `exec`, `hc`, `watchFolder`, `readTextFile`, `writeTextFile`, `openOverlay`, `notify`, `nextCommand` and a few more; commands such as `space.select`, `tab.select`, `tab.settle`, `pane.split`, `pane.zoom`, `agent.focus`, `layout.show`, `layout.hide`, `layout.select`.
- **Programs it runs**: `/usr/bin/python3` (System's readings, Explorer's lists), `usagebar`, `skillshare`, `git`, `gh`, `sh`, `ps`, `open`, `mkdir`, `test`, and `~/.claude/spend/spend.py` once it is allowed.
- **What leaves the Mac by itself**: once a minute a ping to the router and to `1.1.1.1` and three DNS queries, which can be turned off. `usagebar` may ask the providers of the accounts it finds, `skillshare check` the remotes of your skills, and `gh` GitHub while the PRs view is open.
- **Fonts**: two, built on each Mac by `tools/build-fonts.py` from Pixelated MS Sans Serif with Galmuri11, and PxPlus IBM VGA 8x16 with NeoDunggeunmo. The two Latin fonts come with Herdr's own `win98` mod.
- **Theme** `themes/Herdr98_retro.json`: DOS's 16 colors for the terminals. Art: Win98-style icons, sounds and pictures in `mods/herdr-desk/base`.

## Watch out

- Mods cannot import from each other, so two files are kept twice (`tools/shared-copies.mjs`). Change the first of a pair and run `node tools/sync-shared.mjs`.
- Everything is drawn in whole Win98 pixels: multiply by `unit()`, never write a px size of your own, or bevels blur at other zooms.
- `#808080` text on `#c0c0c0` is 2.2:1. Secondary text is `#404040`, warnings `#800000`; gray, red and olive are for fills and borders.
- `herdr-app check` loads the two mods without props, so no part is made: it finds syntax errors only. `tools/test.sh` draws every part.
- `watchFolder` answers `[]` when it is cancelled or taken away. A loop that asks again on an empty answer spins.
- `readTextFile` stops at 1 MiB: the usage history is kept under 900 KiB so that it can be read back.
- A fade or a pulse on a working agent redraws the window on every frame, for as long as it works. Badges stand still for that reason.
- Fonts load when Herdr starts, so a rebuilt font needs a restart.
- Without Apple's Command Line Tools `/usr/bin/python3` only opens an install dialog: System and Explorer ask once and then wait for Refresh.
- It assumes macOS. The System tab reads with `vm_stat`, `ioreg`, `pmset` and the like, and the keys use Cmd. Made and used with herdr-app 0.1.21.

## Done when

- [ ] `herdr-app check` passes for `mods/herdr-desk` and `mods/herdr-tools`, and `tools/test.sh` passes.
- [ ] The layout shows the title bar, both columns, a terminal with its own title bar, and the taskbar; `cmd-alt-1` to `cmd-alt-4` switch the columns and leave the tab alone.
- [ ] Each of the five tabs opens. Without `usagebar`, `skillshare` or `gh` its tab says what is missing and the others work.
- [ ] An agent that starts working gets an hourglass in Sessions, on its taskbar button and in the tray; one that asks something turns red in Sessions and brings up the assistant.
- [ ] `cmd-b` then `%` splits the focused terminal to the right; `cmd-b` then `Esc` does nothing.
- [ ] A `.md` file opened in the Explorer shows in the viewer and follows changes to the file; a changed file clicked in Git shows its diff.
- [ ] Korean typed in a terminal and in Notepad is drawn in pixels like the Latin letters.
- [ ] After switching to another layout nothing of it keeps running: no `python3`, no `usagebar`, no ping.
