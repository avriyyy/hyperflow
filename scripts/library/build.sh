#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
raw=$(mktemp -d)
trap 'rm -rf -- "$raw"' EXIT
cd "$raw"
download() { curl --fail --silent --show-error --location --user-agent 'Mozilla/5.0' "$1" -o "$2"; }
download https://raw.githubusercontent.com/iconify/icon-sets/f4daa15c8fffaa9c62afa209aa20f554b6019146/json/fluent-emoji-flat.json emoji.json
for set in logos devicon simple-icons; do download https://raw.githubusercontent.com/iconify/icon-sets/f4daa15c8fffaa9c62afa209aa20f554b6019146/json/$set.json $set.json; done
download https://raw.githubusercontent.com/devicons/devicon/v2.17.0/LICENSE devicon-license
download https://raw.githubusercontent.com/microsoft/fluentui-emoji/1ffb34c752ecf5d402f04cfb4b392c77f57c54bc/LICENSE emoji-license
download https://codeload.github.com/lipis/flag-icons/zip/refs/tags/v7.5.0 flags.zip
download 'https://opengameart.org/sites/default/files/The%20Essential%20Retro%20Video%20Game%20Sound%20Effects%20Collection%20%5B512%20sounds%5D.zip' retro.zip
sha256sum --check --status <<'SUMS'
239729bdc88834a70b2fa978c9e39f05015a3f8e7d2d446f7bcfe4ac30047cb9  emoji.json
7eafedfc07e16ce640dd53309fbe147be0dcfd36d027646cf3798aea79a18913  flags.zip
80e242adda7daab7ac3ce1f059939e1772bc258bc2e2408e79b4cdbe177a0b10  devicon.json
7cecfa515e3e938310da123db570a2fce569db22e33ba8d8e074643210e809ca  logos.json
ba6c502ddf2cad59ae296ce5eb35ee6cbb2961cec2a16a1bcf8eee75f962264c  simple-icons.json
6d4519229c6e2c9e09502cd4967940052f68664140549a467615b56bdfd1d031  retro.zip
SUMS
cd "$repo"
out="$raw/library"
mkdir "$out"
python3 -I "$repo/scripts/library/graphics.py" "$out" "$raw"
python3 -I "$repo/scripts/library/retro.py" "$raw"
flock /tmp/hyperflow-heavy.lock node "$repo/scripts/library/sounds.mjs" "$out" "$raw"
cp "$raw/devicon-license" "$out/devicon.license"
cp node_modules/lucide-react/LICENSE "$out/lucide.license"
node "$repo/scripts/library/pick.mjs" "$out" "$raw"
node "$repo/scripts/library/index.mjs" "$out"
rm -rf -- "$repo/public/library/graphics" "$repo/public/library/sounds"
cp -r "$out/." "$repo/public/library/"
