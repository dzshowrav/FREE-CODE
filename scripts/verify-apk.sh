#!/usr/bin/env bash
set -euo pipefail

APK="${1:-}"
if [ -z "$APK" ] || [ ! -f "$APK" ]; then
  echo "Usage: $0 <path-to-apk>"
  exit 1
fi

SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK_DIR" ] || [ ! -d "$SDK_DIR/build-tools" ]; then
  echo "ERROR: ANDROID_HOME/ANDROID_SDK_ROOT build-tools not found"
  exit 1
fi

BT_DIR=$(ls -1d "$SDK_DIR"/build-tools/* | sort -V | tail -n 1)
echo "Inspecting $APK with $BT_DIR"

BADGING=$("$BT_DIR/aapt2" dump badging "$APK")
echo "$BADGING" | grep -E "^(package:|minSdkVersion:|targetSdkVersion:|uses-permission:)" || true
echo "$BADGING" | grep -q "package: name='dev.freecode.app'"
echo "$BADGING" | grep -q "minSdkVersion:'26'"
echo "$BADGING" | grep -q "targetSdkVersion:'28'"

MANIFEST=$("$BT_DIR/aapt2" dump xmltree --file AndroidManifest.xml "$APK")
echo "$MANIFEST" | grep -E "package=|sharedUserId|permission|provider|authorities" | head -n 40 || true
if echo "$MANIFEST" | grep -E "sharedUserId|com\.termux|com\.anthropic\.claude"; then
  echo "ERROR: Conflicting manifest identifier or permission found!"
  exit 1
fi

"$BT_DIR/apksigner" verify --print-certs "$APK"
