#!/usr/bin/env bash
# Build one gold-style short: tools/short-build.sh <id> [formats...]   (default: vertical square)
# Needs video/shorts/<id>.json and raw/short/<id>-cfr.mp4. Env: PY (Python with kokoro_onnx, numpy, scipy, soundfile),
# KOKORO (models dir), FFMPEG, PW_MODULE, PW_EXECUTABLE. Writes out/shorts/offlinemate-<id>-short-<size>.mp4 and the SRT.
set -euo pipefail
cd "$(dirname "$0")/.."
id=$1; shift
formats=${*:-vertical square}
FF=${FFMPEG:-ffmpeg}
mkdir -p out/shorts raw/short
"${PY:-python}" tools/promo_audio.py "$KOKORO" raw/short/$id.wav out/shorts/offlinemate-$id-short.en.srt --spec video/shorts/$id.json > /dev/null
for f in $formats; do
  size=$([ $f = vertical ] && echo 1080x1920 || ([ $f = square ] && echo 1080x1080 || echo 1920x1080))
  node tools/render-promo.mjs short:$id $f raw/short/$id-$f.mp4 30 > /dev/null 2> >(grep -v 404 >&2)
  "$FF" -y -loglevel error -i raw/short/$id-$f.mp4 -i raw/short/$id.wav -af "loudnorm=I=-14:TP=-1:LRA=9" \
    -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart out/shorts/offlinemate-$id-short-$size.mp4
  echo "wrote out/shorts/offlinemate-$id-short-$size.mp4"
done
