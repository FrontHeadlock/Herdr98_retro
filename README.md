# Herdr98_retro

![Herdr98_retro: two terminals on a Windows 98 desktop, with the System tab at the right](docs/overview.png)

A **macOS** layout that turns [Herdr Desktop](https://herdr.dev) (herdr-app) into Windows 98. Terminals and agents run in 98's windows, and a panel at the right shows the Mac, your agents' usage limits and Git.

> **macOS only.** Made and used with herdr-app 0.1.21 on macOS. The System tab reads with macOS tools and the keys use Cmd, so neither works on Windows or Linux.

- **Desktop and taskbar**: icons, a Start menu, window title bars, Notepad, a Markdown viewer, the Office Assistant, Mines and Solitaire
- **Sessions**: every space and its terminals, each agent's row called by the work it is on (the title it gives its terminal), with what it is doing
- **Right panel**: Explorer, System, Skillshare, Usage and Git tabs
- **Cmd+B**: like tmux, then one key to split, move, zoom or close
- **New Agent**: pick agents, a folder, a Git worktree and a first message, and start them in new tabs or a new space

The interface is in English. The two fonts it builds draw Korean in pixels too.

[Install](#install) · [Keys](#keys) · [What it needs](#what-it-needs) · [What it runs](#what-it-runs-and-what-leaves-the-mac) · [Turning things off](#turning-things-off) · [Credits and licenses](#credits-and-licenses)

## A look around

![The right panel's five tabs: Explorer, System, Skillshare, Usage, Git](docs/panels.png)

The screenshots are from the version before 2026-12-22. Since then secondary text is darker, a network problem is flagged in two places instead of four, the three network lines differ in style as well as color, estimated usage bars are hatched, and an agent's row in Sessions is called by its work.

### System and Usage

| System | Usage |
|---|---|
| ![The System tab](docs/system.png) | ![The Usage tab](docs/usage.png) |

**System** shows CPU, GPU, memory, swap and disk, the programs that use the most CPU and memory, network latency, and the CPU's temperature.

- The line under the header says what is wrong and where. The box it is in gets an olive (warning) or red (problem) title, and the value that is wrong is bold.
- Network latency is the router, `1.1.1.1` and your DNS server, once a minute, on a scale with a line every 10 ms. Pink is a minute that lost packets, gray one that was not measured.

**Usage** has a card for each account of Claude, Codex and other agents, with what is left of its limits.

- The trend covers 1h, 6h, 24h, 7d or 30d. The line is the share of the window that is used, the bars how much was used in each slot, and the dashed vertical line where the window began.
- Under it: how much was used in the last hour, in the chosen range and in the current window.
- Hatched bars fill time when nothing was recorded. When two sources disagree and the line goes up and down, a climb back to the same height is counted once.
- `Open panes` shows the accounts of agents that are open now, `All accounts` every account on this Mac.
- An agent that has not run for a while shows its last reading, dimmed, with its age (`stale ~2d 7h ago`). It is replaced as soon as the agent runs.

> An agent that is missing under `Open panes` is one Herdr does not recognize yet, such as Codex while it still asks "Trust this folder?". It shows up once you answer.

### Git and the diff window

![A file clicked in the Git tab opens the diff window in the middle](docs/git-diff.png)

It follows the repository the focused terminal is in: changes, history, branches and pull requests, with staging, commit, fetch, pull (fast-forward only) and push (never forced). A click on a file opens its diff beside the terminal.

### Explorer and the Markdown viewer

![A README chosen in the Explorer, open in the Markdown viewer](docs/viewer.png)

The Explorer starts in the terminal's folder. It searches names or file contents, copies a path with a right-click, starts an agent in the folder shown, and opens `.md` files in the viewer.

### Four arrangements

![The four arrangements of Cmd+Alt+1 to 4](docs/screens.png)

`Cmd+Alt+1` shows both columns, `2` only the right panel (on the Explorer), `3` only the left column, `4` only the terminals. Drag the edge of either column to make it wider or narrower.

### And

| Cmd+B | New Agent | Start menu |
|---|---|---|
| ![The strip that lists the keys after Cmd+B](docs/prefix.png) | ![The New Agent dialog](docs/new-agent.png) | ![The Start menu](docs/start-menu.png) |

Notepad has tabs and resizes from every edge and corner; from the left or the top, Undo starts over. Its notes are saved in `~/Desktop/docs/Notepad`.

## Install

Before you start:

| Check | Why |
|---|---|
| Herdr Desktop has been started once | It makes `~/.config/herdr-app` |
| `xcode-select -p` prints a folder | Apple's Command Line Tools bring `/usr/bin/python3` and `git`, which the System, Explorer and Git tabs use. If not: `xcode-select --install` |
| [uv](https://docs.astral.sh/uv/) is installed | It runs the font build |

Then:

```sh
git clone https://github.com/FrontHeadlock/Herdr98_retro.git
cd Herdr98_retro
tools/install.sh --dry-run   # what it would change
tools/install.sh             # shows the same, asks, and does it
```

Restart Herdr if fonts were built (it loads fonts when it starts), then switch to the layout:

```sh
herdr-app do layout.switch '{"name":"Herdr98_retro"}'
```

The script writes the layout, the theme, `mods/herdr-desk`, `mods/herdr-tools`, three fonts, one section of `keys.json` and a record of what it installed (`Herdr98_retro.installed`), and nothing else in Herdr's home. Whatever it replaces is copied to `~/.config/herdr-app/backups/` first. A key you gave another action stays yours. (Herdr adds its own new shortcuts only to a `keys.json` that was never edited, so from then on they are yours to add.) It runs `herdr-app check` on both mods at the end.

The fonts are built from originals. The three Latin ones are not in this repository yet; the build takes them from Herdr's own `win98` mod, which is in your Herdr home already (`mods/win98/fonts/`). If you deleted that mod, the script says which files are missing and where to put them, installs the rest, and the layout uses Herdr's own font.

### Update

```sh
herdr-app do layout.switch '{"name":"main"}'
git pull
tools/install.sh
```

Files the layout no longer has are removed, into the backup. Your own files in the mods' folders, such as `usage/local.json`, stay. If you changed one of the layout's files, the script names it before it is replaced.

Over a copy made by hand, files that this version no longer has stay, as the script cannot know whose they are. Nothing reads them. To be rid of them, move `usage/local.json` aside, delete `mods/herdr-desk` and `mods/herdr-tools`, and install again.

### Uninstall

```sh
herdr-app do layout.switch '{"name":"main"}'
tools/uninstall.sh
```

This takes out what the install put in, including its keys. Notes, the usage history and settings are left alone; [What it stores](#what-it-stores) says where they are.

### By hand, or by an agent

<details>
<summary>The same steps without the script</summary>

1. Copy `layouts/`, `themes/` and `mods/` into `~/.config/herdr-app/`. `cp -R` replaces files of the same name without asking.
2. Build the fonts: `uv run --with fonttools python tools/build-fonts.py`
3. Merge the section `layout:Herdr98_retro` of `keys.json` into `~/.config/herdr-app/keys.json`.
4. Check the mods: `herdr-app check ~/.config/herdr-app/mods/herdr-desk` and the same for `herdr-tools`.

Or paste this to an agent inside Herdr, with the path of your clone:

```text
Read ~/.config/herdr-app/AGENTS.md and the README in <path of the clone>. Run tools/install.sh --dry-run there and show me what it would change. After I agree, run tools/install.sh --yes, then tell me whether Herdr has to be restarted for the fonts.
```

</details>

## Keys

They work while this layout shows.

| Key | What it does |
|---|---|
| `cmd-alt-1` / `2` / `3` / `4` | The four arrangements above |
| `cmd-b`, then | `%` split right, `"` split down, arrows move, `z` zoom, `x` close, `c` new tab, `n` / `p` next / previous tab, `Esc` cancel |
| `cmd-shift-n` | New Agent |
| `cmd-alt-b` | Show or hide the right panel |
| `cmd-shift-l` | Herdr's own `main` layout |
| `ctrl-escape` | The Start menu |
| `ctrl-shift-escape` | Close Program: every terminal Herdr runs. End Task asks first; Enter is Cancel |

## What it needs

Everything but Herdr is optional: without a program, its tab says so and the others work.

| For | You need | Without it |
|---|---|---|
| The fonts | `uv` (it fetches fonttools) | Herdr's own font |
| System, Explorer | `/usr/bin/python3`, from Apple's Command Line Tools | "Python 3 is not installed" and the command that installs it |
| Git | `git`; for pull requests [`gh`](https://cli.github.com), logged in (`brew install gh`) | The PRs view says that `gh` is not installed |
| Skillshare | [`skillshare`](https://github.com/runkids/skillshare) (`brew install skillshare`) | "skillshare not found" |
| Usage | `usagebar` at `~/.local/bin/usagebar`, from the [herdr-agent-usage](https://github.com/senna-lang/herdr-agent-usage) releases, or [somewhere else](#usagelocaljson) | "usagebar is not installed" and where to get it |
| Claude's 5h and 7d limits in Usage | The `statusLine` below | Claude's card has no limits |

Claude Code tells its limits only to a status line. Add this to `~/.claude/settings.json`; Codex needs nothing.

```json
"statusLine": {
  "type": "command",
  "command": "HERDR_PLUGIN_CONFIG_DIR=$HOME/.config/agent-usage $HOME/.local/bin/usagebar statusline"
}
```

## What it runs, and what leaves the Mac

Herdr's mods run with your permissions, outside any sandbox. This is everything this layout runs without a click. A tab's rows begin when the tab is first shown:

| What | When | How to stop it |
|---|---|---|
| **Leaves the Mac:** five pings each to the router and `1.1.1.1`, and DNS queries for `www.google.com`, `www.apple.com` and `www.naver.com` to your DNS server. By `/usr/bin/python3`, with `ping`, `route` and `scutil` | Every minute while the layout is on | `Turn off` in System's network box |
| `/usr/bin/python3`, reading this Mac with `sysctl`, `vm_stat`, `ps`, `ioreg`, `memory_pressure`, `pmset`, `notifyutil`, and `diskutil` once | Every 15 s while System shows; otherwise the temperature alone, every minute | Another layout |
| `/usr/bin/python3`, listing a terminal's folder, on the machine the terminal is on | When Explorer shows a terminal or its folder for the first time | Another tab |
| `usagebar notify`, for usage alerts. **It may ask your providers**, as in the next row | Every 15 s while an agent is open (every minute while the window is hidden), every 5 minutes while none is | `Alerts: Off` in Usage |
| `usagebar collect`, for the Usage tab. **It may ask the providers of the accounts it finds on this Mac**; its [README](https://github.com/senna-lang/herdr-agent-usage#readme) says which | Every 15 s while Usage shows, otherwise every minute, and when New Agent opens | Remove `usagebar` |
| `python3 ~/.claude/spend/spend.py --json` | **Never, until you set** `Spend: On` in Usage; then at most every 5 minutes | `Spend: Off` |
| `skillshare` and `git status`. **`skillshare check` asks the remotes of your skills** | Every 20 s while Skillshare shows, the check every 10 minutes | Another tab |
| `git`, reading | While Git shows: when files change, and every 10 s | Another tab |
| `gh`. **It asks GitHub** | While Git's PRs view shows: every minute, every 20 s while checks run | Another view |
| `ps` and `command -v` | Once, when the layout starts | |

The rest happens on a click: `git` staging and fetch at once, and commit, pull, push, worktree and branch changes after a dialog that shows what will happen; `python3` for other folders and searches in the Explorer, on the space's own machine; `sh` and `test` to check a path you typed; `open` for links; `mkdir` for Notepad's folder; and whatever you type into Start > Run.

The layout itself talks to no other server. The Skillshare panel's own check for a new release, and the update it offered, are left out.

### What it stores

| What | Where |
|---|---|
| Notes saved in Notepad | `~/Desktop/docs/Notepad`, or where you saved them |
| What you are typing in Notepad, saved or not, as plain text | `desk98.recovery` in `~/.config/herdr-app/shared.json`. Other mods can read it: keep passwords out |
| Usage history, 30 days | `~/.config/agent-usage/history.json` |
| Settings | `herdr-desk` and `herdr-tools` in `~/.config/herdr-app/data/`, and the keys `win98.*`, `desk98.*`, `desk-git.*` and `skillshare.*` of `shared.json` |

### `usage/local.json`

If `usagebar` is somewhere else, say where in `~/.config/herdr-app/mods/herdr-tools/usage/local.json`. The file is yours; the repository does not have one.

```json
{ "binary": "/opt/homebrew/bin/usagebar", "configDir": "/Users/me/.config/agent-usage" }
```

Both are full paths that begin with `/`, and `binary` cannot contain `=`. A value that breaks this is not used, and the Usage tab says so.

### `spend.py`

Usage can show what Claude has cost this month if you have a script that knows. It is your own file, `~/.claude/spend/spend.py`; the `Spend` option appears once it exists. It is run as `/usr/bin/python3 -I spend.py --json` and prints one object:

```json
{ "spent": 42.5, "limit": 100, "source": "console export", "official": { "at": "12-20", "amount": 41.9 } }
```

`spent` is needed, in US dollars. With `limit` the row shows what is left. `source` and `official` are shown as a note.

## Turning things off

Settings survive a restart.

| What | Where |
|---|---|
| The boot screen and the Welcome window | Display Properties > Effects > `Show the boot screen when Herdr starts` |
| Sounds | Display Properties > Effects > `Play sounds`, or the speaker in the tray |
| The Office Assistant | Display Properties > Effects > `Show the Office Assistant` |
| Usage alerts | Usage > `Alerts: Off` |
| Pings and DNS queries | System > Network latency > `Turn off` |
| `spend.py` | Off until you turn it on: Usage > `Spend` |

For Display Properties, right-click the desktop and choose `Properties`, or use Start > Settings > Display.

## Fonts

| Font | Used for | Latin | Korean |
|---|---|---|---|
| Herdr98 VGA | terminals | PxPlus IBM VGA 8x16 | NeoDunggeunmo |
| Herdr98 Sans | panels and menus | Pixelated MS Sans Serif | Galmuri11 |

![What the font build prints](docs/fonts.png)

The originals have licenses (CC BY-SA and the SIL OFL) that one merged file could not meet, so nothing merged is handed out: each Mac builds its own copy, from the Korean originals in `fonts-src/` and the Latin ones in `mods/herdr-desk/fonts/` or, while those are not here, in Herdr's `win98` mod. Herdr98 Sans has the 2,350 common Hangul syllables of KS X 1001, since Herdr keeps every font in memory twice; the system's font draws the others.

## For developers

| Path | What |
|---|---|
| `layouts/`, `themes/` | the layout, its preview, the theme |
| `mods/herdr-desk` | the desk: `desk98` (desktop, taskbar, Notepad, viewer, Cmd+B), `base` (Win98 parts, assistant, dialogs, games), `frame`, `sessions`, `nav`, `explorer`, `system` |
| `mods/herdr-tools` | the tabs that take the keyboard: `skills`, `usage`, `git`, and the New Agent dialog, `agent` |
| `fonts-src/` | the Korean originals |
| `tools/` | install, uninstall, the font build, tests |
| `RECIPE.md` | the brief to build this layout from scratch |

There are two mods because Herdr decides for a whole mod whether it takes the keyboard. The tabs must; the taskbar and title bars must not. A block of the layout picks its part of a mod with `part`.

Mods cannot import from each other, so two files are kept twice (`tools/shared-copies.mjs`). Edit the first of a pair, then run `node tools/sync-shared.mjs`; a test fails when they differ.

Tests need Node 22.12 or later and nothing else:

```sh
tools/test.sh                                        # all
tools/test.sh mods/herdr-tools/usage/watch.test.js   # one file
tools/test.sh tools/soak.js                          # three days of use in 15 s: programs run, redraws, memory
tools/test.sh tools/update.js                        # an update from the commit before, then uninstall
```

They load the real mods on a stand-in for Herdr (`tools/test-support/host-harness.js`) and draw every part, which `herdr-app check` cannot: it loads a mod without props, so no part is made. They check words, colors and what a click does, not where things sit. One test runs on macOS only.

The stand-in has only what Herdr has: the names are in `tools/test-support/herdr-api.json`, read from Herdr's own API files by `node tools/herdr-api.mjs`. Run that when a test says Herdr has no such method and it does.

GitHub Actions runs all three for every pull request and after a merge, and once a week against the newest Herdr too. That run also says when an original of the copies in `mods/` has a new release.

### The Skillshare panel

- It is [runkids/skillshare](https://github.com/runkids/skillshare)'s Herdr panel, **v0.38.7**, redrawn for Win98. It does not update itself: the original's `Update panel` would replace the redrawn files. It changes when this repository does.
- Update the `skillshare` command itself with `skillshare upgrade`.
- If you pressed `Update panel` in an earlier version, `tools/install.sh` puts this repository's files back.

## Credits and licenses

This repository's own code is under the [MIT License](LICENSE). Parts of it come from others and keep their licenses:

- `mods/herdr-desk/base`, and `taskbar.js`, `desktop.js`, `startmenu.js`, `dialogs.js` and `prefix.js` in `desk98`: the `win98` mod of [Herdr Desktop](https://github.com/herdrdev/herdr-app) 0.1.21, changed, Apache-2.0 (`licenses/herdr-app-Apache-2.0.txt`)
- `mods/herdr-tools/skills`: the Herdr panel of [skillshare](https://github.com/runkids/skillshare) v0.38.7, changed, MIT (`licenses/skillshare-MIT.txt`)
- `mods/herdr-tools/usage`, `mods/herdr-desk/nav/usagebar.js` and `tools/test-support/host-harness.js`: [herdr-agent-usage](https://github.com/senna-lang/herdr-agent-usage) v0.5.33, changed, MIT (`licenses/herdr-agent-usage-MIT.txt`)
- `mods/herdr-tools/git`: see its `NOTICE` and `LICENSE-Apache-2.0.txt`
- Fonts: Pixelated MS Sans Serif (CC BY-SA 3.0), PxPlus IBM VGA 8x16 (CC BY-SA 4.0), [Galmuri11](https://github.com/quiple/galmuri) v2.40.4 and [NeoDunggeunmo](https://github.com/neodgm/neodgm) v1.601 (SIL OFL 1.1). The texts are in `licenses/`

Windows is a trademark of Microsoft. This project is not affiliated with Microsoft or with Herdr.
