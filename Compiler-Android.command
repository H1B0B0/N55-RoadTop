#!/bin/sh
# Lance uniquement la construction locale de l’APK de test.
set -eu
cd "$(dirname "$0")"
sh android/build.sh
apk="android/app/build/outputs/apk/debug/app-debug.apk"
test -s "$apk"
printf 'APK prêt dans %s/%s\n' "$PWD" "$apk"
if [ "$(uname -s)" = Darwin ]; then open -R "$apk"; fi
