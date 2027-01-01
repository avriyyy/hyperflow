#!/usr/bin/env bash
# Builds the desktop app for Linux in a container, so nothing has to be installed here but podman.
#   npm run build && bash desktop/build.sh
# What it fetches and compiles stays in ~/.cache/hyperflow-desktop for the next time.
set -euo pipefail
cd "$(dirname "$0")/.."
cache="${HYPERFLOW_BUILD_CACHE:-$HOME/.cache/hyperflow-desktop}"; mkdir -p "$cache"/{cargo,target,tools,bundle}
tauri=2.13.1
podman image exists hyperflow-tauri || podman build -t hyperflow-tauri -f desktop/Containerfile desktop
node desktop/pack.mjs desktop/engine "${1:-.}"
[[ -d "$cache/tools/node_modules/@tauri-apps/cli" ]] || npm install --prefix "$cache/tools" --no-audit --no-fund --silent "@tauri-apps/cli@$tauri"
version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' engine/version.json)"
nice podman run --rm --security-opt label=disable --memory 3500m \
  -v "$PWD/desktop":/work -v "$cache/cargo":/usr/local/cargo/registry -v "$cache/target":/target -v "$cache/tools":/tools:ro \
  -e CARGO_TARGET_DIR=/target -e CARGO_BUILD_JOBS="${JOBS:-2}" -e CI=true -e APPIMAGE_EXTRACT_AND_RUN=1 -e XDG_CACHE_HOME=/target/cache \
  -w /work/src-tauri hyperflow-tauri /work/engine/node /tools/node_modules/@tauri-apps/cli/tauri.js build --config "{\"version\":\"$version\"}" ${BUNDLES:+--bundles "$BUNDLES"}
find "$cache/target/release/bundle" -maxdepth 2 -type f -printf '%s %p\n'
