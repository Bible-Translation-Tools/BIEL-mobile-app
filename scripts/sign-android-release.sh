#!/usr/bin/env bash
# Signs the release AAB and APK with the upload key and proves each one is signed by it.
#
#   sign-android-release.sh check
#   sign-android-release.sh sign <unsigned.aab> <unsigned.apk> <output path without extension>
#
# Reads ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS and
# ANDROID_KEY_PASSWORD from the environment, plus ANDROID_BUILD_TOOLS (a build-tools
# folder with zipalign and apksigner) for sign. Passwords go to the tools through
# environment variables, never as arguments. The keystore lives in a private temp
# folder that is deleted on exit.
set -euo pipefail

fail() {
  echo "::error::$1" >&2
  exit 1
}

lower_hex() { tr -d ':' | tr 'A-F' 'a-f'; }

umask 077
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/sign.XXXXXX")
trap 'rm -rf "$work"' EXIT
keystore="$work/upload.keystore"

printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$keystore" ||
  fail "keystore-base64 is not valid base64"
key_info=$(keytool -list -v -keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD \
  -alias "$ANDROID_KEY_ALIAS") ||
  fail "Could not open the keystore: check the keystore-base64, keystore-password and alias-name fields"
expected=$(awk '/SHA256:/{print $2; exit}' <<< "$key_info" | lower_hex)

case "${1:-}" in
  check)
    echo "Upload keystore opens; key SHA-256 $expected"
    ;;
  sign)
    [ $# -eq 4 ] || fail "usage: $0 sign <unsigned.aab> <unsigned.apk> <output path without extension>"
    aab_out="$4.aab"
    apk_out="$4.apk"

    cp "$2" "$aab_out"
    jarsigner -keystore "$keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD \
      -keypass:env ANDROID_KEY_PASSWORD "$aab_out" "$ANDROID_KEY_ALIAS" > /dev/null
    # Exactly one signer, and it is the upload key: catches a bundle Gradle already signed.
    aab_signers=$(keytool -printcert -jarfile "$aab_out" | awk '/SHA256:/{print $2}' | lower_hex | paste -sd ' ' -)
    [ "$aab_signers" = "$expected" ] ||
      fail "AAB is not signed by the upload key alone (expected $expected, got ${aab_signers:-none})"

    "$ANDROID_BUILD_TOOLS/zipalign" -p -f 4 "$3" "$work/aligned.apk"
    "$ANDROID_BUILD_TOOLS/apksigner" sign --ks "$keystore" --ks-key-alias "$ANDROID_KEY_ALIAS" \
      --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
      --v4-signing-enabled false --out "$apk_out" "$work/aligned.apk"
    apk_signer=$("$ANDROID_BUILD_TOOLS/apksigner" verify --print-certs "$apk_out" |
      awk '/certificate SHA-256 digest:/{print $NF; exit}')
    [ "$apk_signer" = "$expected" ] ||
      fail "APK is not signed by the upload key (expected $expected, got ${apk_signer:-none})"

    echo "Signed $aab_out and $apk_out with upload key SHA-256 $expected"
    ;;
  *)
    fail "usage: $0 check | sign <unsigned.aab> <unsigned.apk> <output path without extension>"
    ;;
esac
