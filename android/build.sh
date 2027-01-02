#!/usr/bin/env bash
# Builds android/build/baird-calendar.apk without Gradle, with the page from npm run build in it.
# On Ubuntu: apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java
set -euo pipefail
cd "$(dirname "$0")"

ANDROID_JAR="${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}"
KEYSTORE="${KEYSTORE:-$HOME/.baird-calendar.keystore}"
rm -rf ./build
mkdir -p build/classes build/assets
(cd .. && npm run build)
cp -R ../dist build/assets/page

javac -nowarn -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -d build/classes \
  src/com/baird/calendar/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -A build/assets -I "$ANDROID_JAR" -F build/unsigned.apk
(cd build && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/unsigned.apk build/baird-calendar.apk

# Android only updates an installed app that is signed with the same key, so keep this file.
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
    -alias calendar -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Baird Calendar"
fi
apksigner sign --ks "$KEYSTORE" --ks-pass pass:android build/baird-calendar.apk
echo "Built android/build/baird-calendar.apk"
