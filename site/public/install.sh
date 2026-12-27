#!/bin/sh
# vesselops.dev installer: fetches a published Linux release, verifies SHA-256, installs the binary.
set -eu

BASE="${VESSEL_DOWNLOAD_BASE:-https://github.com/dvaJi/vessel/releases/latest/download}"

if ! command -v curl >/dev/null 2>&1; then
  echo "vessel install: curl is required" >&2
  exit 1
fi

os="$(uname -s 2>/dev/null || echo unknown)"
if [ "$os" != "Linux" ]; then
  echo "vessel install: prebuilt releases are Linux only (x86-64 and arm64). This host reports '$os'." >&2
  echo "vessel install: build from source with Blood 0.0.23 instead: https://github.com/dvaJi/vessel" >&2
  exit 1
fi

machine="$(uname -m)"
case "$machine" in
  x86_64|amd64) arch="x64" ;;
  aarch64|arm64) arch="arm64" ;;
  *)
    echo "vessel install: unsupported architecture '$machine' (expected x86_64 or arm64)" >&2
    exit 1
    ;;
esac

tmp="$(mktemp -d "${TMPDIR:-/tmp}/vessel-install.XXXXXX")"
cleanup() { rm -rf "$tmp"; }
trap cleanup EXIT INT TERM

archive="vessel-linux-${arch}.tar.gz"
curl -fsSL "$BASE/$archive" -o "$tmp/$archive"
curl -fsSL "$BASE/SHA256SUMS.txt" -o "$tmp/SHA256SUMS.txt"

expected="$(awk -v f="$archive" '{ gsub(/\r$/, "", $2); sub(/^\*/, "", $2); if ($2 == f) { print $1; exit } }' "$tmp/SHA256SUMS.txt")"
if [ -z "$expected" ]; then
  echo "vessel install: $archive is missing from SHA256SUMS.txt" >&2
  exit 1
fi

if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "$tmp/$archive" | awk '{print $1}')"
elif command -v shasum >/dev/null 2>&1; then
  actual="$(shasum -a 256 "$tmp/$archive" | awk '{print $1}')"
else
  echo "vessel install: need sha256sum or shasum to verify the download" >&2
  exit 1
fi

if [ "$actual" != "$expected" ]; then
  echo "vessel install: checksum mismatch for $archive" >&2
  echo "  expected $expected" >&2
  echo "  actual   $actual" >&2
  exit 1
fi

tar -xzf "$tmp/$archive" -C "$tmp"
bin="$tmp/vessel-linux-$arch"
if [ ! -f "$bin" ]; then
  echo "vessel install: archive did not contain vessel-linux-$arch" >&2
  exit 1
fi

if [ -n "${INSTALL_DIR:-}" ]; then
  dir="$INSTALL_DIR"
elif [ -d /usr/local/bin ] && [ -w /usr/local/bin ]; then
  dir="/usr/local/bin"
else
  dir="$HOME/.local/bin"
fi

mkdir -p "$dir"
if ! install -m 0755 "$bin" "$dir/vessel" 2>/dev/null; then
  cp "$bin" "$dir/vessel"
  chmod 0755 "$dir/vessel"
fi

echo "installed vessel -> $dir/vessel"
echo "  sha256 $actual"
case ":$PATH:" in
  *":$dir:"*) ;;
  *) echo "  note: $dir is not on PATH; add it to your shell profile." ;;
esac
# Older releases have no `setup`, and the services need the binary in /usr/local/bin.
if [ "$dir" = /usr/local/bin ] && [ ! -e /etc/systemd/system/vessel.service ] && "$dir/vessel" help 2>/dev/null | grep -q '^  setup '; then
  echo "next: sudo vessel setup"
fi
