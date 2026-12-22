# From Herdr's `win98` mod

The parts of [Herdr Desktop](https://github.com/herdrdev/herdr-app)'s own `win98` mod that this layout uses:
the menus, the dialogs, Mines, Solitaire, the assistant and a pane's title bar, with their icons, pictures and
sounds. Apache-2.0 (`licenses/herdr-app-Apache-2.0.txt`).

`kit.js` draws the Win98 bits (bevels, buttons, title bars) in whole device pixels at any zoom. `../desk98` draws
with it too.

Changed here: every `.js` file but `mines.js`, most of it in `kit.js` (the fonts with Hangul, the New Agent
dialog). The scripts that made the icons and sounds are in the original (`defaults/mods/win98/art`).
