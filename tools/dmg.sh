#!/bin/sh
# Makes build/Vein.dmg: the release app, a link to /Applications and the window layout. It opens no window.
set -eu
cd "$(dirname "$0")/.."
tools/bundle.sh release
clang -Wall -fobjc-arc -framework AppKit tools/dmg.m -o build/dmg
build/dmg picture build/dmg-1.png 1
build/dmg picture build/dmg-2.png 2
tiffutil -cathidpicheck build/dmg-1.png build/dmg-2.png -out build/dmg.tiff 2>/dev/null

SIZE=$(($(du -sm build/Vein.app | cut -f1) + 50))
# The layout keeps the path of this image, so the image is not in a folder with the user's name. Other accounts of this Mac cannot write in it.
T=$(mktemp -d /tmp/vein.XXXXXX)
hdiutil create -quiet -uid "$(id -u)" -mode 755 -size "${SIZE}m" -fs HFS+ -volname Vein "$T/Vein.dmg"
# Without a user in the image and `-owners on`, each account of this Mac can change the app before it is packed.
attach() { hdiutil attach -owners on -nobrowse -noautoopen "$@" | sed -n 's|.*\(/Volumes/.*\)|\1|p'; }
V=$(attach "$T/Vein.dmg")
trap 'hdiutil detach -quiet "$V" || true' EXIT
ditto build/Vein.app "$V/Vein.app"
ln -s /Applications "$V/Applications"
mkdir "$V/.background"
cp build/dmg.tiff "$V/.background/background.tiff"
cp assets/Vein.icns "$V/.VolumeIcon.icns"
build/dmg layout "$V"
hdiutil detach -quiet "$V"
hdiutil convert -quiet -ov "$T/Vein.dmg" -format ULMO -o build/Vein.dmg
rm "$T/Vein.dmg"
rmdir "$T"

# Checks the result as the user gets it.
hdiutil verify -quiet build/Vein.dmg
V=$(attach -readonly build/Vein.dmg)
codesign --verify --deep "$V/Vein.app"
diff -r build/Vein.app "$V/Vein.app"
[ "$(readlink "$V/Applications")" = /Applications ]
[ -s "$V/.DS_Store" ] && [ -s "$V/.background/background.tiff" ] && [ -s "$V/.VolumeIcon.icns" ]
if grep -qa "$(id -un)" "$V/.DS_Store"; then echo "the window layout contains the name of the user"; exit 1; fi
echo "built build/Vein.dmg ($(du -m build/Vein.dmg | cut -f1) MB)"
