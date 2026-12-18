#!/usr/bin/env bash
# Render a share card in scripts/og-cards/<name>.html to assets/og-<name>.jpg (1200x630, < 200 KB).
# Usage: scripts/og-cards/render.sh ca-industrial-training-program [output-name]
# Needs a headless Chrome (CHROME=… to override) and Python Pillow.
set -euo pipefail
name="${1:?card name}"
out="${2:-og-${name}}"
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
chrome="${CHROME:-$(ls -d "$HOME"/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell 2>/dev/null | tail -1)}"
[ -x "$chrome" ] || chrome="$(command -v chrome-headless-shell || command -v google-chrome || command -v chromium)"
tmp="$(mktemp -d)"
"$chrome" --headless --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=1200,630 --virtual-time-budget=8000 --allow-file-access-from-files \
  --screenshot="$tmp/card.png" "file://$here/$name.html" >/dev/null 2>&1
python3 - "$tmp/card.png" "$root/assets/$out.jpg" <<'PY'
import sys
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert("RGB")
assert im.size == (1200, 630), im.size
assert im.getpixel((4, 4)) != (255, 0, 0), "web fonts did not load: render again online"
im.save(dst, "JPEG", quality=88, optimize=True, progressive=True)
import os
assert os.path.getsize(dst) < 200 * 1024, f"{dst} is over 200 KB"
print(dst)
PY
rm -rf "$tmp"
