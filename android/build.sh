#!/bin/sh
# macOS / Linux. Build a debug APK from the local sources and bundled HTML.
set -eu
cd "$(dirname "$0")"
if [ ! -f app/src/main/assets/N55.html ]; then
  echo "Le fichier autonome app/src/main/assets/N55.html est nécessaire." >&2
  exit 1
fi
studio_java="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
if [ -z "${JAVA_HOME:-}" ] && [ -x "$studio_java/bin/java" ]; then
  export JAVA_HOME="$studio_java"
fi
if [ -z "${ANDROID_HOME:-}" ]; then
  for sdk in "$HOME/Library/Android/sdk" "$HOME/Android/Sdk"; do
    if [ -f "$sdk/platforms/android-36/android.jar" ]; then
      export ANDROID_HOME="$sdk"
      break
    fi
  done
fi
if [ ! -f local.properties ] && [ ! -f "${ANDROID_HOME:-/nonexistent}/platforms/android-36/android.jar" ]; then
  echo "Installe la plateforme Android 36 dans Android Studio, puis vérifie ANDROID_HOME." >&2
  exit 1
fi
if [ -f ./gradlew ]; then
  exec sh ./gradlew :app:assembleDebug
fi
if command -v gradle >/dev/null 2>&1 && gradle --version | grep -q '^Gradle 8\.13$'; then
  exec gradle :app:assembleDebug
fi
# No wrapper binary is bundled. Obtain Gradle only on the developer's build machine.
# Official checksum published at https://gradle.org/release-checksums/
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
echo "Téléchargement de Gradle 8.13 pour cette compilation…"
curl --fail --location --proto '=https' --proto-redir '=https' \
   --output "$work/gradle.zip" https://services.gradle.org/distributions/gradle-8.13-bin.zip
expected=20f1b1176237254a6fc204d8434196fa11a4cfb387567519c61556e8710aed78
if command -v shasum >/dev/null 2>&1; then
  actual=$(shasum -a 256 "$work/gradle.zip" | cut -d ' ' -f1)
else
  actual=$(sha256sum "$work/gradle.zip" | cut -d ' ' -f1)
fi
if [ "$actual" != "$expected" ]; then
  echo "Empreinte de la distribution Gradle incorrecte. Arrêt." >&2
  exit 1
fi
unzip -q "$work/gradle.zip" -d "$work"
"$work/gradle-8.13/bin/gradle" --no-daemon :app:assembleDebug
