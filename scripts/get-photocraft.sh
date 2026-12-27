#!/bin/sh
# Downloads the official browser build of PhotoCraft (MIT/Apache-2.0, github.com/storytold/photocraft)
# into frontend/public/photocraft. It is about 35 MB, so it is not kept in git. The version and
# checksum are pinned: a different file is refused.
set -eu
VERSION=0.24.6
SHA256=70021a1f6c209a2aed6f408faa65baafe6c84981c2ad9200513ebeefaa9348d8
cd "$(dirname "$0")/.."
DEST=frontend/public/photocraft
if [ "$(cat "$DEST/.version" 2>/dev/null || true)" = "$VERSION" ]; then echo "PhotoCraft $VERSION is already here."; exit 0; fi
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsSL -o "$TMP/web.zip" "https://github.com/storytold/photocraft/releases/download/v$VERSION/photocraft-web-$VERSION.zip"
echo "$SHA256  $TMP/web.zip" | { sha256sum -c - 2>/dev/null || shasum -a 256 -c -; }
mkdir "$TMP/out"; unzip -q "$TMP/web.zip" -d "$TMP/out"
SRC=$(dirname "$(find "$TMP/out" -name index.html | head -1)")
# The app's loader looks for this folder beside itself; the 0.24.6 release ships it one level up.
[ -d "$SRC/app/snippets" ] || cp -R "$SRC/snippets" "$SRC/app/snippets"
rm -rf "$DEST"; mkdir -p "$(dirname "$DEST")"; mv "$SRC" "$DEST"; echo "$VERSION" > "$DEST/.version"
echo "PhotoCraft $VERSION is ready in $DEST."
