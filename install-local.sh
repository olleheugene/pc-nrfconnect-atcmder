#!/bin/sh
# Installs the packed app into nRF Connect for Desktop as a local app.
# Usage: ./install-local.sh [path/to/pc-nrfconnect-atcmder-x.y.z.tgz]
set -eu
cd "$(dirname "$0")"
TGZ="${1:-$(ls -t pc-nrfconnect-atcmder-*.tgz 2>/dev/null | head -1)}"
[ -f "$TGZ" ] || { echo "No .tgz found. Run: npm run package" >&2; exit 1; }
DEST="$HOME/.nrfconnect-apps/local/pc-nrfconnect-atcmder"
rm -rf "$DEST"
mkdir -p "$DEST"
tar -xzf "$TGZ" -C "$DEST" --strip-components=1
echo "Installed $TGZ -> $DEST"
echo "Restart nRF Connect for Desktop; ATCMDer appears under Local apps."
