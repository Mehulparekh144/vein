#!/bin/sh
# Puts the newest stable Chromium in Vein, tests it, and installs Vein in /Applications.
# `update.sh beta` takes a beta too: a stable build of CEF can be weeks behind the security fixes of Chrome.
# After an error, the pinned Chromium and the installed Vein stay as they are. The old Vein goes to build/Vein.old.
set -eu
cd "$(dirname "$0")/.."
APPS=${VEIN_APPS:-/Applications}
export CEF_HOST="${CEF_HOST:-https://cef-builds.spotifycdn.com}"
CHROME_LIST="https://versionhistory.googleapis.com/v1/chrome/platforms/mac_arm64/channels/stable/versions/all/releases?filter=endtime=none&order_by=fraction%20desc&pageSize=1"
APP=$APPS/Vein.app; NEW=$APPS/.Vein.new
mkdir -p build
cp tools/cef.pin build/cef.pin.old
done=
trap '[ "$done" ] || { cp build/cef.pin.old tools/cef.pin; echo "The update stopped. The installed Vein did not change."; }' EXIT

tools/fetch-cef.sh
clang -fobjc-arc -Ivendor/cef -framework Foundation tools/newest.m -o build/newest
curl -fsSL --proto-redir =https --compressed -o build/cef.json "$CEF_HOST/index.json"
NAME=$(build/newest "${1:-stable}" < build/cef.json)
if [ "$NAME" ]; then
    SHA=$(curl -fsSL --proto-redir =https "$CEF_HOST/$(printf %s "$NAME" | sed 's/+/%2B/g').sha256")
    echo "$NAME $SHA" > tools/cef.pin
else
    echo "There is no newer build of Chromium for Vein. This installs the Vein of this folder."
fi
# Chrome gets its security fixes first. The user must know when Vein cannot have them.
CHROME=$(curl -fsS "$CHROME_LIST" | sed -n 's/.*"version": "\([0-9.]*\)".*/\1/p' | head -1) || CHROME=
echo "Vein gets Chromium $(sed 's/.*chromium-\([0-9.]*\)_.*/\1/' tools/cef.pin). Google Chrome has ${CHROME:-an unknown version}."
tools/bundle.sh
echo "Testing"
node tests/e2e.mjs
tools/bundle.sh install

# A page of a running Vein starts its helper from this folder, so the app must not change below it.
running() { pgrep -f "^$APP/Contents/MacOS/Vein" >/dev/null; }
was=
if running; then
    was=1
    echo "Vein is ready. Quit the open Vein with cmd+q to install it. Your tabs stay."
    while running; do sleep 1; done
fi
rm -rf "$NEW" build/Vein.old
# macOS reads compressed files as usual, and the app needs half of the disk.
ditto --hfsCompression build/Vein.app "$NEW"
# macOS remembers each app that can open web links, so no second copy stays in build/.
rm -r build/Vein.app
if [ -d "$APP" ]; then mv "$APP" build/Vein.old; fi
mv "$NEW" "$APP" || { mv build/Vein.old "$APP"; exit 1; }
done=1
echo "Installed $APP. The old one is build/Vein.old."
if [ "$NAME" ]; then git commit -qm "Update to $NAME" -- tools/cef.pin || echo "Commit tools/cef.pin yourself."; fi
if [ "$was" ] && [ "$APPS" = /Applications ]; then open "$APP"; fi
