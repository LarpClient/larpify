#!/bin/bash
# Builds Larpify (Blood edition) for Android. Needs Blood 0.0.28 on PATH, a JDK,
# ANDROID_HOME (platform 36, build-tools 36.0.0) and ANDROID_NDK_HOME.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bn="$here/.build/blood-native"
rm -rf "$bn"
git clone -q https://github.com/erkamyaman/blood-native "$bn"
git -C "$bn" checkout -q 109fae20e2650178259e7d8692cf03bd42126d8d
host="$bn/standalone/android"
cp "$here/android/Player.java" "$host/src/dev/bloodnative/tour/"
sed -i 's|case "widget.set": case "widget.clear":|case "player.play": case "player.pause": case "player.resume": case "player.seek": case "player.status":\n                    engine.reply(token,true,200,Player.handle(method,args)); return;\n                &|' "$host/src/dev/bloodnative/tour/MainActivity.java"
grep -q 'Player.handle' "$host/src/dev/bloodnative/tour/MainActivity.java"
sed -i 's/android:label="Blood Tour"/android:label="Larpify"/' "$host/AndroidManifest.xml"
app="$bn/larpify-app"
mkdir -p "$app"
cp -R "$here/src" "$here/plasma.name" "$here/plasma.json" "$app/"
"$bn/standalone/plasma" build android "$app"
cp "$bn/.build/android/Tour.apk" "$here/.build/Larpify-blood.apk"
echo "$here/.build/Larpify-blood.apk"
