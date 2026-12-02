#!/usr/bin/env bash
set -euo pipefail

destination=${1:?Pass a writable directory for the Solana tools}
[[ "$(uname -s)/$(uname -m)" == Linux/x86_64 ]] || {
  echo "This bootstrap supports Linux x86_64" >&2
  exit 1
}
mkdir -p "$destination"
cd "$destination"
destination=$PWD

fetch() {
  local url=$1 file=$2 hash=$3
  if [[ ! -f "$file" ]]; then
    curl --proto '=https' --fail --location --silent --show-error --retry 2 "$url" -o "$file.part"
    mv "$file.part" "$file"
  fi
  printf '%s  %s\n' "$hash" "$file" | sha256sum --check
}

mkdir -p bin platform-tools
fetch https://github.com/anza-xyz/agave/releases/download/v2.3.13/solana-release-x86_64-unknown-linux-gnu.tar.bz2 \
  agave.tar.bz2 c43539ebdf6942472e8b87635d6ea55f428a51e3d0219f7b6f720fc6b19fade0
fetch https://github.com/solana-foundation/anchor/releases/download/v0.32.1/anchor-0.32.1-x86_64-unknown-linux-gnu \
  bin/anchor 5f25b850ce80278507a98947833fcd48423391f6d145046ffb0c5fd130dec436
fetch https://github.com/anza-xyz/platform-tools/releases/download/v1.48/platform-tools-linux-x86_64.tar.bz2 \
  platform-tools.tar.bz2 a9d3157f937d5f6faf4321a35a8035e0f827114a663b0150db492e893ec27597

fetch https://github.com/Snaipe/Criterion/releases/download/v2.3.3/criterion-v2.3.3-linux-x86_64.tar.bz2 \
  criterion.tar.bz2 ee7f92d7268563848aa3ae90bbf5df86604b8d0fb0e4942b0ecfbf6201596550

chmod +x bin/anchor
tar -xjf agave.tar.bz2
tar -xjf platform-tools.tar.bz2 -C platform-tools
sdk="$destination/solana-release/bin/platform-tools-sdk/sbf"
mkdir -p "$sdk/dependencies/criterion"
tar -xjf criterion.tar.bz2 --strip-components=1 -C "$sdk/dependencies/criterion"
touch "$sdk/dependencies/criterion-v2.3.3.md" "$sdk/dependencies/platform-tools-v1.48.md"
ln -sfn "$destination/platform-tools" "$sdk/dependencies/platform-tools"
printf 'PATH entries: %s/bin and %s/solana-release/bin\nSBF_SDK_PATH=%s\n' "$destination" "$destination" "$sdk"
