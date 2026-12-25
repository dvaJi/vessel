#!/bin/sh
# Compile artery.blood to ../public/wasm/artery.wasm. Needs Blood 0.0.22 and wasm-ld (LLVM lld) on PATH.
# Records source and output hashes in artery.lock, which `bun test` checks.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp "$here/artery.blood" "$here/package.blood" "$stage/"
(
  cd "$stage"
  blood check
  blood build vessel.site.artery.root --target wasm32-unknown-unknown --emit cdylib -o artery.wasm
)
cp "$stage/artery.wasm" "$here/../public/wasm/artery.wasm"
chmod 644 "$here/../public/wasm/artery.wasm"
cd "$here/../.."
sha256sum site/artery/artery.blood site/public/wasm/artery.wasm | sed "s/ \*/  /" > "$here/artery.lock"
