#!/bin/sh
# Takes Herdr98_retro out of Herdr's home again:
#   tools/uninstall.sh             shows what would go, asks, then does it
#   tools/uninstall.sh --dry-run   only shows it
#   tools/uninstall.sh --yes       does it without asking
# It removes the files tools/install.sh recorded, the fonts it built and this layout's section of keys.json. A file
# you changed since goes to <home>/backups/ instead, and files of your own in the mods' folders stay. Your notes,
# the usage history and Herdr's shared state are left alone; at the end it says where they are.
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
[ -f "$RECORD" ] || stop "$RECORD is not there, so what was installed is not known. If you copied the files by hand, run tools/install.sh once (it records them), then this again."

WORK=$(mktemp -d) || exit 1
trap 'rm -rf -- "${WORK:?}"' EXIT
trap 'exit 1' HUP INT TERM
: > "$WORK/same"; : > "$WORK/edited"
# Only the layout's own paths are taken from the record.
while read -r c s f; do
  case $f in
    *..*) continue ;;
    "layouts/$NAME.json"|"layouts/$NAME.png"|"themes/$NAME.json"|mods/herdr-desk/*|mods/herdr-tools/*) ;;
    *) continue ;;
  esac
  [ -f "$APP/$f" ] || continue
  if [ "$(sum "$APP/$f")" = "$c $s" ]; then printf '%s\n' "$f" >> "$WORK/same"; else printf '%s\n' "$f" >> "$WORK/edited"; fi
done < "$RECORD"
count() { awk 'END { print NR }' "$WORK/$1"; }

say "Herdr's home: $APP"
say "Files: $(count same) removed, $(count edited) changed since they were installed and moved to the backup"
sed 's/^/    /' "$WORK/edited" | head -n 8
KEYS=0
if [ ! -f "$APP/keys.json" ]; then :
elif [ -z "$PY" ]; then say "keys.json: python3 is not here to edit it. Take out the section \"layout:$NAME\" by hand."
elif said=$("$PY" -I "$ROOT/tools/keys.py" remove "$APP/keys.json" "$ROOT/keys.json"); then
  say "$said"
  case $said in "keys.json: take out "*) KEYS=1 ;; esac
else say "$said"; fi
: > "$WORK/fonts"
for f in $FONTS; do [ ! -f "$APP/fonts/$f" ] || printf '%s\n' "$f" >> "$WORK/fonts"; done
[ ! -s "$WORK/fonts" ] || say "Fonts: $(count fonts) removed (tools/build-fonts.py builds them again)"
others=$(other_layouts)
[ -z "$others" ] || say "note: these layouts use the same two mods and will not work without them: $(printf '%s' "$others" | tr '\n' ' ')"
say "If $NAME is the layout on screen, switch to another one first: herdr-app do layout.switch '{\"name\":\"main\"}'"

if [ "$DRY" = 1 ]; then say "Dry run: nothing was changed."; exit 0; fi
ask "Remove them?" || stop "nothing was changed (--yes goes on without asking)"

while IFS= read -r f; do backup mv "$f"; done < "$WORK/edited"
if [ "$KEYS" = 1 ]; then
  backup cp keys.json
  said=$("$PY" -I "$ROOT/tools/keys.py" remove "$APP/keys.json" "$ROOT/keys.json" --write) || say "$said. Take out the section \"layout:$NAME\" by hand."
fi
while IFS= read -r f; do rm -f -- "${APP:?}/${f:?}"; done < "$WORK/same"
while IFS= read -r f; do rm -f -- "${APP:?}/fonts/${f:?}"; done < "$WORK/fonts"
# Folders that are empty now, the deepest first; rmdir leaves one that still holds a file of yours.
for m in $MODS; do [ ! -d "$APP/$m" ] || find "$APP/$m" -depth -type d -exec rmdir {} \; 2>/dev/null; done
rm -f -- "${RECORD:?}"
say "Removed."
[ ! -d "$BACKUP" ] || say "In $BACKUP: keys.json as it was, and the files that had been changed"
for m in $MODS; do
  [ ! -d "$APP/$m" ] || { say "Files of yours that are still in $APP/$m:"; find "$APP/$m" -type f | sed 's/^/    /' | head -n 8; }
done
say "Left alone, yours to delete:"
say "  notes            ~/Desktop/docs/Notepad"
say "  usage history    ~/.config/agent-usage/history.json (usagebar's folder)"
say "  settings         $APP/data/herdr-desk and herdr-tools, and in $APP/shared.json the keys win98.*, desk98.*, desk-git.* and skillshare.*"
