#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]]; then
  echo "Select Node.js 24 in Codespaces before running this setup." >&2
  exit 1
fi
if ! command -v pnpm >/dev/null || [[ "$(pnpm --version)" != 10.33.0 ]]; then
  npm exec --yes --package=pnpm@10.33.0 -- pnpm install --frozen-lockfile
else
  pnpm install --frozen-lockfile
fi
