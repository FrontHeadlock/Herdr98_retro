#!/bin/sh
# Runs every test of the repository (Node 22.12 or later, nothing to install):
#   tools/test.sh                                      all of them
#   tools/test.sh mods/herdr-tools/usage/watch.test.js  one file
# The usage panel's tests load the real mod as vm modules (tools/test-support/host-harness.js), which Node only
# does with --experimental-vm-modules.
cd "$(dirname "$0")/.." || exit 1
exec node --experimental-vm-modules --test "$@"
