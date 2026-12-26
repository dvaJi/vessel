#!/bin/sh
# Compile harbor.blood and the control plane's own policy.blood to ../public/wasm/harbor.wasm.
# Needs Blood 0.0.23 and wasm-ld (LLVM lld) on PATH. Records source and output hashes in
# harbor.lock, which `bun test` checks, so a policy change cannot leave the page behind.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$here/../..
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp "$here/harbor.blood" "$here/package.blood" "$root/policy.blood" "$stage/"
(
  cd "$stage"
  blood check
  blood build vessel.site.harbor.root --target wasm32-unknown-unknown --emit cdylib -o harbor.wasm
)
cp "$stage/harbor.wasm" "$here/../public/wasm/harbor.wasm"
chmod 644 "$here/../public/wasm/harbor.wasm"
cd "$root"
sha256sum policy.blood site/harbor/harbor.blood site/public/wasm/harbor.wasm | sed "s/ \*/  /" > "$here/harbor.lock"
