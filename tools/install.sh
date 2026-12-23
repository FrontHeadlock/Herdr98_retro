#!/bin/sh
# Installs or updates Herdr98_retro in Herdr's home (~/.config/herdr-app):
#   tools/install.sh             shows what would change, asks, then does it
#   tools/install.sh --dry-run   only shows it
#   tools/install.sh --yes       does it without asking
# It writes the layout, the theme, the two mods, the fonts (tools/build-fonts.py) and this layout's section of
# keys.json, and nothing else. What it replaces or removes is kept in <home>/backups/ first. Files of yours in the
# mods' folders (usage/local.json, fonts you put there) stay. An update is `git pull`, then this again.
# shellcheck source=tools/install-lib.sh
. "$(dirname -- "$0")/install-lib.sh"

DRY=0 YES=0
for a in "$@"; do
  case $a in
    --dry-run) DRY=1 ;;
    --yes) YES=1 ;;
    -h|--help) sed -n '2,8s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) stop "unknown option $a (--dry-run, --yes)" ;;
  esac
done
find_home
no_links
find_python

# ---- what the features need: said, never a reason to stop
say "Herdr's home: $APP"
if [ "$(uname -s)" != Darwin ]; then
  say "note: this is not a Mac. The layout is made for macOS: the System tab, the keys and the window buttons assume it."
elif ! xcode-select -p >/dev/null 2>&1; then
  say "note: Apple's Command Line Tools are not installed. The System, Explorer and Git tabs need them: xcode-select --install"
fi
command -v herdr-app >/dev/null 2>&1 || say "note: the herdr-app command is not on the PATH, so the mods are not checked after the copy."

others=$(other_layouts)
[ -z "$others" ] || say "note: these layouts use the same two mods, so they change with them: $(printf '%s' "$others" | tr '\n' ' ')"

# ---- what would change
WORK=$(mktemp -d) || exit 1
trap 'rm -rf -- "${WORK:?}"' EXIT
trap 'exit 1' HUP INT TERM
# This repository's files, without the tests and what is written on each machine (two of them by herdr-app check).
(cd "$ROOT" && for f in $FILES; do printf '%s\n' "$f"; done &&
  for m in $MODS; do find "$m" -type f ! -name .DS_Store ! -name gpui-kit.d.ts ! -name jsconfig.json ! -name '*.test.*' ! -path mods/herdr-tools/usage/local.json || exit 1; done) > "$WORK/found" || exit 1
LC_ALL=C sort "$WORK/found" > "$WORK/ours"
for l in new changed edited gone record; do : > "$WORK/$l"; done
while IFS= read -r f; do
  [ -f "$ROOT/$f" ] || stop "$f is missing from this repository"
  printf '%s %s\n' "$(sum "$ROOT/$f")" "$f" >> "$WORK/record"
  if [ ! -e "$APP/$f" ]; then printf '%s\n' "$f" >> "$WORK/new"
  elif [ ! -f "$APP/$f" ]; then stop "$APP/$f is not a file"
  elif ! cmp -s "$ROOT/$f" "$APP/$f"; then
    printf '%s\n' "$f" >> "$WORK/changed"
    # Not what an earlier install put there: edited since, or never installed by this script.
    [ "$(recorded "$f")" = "$(sum "$APP/$f")" ] || printf '%s\n' "$f" >> "$WORK/edited"
  fi
