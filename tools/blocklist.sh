#!/bin/sh
# Writes assets/block.txt from two filter lists: tools/blocklist.sh easylist.txt easyprivacy.txt
# Get them from https://easylist.to/easylist/easylist.txt and https://easylist.to/easylist/easyprivacy.txt
# It keeps only the rules for a whole host: ||host^ and ||host^$third-party. All other rules and the exceptions stay out.
set -eu
export LC_ALL=C
[ $# = 2 ] || { echo "usage: tools/blocklist.sh easylist.txt easyprivacy.txt" >&2; exit 1; }
out="$(dirname "$0")/../assets/block.txt"
hosts=$(cat "$1" "$2" | tr -d '\r' | sed -nE 's/^\|\|([a-z0-9][a-z0-9.-]*\.[a-z0-9-]+)\^(\$third-party)?$/\1/p' | sort -u)
[ "$(printf '%s\n' "$hosts" | wc -l)" -gt "${LEAST:-10000}" ] || { echo "too few hosts: are these the right files?" >&2; exit 1; }
{
    echo "# Hosts from EasyList and EasyPrivacy, https://easylist.to. Changed by tools/blocklist.sh: only the rules for a whole host."
    echo "# (c) The EasyList authors. License: GPL 3 or later, or CC BY-SA 3.0 or later. See https://easylist.to/pages/licence.html"
    sed -nE 's/^! (Version|Last modified): (.*)/# \1: \2/p' "$1" "$2" | tr -d '\r'
    printf '%s\n' "$hosts"
} > "$out"
wc "$out"
