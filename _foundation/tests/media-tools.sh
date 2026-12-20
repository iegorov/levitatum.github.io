#!/usr/bin/env bash
set -euo pipefail
dir=${1:?new tools directory}
mkdir -m 700 "$dir"
cd "$dir"
npm install --ignore-scripts --no-audit --no-fund --prefix . @ffmpeg-installer/linux-x64@4.1.0 @ffprobe-installer/linux-x64@5.2.0
ln -s node_modules/@ffmpeg-installer/linux-x64/ffmpeg ffmpeg
ln -s node_modules/@ffprobe-installer/linux-x64/ffprobe ffprobe
sha256sum -c <<'SUMS'
6d0c625dbd3f604ed2618981ba6fee7e29678855ab741d654cfc9effb0226624  ffmpeg
576c21674291ec1948d507ea8ab0d78eb6621a0be8c6f1a6db0f50c5fcb1e0f9  ffprobe
SUMS
chmod u+x ffmpeg ffprobe
