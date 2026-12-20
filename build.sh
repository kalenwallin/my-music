#!/bin/bash
set -e
cd "$(dirname "$0")"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
a=mobile/android/app/src/main/assets
if [ ! -e mobile/secret.ts ]; then echo "export default '$(openssl rand -hex 28)'" >mobile/secret.ts; fi
touch web/.env.local
if ! grep -q '^TOKEN=.' web/.env.local; then printf '\nTOKEN=%s\n' "$(openssl rand -hex 32)" >>web/.env.local; fi
sed -n 's/^MAC_IP=//p' web/.env.local > "$a/pairedMac.key"
if [ ! -f mobile/android/app/debug.keystore ]; then
  keytool -genkeypair -keystore mobile/android/app/debug.keystore -storepass android -keypass android -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
fi
printf %s "$(cut -d\' -f2 mobile/secret.ts)" >$a/localKey.key
printf %s "$(sed -n 's/^TOKEN=//p' web/.env.local)" >$a/remoteKey.key
(cd web/cutter && bun bundle.mjs)
bun build web/src/phone.tsx --outfile=$a/player.js --minify --target=browser --define process.env.NODE_ENV='"production"'
cp web/src/styles.css $a/player.css
cd mobile/android
NODE_ENV=production ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -Pandroid.enableMinifyInReleaseBuilds=false