done < "$WORK/ours"
# Installed earlier, no longer part of the layout. Only paths under the mods are taken from the record.
if [ -f "$RECORD" ]; then
  while read -r _c _s f; do
    case $f in *..*) continue ;; mods/herdr-desk/*|mods/herdr-tools/*) ;; *) continue ;; esac
    grep -Fxq -- "$f" "$WORK/ours" || [ ! -f "$APP/$f" ] || printf '%s\n' "$f" >> "$WORK/gone"
  done < "$RECORD"
fi
count() { awk 'END { print NR }' "$WORK/$1"; }
list() { sed 's/^/    /' "$WORK/$1" | head -n 8; [ "$(count "$1")" -le 8 ] || say "    ... and $(($(count "$1") - 8)) more"; }
say "Files: $(count new) new, $(count changed) replaced, $(count gone) removed, $(($(count ours) - $(count new) - $(count changed))) already the same"
if [ -s "$WORK/edited" ]; then say "  replaced although they are not what this script installed (edited, or copied by hand); kept in the backup:"; list edited; fi
if [ -s "$WORK/gone" ]; then say "  removed, as the layout no longer has them; kept in the backup:"; list gone; fi

KEYS=0
if [ ! -f "$APP/keys.json" ]; then say "keys.json: there is none yet, so the layout's keys are not added. Start Herdr once, then run this again."
elif [ -z "$PY" ]; then say "keys.json: python3 is not here to edit it. Add the section \"layout:$NAME\" of $ROOT/keys.json by hand."
elif said=$("$PY" -I "$ROOT/tools/keys.py" add "$APP/keys.json" "$ROOT/keys.json"); then
  say "$said"
  case $said in "keys.json: add "*) KEYS=1 ;; esac
else say "$said. Add the section \"layout:$NAME\" of $ROOT/keys.json by hand."; fi

BUILD=0
for f in $FONTS; do [ -f "$APP/fonts/$f" ] || BUILD=1; done
if [ "$BUILD" = 0 ]; then say "Fonts: already built"
elif command -v uv >/dev/null 2>&1; then say "Fonts: to be built into $APP/fonts"
else BUILD=0; say "Fonts: not built, as uv is not installed (https://docs.astral.sh/uv/). Until then the panels and terminals use Herdr's own font."; fi

if [ -s "$WORK/changed" ] || [ -s "$WORK/gone" ]; then leave_first; fi
if [ "$DRY" = 1 ]; then say "Dry run: nothing was changed."; exit 0; fi
WRITE=0
if [ -s "$WORK/new" ] || [ -s "$WORK/changed" ] || [ -s "$WORK/gone" ] || [ "$KEYS" = 1 ]; then WRITE=1; fi
if [ "$WRITE" = 1 ] || [ "$BUILD" = 1 ]; then ask "Go on?" || stop "nothing was changed (--yes goes on without asking)"; fi

# ---- doing it: first what is replaced goes to the backup, then the copies
while IFS= read -r f; do backup cp "$f"; done < "$WORK/changed"
[ "$KEYS" = 0 ] || backup cp keys.json
while IFS= read -r f; do backup mv "$f"; rmdir "$(dirname "$APP/$f")" 2>/dev/null; done < "$WORK/gone"
# Before the copies, so that uninstall.sh can take out an install that stopped half way.
cp "$WORK/record" "$RECORD" || exit 1
if [ "$WRITE" = 1 ]; then
  cat "$WORK/new" "$WORK/changed" > "$WORK/copy"
  while IFS= read -r f; do
    if ! mkdir -p "$APP/$(dirname "$f")" || ! cp "$ROOT/$f" "$APP/$f"; then stop "$f could not be copied, so not all of the layout is in place. Put that right and run this again. What was replaced is in $BACKUP"; fi
  done < "$WORK/copy"
  if [ "$KEYS" = 1 ]; then
    said=$("$PY" -I "$ROOT/tools/keys.py" add "$APP/keys.json" "$ROOT/keys.json" --write) || say "$said. Add the section \"layout:$NAME\" of $ROOT/keys.json by hand."
  fi
  say "Installed."
  [ ! -d "$BACKUP" ] || say "What was replaced is in $BACKUP"
else say "The files were already installed."; fi

if [ "$BUILD" = 1 ]; then
  (cd "$ROOT" && HERDR_APP_HOME="$APP" uv run --with fonttools python tools/build-fonts.py --out "$APP/fonts") ||
    say "Fonts: not built (the reason is above). The layout works without them, in Herdr's own font."
fi

# ---- whether the mods load
STATUS=0
if command -v herdr-app >/dev/null 2>&1; then
  for m in $MODS; do herdr-app check "$APP/$m" || { STATUS=1; say "herdr-app check failed for $m"; }; done
fi
[ "$STATUS" = 0 ] || exit 1
say "Next: restart Herdr if fonts were built (they load when it starts), then switch to the layout:"
say "  herdr-app do layout.switch '{\"name\":\"$NAME\"}'"
