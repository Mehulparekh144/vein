#!/bin/sh
# Downloads the pinned CEF build to vendor/cef and checks its SHA-1.
set -eu
cd "$(dirname "$0")/.."
NAME='cef_binary_158.0.7+g8900448+chromium-158.0.8127.108_macosarm64_minimal'
SHA=065a3f6ef3b792f634a000043e66904435a40b9f
[ -f vendor/cef/.sha ] && [ "$(cat vendor/cef/.sha)" = "$SHA" ] && exit 0
rm -rf vendor/cef && mkdir -p vendor/cef
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
curl -fsSL -o "$T/cef.tar.bz2" "https://cef-builds.spotifycdn.com/$(printf %s "$NAME" | sed 's/+/%2B/g').tar.bz2"
echo "$SHA  $T/cef.tar.bz2" | shasum -a 1 -c - >/dev/null
tar -xjf "$T/cef.tar.bz2" -C vendor/cef --strip-components 1
echo "$SHA" > vendor/cef/.sha
