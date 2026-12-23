#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "[FREE-CODE] Installing opencode dependencies..."
cd "$ROOT/opencode"
bun install --ignore-scripts

echo "[FREE-CODE] Building headless opencode-server.mjs..."
cd "$ROOT/opencode-runtime"
bun run build-server.mjs

echo "[FREE-CODE] Runtime ready at $ROOT/app/src/main/assets/runtime/"
ls -lh "$ROOT/app/src/main/assets/runtime/"
