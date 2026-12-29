#!/bin/sh
# Downloads the CEF build of tools/cef.pin to vendor/cef and checks its SHA-256.
set -eu
cd "$(dirname "$0")/.."
read -r NAME SHA < tools/cef.pin
[ -f vendor/cef/.sha ] && [ "$(cat vendor/cef/.sha)" = "$SHA" ] && exit 0
mkdir -p vendor
T=$(mktemp -d vendor/new.XXXXXX); trap 'rm -rf "$T"' EXIT
echo "Downloading $NAME"
curl -fsSL --proto-redir =https -o "$T/cef.tar" "${CEF_HOST:-https://cef-builds.spotifycdn.com}/$(printf %s "$NAME" | sed 's/+/%2B/g')"
echo "$SHA  $T/cef.tar" | shasum -a 256 -c - >/dev/null
mkdir "$T/cef"
tar -xf "$T/cef.tar" -C "$T/cef" --strip-components 1
echo "$SHA" > "$T/cef/.sha"
rm -rf vendor/cef
mv "$T/cef" vendor/cef
