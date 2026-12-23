# What tools/install.sh and tools/uninstall.sh share. Read by them (`.`), not run. POSIX sh: macOS's /bin/sh.
# Paths that are removed or written are spelled ${APP:?}/${f:?}: an empty variable stops the script there.

NAME=Herdr98_retro
ROOT=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd -P) || exit 1

# The only things either script writes or removes in Herdr's home, beside the keys.json section, the record below
# and the backup folder.
FILES="layouts/$NAME.json layouts/$NAME.png themes/$NAME.json"
MODS="mods/herdr-desk mods/herdr-tools"
# shellcheck disable=SC2034 # the two scripts use it
FONTS="Herdr98Sans-Regular.ttf Herdr98Sans-Bold.ttf Herdr98VGA-Regular.ttf"

say() { printf '%s\n' "$*"; }
stop() { printf '%s: %s\n' "$(basename "$0")" "$*" >&2; exit 1; }
# Herdr loads a mod again when one of its files changes: a layout on screen would run on half of them meanwhile.
leave_first() { say "If $NAME is the layout on screen, switch to another one first: herdr-app do layout.switch '{\"name\":\"main\"}'"; }

# Herdr's home, as Herdr itself finds it: HERDR_APP_HOME, else herdr-app under XDG_CONFIG_HOME or ~/.config.
find_home() {
  APP=${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}
  [ -d "$APP" ] || stop "there is no Herdr home at $APP. Start Herdr Desktop once, then run this again (another place: HERDR_APP_HOME)."
  APP=$(CDPATH='' cd -- "$APP" && pwd -P) || exit 1
  [ "$APP" != / ] || stop "/ is not a Herdr home"
  case "$APP/" in "$ROOT"/*) stop "$APP is inside this repository" ;; esac
  # What was installed: a line "checksum size path" for each file, so an update can remove what the repository
  # dropped and neither script takes a file of the person's for one of its own.
  RECORD="$APP/$NAME.installed"
  stamp="$APP/backups/$NAME-$(date +%Y%m%d-%H%M%S)"
  BACKUP=$stamp n=1
  while [ -e "$BACKUP" ]; do n=$((n + 1)); BACKUP="$stamp.$n"; done
}

# A link would send the writes, or the removals, somewhere else: into a clone of this repository, or dotfiles.
no_links() {
  for t in $FILES $MODS; do
    [ ! -L "$APP/$t" ] || stop "$APP/$t is a symbolic link. Nothing was changed: remove the link first, or keep using what it points to."
    # shellcheck disable=SC3013 # -ef, the same file: macOS's sh and dash have it
    [ ! "$APP/$t" -ef "$ROOT/$t" ] || stop "a folder above $APP/$t is a link into this repository. Nothing was changed: remove the link first."
  done
  links=$(for m in $MODS; do [ ! -d "$APP/$m" ] || find "$APP/$m" -type l ! -path '*/usage/local.json'; done) # that one is the person's
  [ -z "$links" ] || stop "there are symbolic links in the installed mods. Nothing was changed: $links"
}

# The names of other layouts in Herdr's home that show these mods: what is done to the mods is done to them too.
other_layouts() {
  for l in "$APP"/layouts/*.json; do
    [ -f "$l" ] && [ "$(basename "$l")" != "$NAME.json" ] && grep -Eq '"mod" *: *"herdr-(desk|tools)"' "$l" && basename "$l" .json
  done
}

# "checksum size" of a file; the same on macOS and Linux.
sum() { cksum < "$1" | awk '{ print $1, $2 }'; }
# "checksum size" the record holds for a path, or nothing.
recorded() {
  [ ! -f "$RECORD" ] || awk -v p="$1" '{ s = $1 " " $2; if (substr($0, length(s) + 2) == p) { print s; exit } }' "$RECORD"
}

# Moves or copies a file of Herdr's home into the backup folder, under the path it has.
backup() { # mv|cp path
  mkdir -p "${BACKUP:?}/$(dirname "$2")" || exit 1
  if [ "$1" = mv ]; then mv "${APP:?}/${2:?}" "$BACKUP/$2"; else cp -p "${APP:?}/${2:?}" "$BACKUP/$2"; fi || exit 1
}

# python3 for keys.json, or nothing. On a Mac without the Command Line Tools /usr/bin/python3 is a stand-in that
# opens an install dialog: asked for only once xcode-select says the tools are there.
find_python() {
  PY=$(command -v python3) || PY=
  if [ "$(uname -s)" = Darwin ] && [ "$PY" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then PY=; fi
}

ask() { # question: true on y or yes; false on anything else, and when there is nobody to ask
  [ "$YES" = 1 ] && return 0
  [ -t 0 ] || [ -n "${HERDR98_ASK_STDIN:-}" ] || return 1
  printf '%s [y/N] ' "$1"
  read -r a || a=
  case $a in y|Y|yes|Yes|YES) return 0 ;; *) return 1 ;; esac
}
