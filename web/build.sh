#!/usr/bin/env bash
# Prepara la web en la carpeta indicada (por defecto _site) con la lista de palabras.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"
rm -rf "$OUT" && mkdir -p "$OUT"
cp web/*.html web/*.css web/*.js web/manifest.webmanifest "$OUT/"
cp -r web/icons web/vendor "$OUT/"
cp -r data/audio "$OUT/"
(cd data/audio && ls) | sed -n 's/\(.*\)\.mp3$/"\1"/p' | paste -sd, | sed 's/.*/[&]/' > "$OUT/audio.json"
cp data/words.json data/forms.json data/verbs.json "$OUT/"
python3 tools/check_topics.py --write "$OUT/topics.json"
VERSION="$(git rev-parse --short HEAD 2>/dev/null || date +%s)"
sed -i "s/\${PREFIX}dev/\${PREFIX}$VERSION/" "$OUT/sw.js"
grep -q "$VERSION" "$OUT/sw.js"
echo "Web preparada en $OUT ($VERSION)"
