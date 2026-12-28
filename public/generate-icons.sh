#!/usr/bin/env bash
# Create the PNG icons (apple-touch-icon.png, icon-512.png) from icon-512.svg.
# Requires ImageMagick:  macOS -> brew install imagemagick
#                       Windows -> choco install imagemagick, or use a tool like online svg to png
# Run from this folder:  bash generate-icons.sh
set -euo pipefail
cd "$(dirname "$0")"

if command -v magick >/dev/null 2>&1; then
  IM=magick
elif command -v convert >/dev/null 2>&1; then
  IM=convert
else
  echo "ImageMagick is not installed. Install it, then run this script again."
  exit 1
fi

# SVG uses a 64x64 drawing, so scale it up without blur.
$IM -background none icon-512.svg -resize 512x512 icon-512.png
$IM -background none icon-512.svg -resize 180x180 apple-touch-icon.png

echo "Created icon-512.png and apple-touch-icon.png"
