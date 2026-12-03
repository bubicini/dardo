#!/usr/bin/env bash
set -euo pipefail
umask 077
destination=${1:?Pass a writable toolchain directory}
[[ "$(uname -s)/$(uname -m)" == Linux/x86_64 ]]
mkdir -p "$destination/bin"
cd "$destination"
destination=$PWD
cache_dir="$HOME/.cache/solana/v1.57"
mkdir -p "$cache_dir"

fetch() {
  local url=$1 file=$2 hash=$3
  if [[ ! -f "$file" ]]; then
    curl --proto '=https' --fail --location --silent --show-error --retry 2 "$url" -o "$file.part"
    mv "$file.part" "$file"
  fi
  printf '%s  %s\n' "$hash" "$file" | sha256sum --check
}

if [[ ! -x "$destination/solana-release/bin/solana-test-validator" ]]; then
  fetch https://github.com/anza-xyz/agave/releases/download/v4.5.0-rc.1/solana-release-x86_64-unknown-linux-gnu.tar.bz2 \
    agave-v4.5.0-rc.1.tar.bz2 64fa2f5e1df7d6e800ae1a8602e8fa5fcdfe2cd31c50b0a80d8e265be8fff724
  tar -xjf agave-v4.5.0-rc.1.tar.bz2 solana-release/bin/{solana,solana-keygen,solana-test-validator}
fi

if [[ ! -x "$cache_dir/platform-tools/rust/bin/rustc" ]]; then
  fetch https://github.com/anza-xyz/platform-tools/releases/download/v1.57/platform-tools-linux-x86_64.tar.bz2 \
    platform-v1.57.tar.bz2 b0f7af104adf726fff2a6a09ea2eb2f2d2965c92295f4d7388c08d140e0c2b00
  stage=$(mktemp -d "$cache_dir/.dardo-platform.XXXXXXXX")
  trap 'rm -rf -- "$stage"' EXIT
  tar -xjf platform-v1.57.tar.bz2 -C "$stage"
  mv -T "$stage" "$cache_dir/platform-tools"
  trap - EXIT
  rm platform-v1.57.tar.bz2
fi
fetch https://github.com/solana-foundation/anchor/releases/download/v0.32.1/anchor-0.32.1-x86_64-unknown-linux-gnu \
  bin/anchor 5f25b850ce80278507a98947833fcd48423391f6d145046ffb0c5fd130dec436
chmod +x bin/anchor

if [[ ! -x "$destination/bin/cargo-build-sbf" ]]; then
  fetch https://static.crates.io/crates/cargo-build-sbf/cargo-build-sbf-4.3.0.crate \
    cargo-build-sbf-4.3.0.crate 70a89282c9c5b9ae798de4dc3b50c3bf562673190bdadd868f0e2a1fc3ea04ce
  tar -xzf cargo-build-sbf-4.3.0.crate
  PATH="$cache_dir/platform-tools/rust/bin:$PATH" \
    cargo install --locked --path cargo-build-sbf-4.3.0 --root "$destination"
fi

"$destination/solana-release/bin/solana" --version
"$destination/bin/cargo-build-sbf" --version
"$cache_dir/platform-tools/rust/bin/rustc" --version
