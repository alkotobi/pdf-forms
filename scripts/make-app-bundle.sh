#!/usr/bin/env bash
# Build a self-contained macOS .app bundle from bin/pdf-forms.
# The nativeView dylib is copied into Contents/Frameworks and the executable is
# repointed at it, so the bundle does not depend on the source checkout.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="${APP_NAME:-PDF Forms}"
EXECUTABLE="${EXECUTABLE:-pdf-forms}"
APP_BUNDLE="${APP_BUNDLE:-$ROOT/dist/$APP_NAME.app}"
if [[ "$APP_BUNDLE" != /* ]]; then
  APP_BUNDLE="$ROOT/$APP_BUNDLE"
fi
BIN="${BIN:-$ROOT/bin/$EXECUTABLE}"
NV_LIB_DIR="${NV_LIB_DIR:-$ROOT/../nativeView/build-go-shared}"
NV_DYLIB="${NV_DYLIB:-$NV_LIB_DIR/libnativeview.dylib}"
BUNDLE_ID="${BUNDLE_ID:-com.groupmerhab.pdf-forms}"
CODESIGN_ID="${CODESIGN_ID:--}"
ICON="${ICON:-$ROOT/AppIcon.icns}"

VERSION="${APP_VERSION:-${VERSION:-}}"
if [[ -z "$VERSION" ]]; then
  VERSION="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$ROOT/web/package.json" | head -n1)"
fi
VERSION="${VERSION:-0.1.0}"
BUILD="${APP_BUILD:-1}"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "make-app-bundle: macOS only" >&2
  exit 1
fi
for file in "$BIN" "$NV_DYLIB"; do
  if [[ ! -f "$file" ]]; then
    echo "make-app-bundle: missing $file" >&2
    echo "run make build first and build nativeView (see docs/TESTING.md)" >&2
    exit 1
  fi
done

MIN_MACOS="${MIN_MACOS:-$(otool -l "$BIN" | awk '
  /LC_BUILD_VERSION/ { build = 1 }
  build && /minos/ { print $2; exit }
')}"
MIN_MACOS="${MIN_MACOS:-11.0}"

MACOS_DIR="$APP_BUNDLE/Contents/MacOS"
FRAMEWORKS_DIR="$APP_BUNDLE/Contents/Frameworks"
RESOURCES_DIR="$APP_BUNDLE/Contents/Resources"
EMBEDDED_DYLIB="$FRAMEWORKS_DIR/libnativeview.dylib"
INSTALL_NAME="@executable_path/../Frameworks/libnativeview.dylib"

rm -rf "$APP_BUNDLE"
mkdir -p "$MACOS_DIR" "$FRAMEWORKS_DIR" "$RESOURCES_DIR"

install -m 0755 "$BIN" "$MACOS_DIR/$EXECUTABLE"
install -m 0755 "$NV_DYLIB" "$EMBEDDED_DYLIB"
if [[ -f "$ICON" ]]; then
  install -m 0644 "$ICON" "$RESOURCES_DIR/AppIcon.icns"
else
  echo "make-app-bundle: warning: icon not found at $ICON" >&2
fi

install_name_tool -change "@rpath/libnativeview.dylib" "$INSTALL_NAME" "$MACOS_DIR/$EXECUTABLE"
install_name_tool -id "$INSTALL_NAME" "$EMBEDDED_DYLIB"

# Drop build-tree rpaths; the embedded dylib is addressed by @executable_path.
while IFS= read -r rpath; do
  [[ -n "$rpath" ]] || continue
  install_name_tool -delete_rpath "$rpath" "$MACOS_DIR/$EXECUTABLE"
done < <(otool -l "$MACOS_DIR/$EXECUTABLE" | awk '
  /LC_RPATH/ {
    getline; getline;
    sub(/^[[:space:]]*path /, "");
    sub(/ \(offset [0-9]+\)$/, "");
    print
  }
')

sed \
  -e "s|__APP_NAME__|$APP_NAME|g" \
  -e "s|__EXECUTABLE__|$EXECUTABLE|g" \
  -e "s|__BUNDLE_ID__|$BUNDLE_ID|g" \
  -e "s|__VERSION__|$VERSION|g" \
  -e "s|__BUILD__|$BUILD|g" \
  -e "s|__MIN_MACOS__|$MIN_MACOS|g" \
  "$ROOT/packaging/Info.plist.in" > "$APP_BUNDLE/Contents/Info.plist"
printf 'APPL????' > "$APP_BUNDLE/Contents/PkgInfo"
plutil -lint "$APP_BUNDLE/Contents/Info.plist" >/dev/null

if [[ -n "$CODESIGN_ID" ]]; then
  codesign --force --sign "$CODESIGN_ID" "$EMBEDDED_DYLIB" >/dev/null
  codesign --force --sign "$CODESIGN_ID" "$MACOS_DIR/$EXECUTABLE" >/dev/null
  codesign --force --sign "$CODESIGN_ID" "$APP_BUNDLE" >/dev/null
  codesign --verify --deep --strict "$APP_BUNDLE"
fi

check_deps() {
  local file="$1"
  local dep
  while IFS= read -r dep; do
    case "$dep" in
      "$INSTALL_NAME"|/System/Library/*|/usr/lib/*|/Library/Apple/System/*) ;;
      *)
        echo "make-app-bundle: unexpected dependency in $file: $dep" >&2
        exit 1
        ;;
    esac
  done < <(otool -L "$file" | tail -n +2 | awk '{print $1}')
}

check_deps "$MACOS_DIR/$EXECUTABLE"
check_deps "$EMBEDDED_DYLIB"
if otool -l "$MACOS_DIR/$EXECUTABLE" | grep -q LC_RPATH; then
  echo "make-app-bundle: executable still contains an rpath" >&2
  exit 1
fi

echo "built $APP_BUNDLE"
