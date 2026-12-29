#!/bin/sh
# Mac: double-click this file. Linux: run it. Nothing has to be installed first:
# what is missing is fetched into chomiii's own folder.
set -eu
cd "$(dirname "$0")"
tools="${CHOMIII_DATA_DIR:-$HOME/chomiii}/tools"

good() { "$1" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' 2>/dev/null; }
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1; }

node=$(command -v node || true)
if [ -z "$node" ] || ! good "$node"; then
  node="$tools/node/bin/node"
  if ! good "$node"; then
    echo "Getting Node.js, which chomiii runs on. This happens once."
    case "$(uname -s)" in Darwin) system=darwin ;; *) system=linux ;; esac
    case "$(uname -m)" in arm64|aarch64) chip=arm64 ;; *) chip=x64 ;; esac
    from=https://nodejs.org/dist/latest-v22.x
    line=$(curl -fsSL "$from/SHASUMS256.txt" | grep -- "-$system-$chip.tar.gz\$") || { echo "Could not reach nodejs.org. Check your internet connection and try again."; exit 1; }
    name=${line##* }
    mkdir -p "$tools"
    curl -fL --progress-bar "$from/$name" -o "$tools/$name"
    [ "$(sum "$tools/$name")" = "${line%% *}" ] || { rm "$tools/$name"; echo "The download was damaged. Start chomiii again."; exit 1; }
    mkdir -p "$tools/node"
    tar -xzf "$tools/$name" -C "$tools/node" --strip-components 1
    rm "$tools/$name"
  fi
fi
exec "$node" tools/launcher/prepare.mjs
