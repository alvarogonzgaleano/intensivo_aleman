#!/usr/bin/env bash
# Prepara la web en la carpeta indicada (por defecto _site) con la lista de palabras de la app.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-_site}"
rm -rf "$OUT" && mkdir -p "$OUT"
cp web/index.html web/style.css web/app.js web/core.js web/sw.js web/manifest.webmanifest "$OUT/"
cp -r web/icons "$OUT/"
cp IntensivoAleman/Resources/words.json "$OUT/words.json"
VERSION="$(git rev-parse --short HEAD 2>/dev/null || date +%s)"
sed -i "s/intensivo-v1/intensivo-$VERSION/" "$OUT/sw.js"
echo "Web preparada en $OUT"
