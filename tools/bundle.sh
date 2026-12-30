#!/bin/sh
# Builds build/Vein.app: the Blood program, the CEF framework and the five helper apps.
# `bundle.sh release` makes the copy for other people, and `bundle.sh install` the one for this Mac. macOS can use both for web links. A test copy must not do that:
# macOS remembers each copy that it has seen, and then a link can open the wrong one.
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.blood/bin:$PATH"
tools/fetch-cef.sh
APP=build/Vein.app; C=$APP/Contents; F=$C/Frameworks
FW='Chromium Embedded Framework.framework'
VERSION=$(sed -n 's/^ *version: "\(.*\)"$/\1/p' package.blood)
rm -rf "$APP" && mkdir -p "$C/MacOS" "$F" "$C/Resources"
# A new Mac does not have the packages of package.lock yet.
blood pkg fetch >/dev/null
blood --frozen build --release vein.main -o ./build/vein-bin
mv build/vein-bin "$C/MacOS/Vein"
cp -R assets/Vein.icns assets/mark.rgba assets/block.txt assets/icons assets/helper assets/player assets/vein-tabs.js assets/pointer.js "$C/Resources/"
cp vendor/cef/CREDITS.html "$C/Resources/Licenses.html"
cp vendor/cef/LICENSE.txt "$C/Resources/CEF-license.txt"
cp -Rc "vendor/cef/Release/$FW" "$F/"
# Vein is in English, and each Mac with Apple silicon has a graphics chip. The other languages and the software renderer are 68 MB.
find "$F/$FW" \( -name '*.lproj' ! -name en.lproj -o -name '*swiftshader*' \) -prune -exec rm -r {} +
clang -O2 -DCEF_API_VERSION=15800 -Ivendor/cef native/helper.c -o build/helper

plist() { # path, name, identifier, extra keys
    cat > "$1" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>$2</string>
<key>CFBundleName</key><string>$2</string>
<key>CFBundleIdentifier</key><string>$3</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>$VERSION</string>
<key>CFBundleShortVersionString</key><string>$VERSION</string>
<key>LSMinimumSystemVersion</key><string>15.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSEnvironment</key><dict><key>MallocNanoZone</key><string>0</string></dict>
$4
</dict></plist>
P
}
# With the hardened runtime, macOS stops other programs of the user that put code in Vein.
sign() { codesign --force -o runtime --entitlements tools/vein.entitlements -s "$ID" "$1" 2>/dev/null; }
# macOS ties the key of the cookies to the signature. Without a certificate of Apple ("-"), each build is a new program, and macOS asks for the key again.
ID=
[ "${1:-}" ] && ID=$(security find-identity -v -p codesigning | sed -nE 's/.* ([0-9A-F]{40}) "(Apple Development|Developer ID Application):.*/\1/p' | head -1)
ID=${ID:--}
links=
[ "${1:-}" ] && links='<key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>Web address</string>
<key>CFBundleURLSchemes</key><array><string>http</string><string>https</string></array></dict></array>
<key>CFBundleDocumentTypes</key><array><dict><key>CFBundleTypeName</key><string>Web page</string><key>CFBundleTypeRole</key><string>Viewer</string>
<key>LSHandlerRank</key><string>Alternate</string><key>LSItemContentTypes</key><array><string>public.html</string><string>public.xhtml</string></array></dict></array>'
plist "$C/Info.plist" Vein dev.vein.browser "<key>NSPrincipalClass</key><string>VeinApp</string><key>CFBundleIconFile</key><string>Vein</string>
<key>CFBundleDisplayName</key><string>Vein</string>
<key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
<key>NSHumanReadableCopyright</key><string>© 2026 Mehul Parekh</string>
<key>NSSupportsAutomaticGraphicsSwitching</key><true/>$links"
for kind in '' ' (GPU)' ' (Renderer)' ' (Plugin)' ' (Alerts)'; do
    H="$F/Vein Helper$kind.app/Contents"
    id=dev.vein.browser.helper$(printf %s "$kind" | tr -d ' ()' | tr A-Z a-z | sed 's/^./.&/')
    mkdir -p "$H/MacOS"
    cp build/helper "$H/MacOS/Vein Helper$kind"
    plist "$H/Info.plist" "Vein Helper$kind" "$id" '<key>LSUIElement</key><true/>'
    sign "$F/Vein Helper$kind.app"
done
codesign --force -s "$ID" "$F/$FW" 2>/dev/null
# macOS shows these texts when Vein needs the thing for the first time. Without the text, macOS kills Vein.
use() { plutil -insert "NS$1UsageDescription" -string "$2" "$C/Info.plist"; }
use Camera 'A page that you allowed wants to use the camera.'
use Microphone 'A page that you allowed wants to use the microphone.'
use Location 'A page that you allowed wants to know where you are.'
use LocationWhenInUse 'A page that you allowed wants to know where you are.'
use BluetoothAlways 'Vein uses Bluetooth to find the phone or tablet that has your passkey.'
use DownloadsFolder 'Vein saves your downloads in this folder.'
# The command "Update Vein" needs this folder. Its path contains the name of the user, so it is not in the copy for other people.
[ "${1:-}" = release ] || plutil -insert VeinSource -string "$PWD" "$C/Info.plist"
# Only a test copy listens to the tests and to arguments.
[ "${1:-}" ] || plutil -insert VeinTest -bool true "$C/Info.plist"
sign "$APP"
codesign --verify --deep "$APP"
echo "built $APP"
