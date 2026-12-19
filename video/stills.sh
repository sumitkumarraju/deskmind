#!/bin/sh
# Render review stills: ./stills.sh 100 200 ...
cd "$(dirname "$0")"
for f in "$@"; do npx remotion still src/index.ts Launch "out/f$f.jpg" --frame="$f" --jpeg-quality=80 --scale=0.5 >/dev/null 2>&1 || echo "fail $f"; done
