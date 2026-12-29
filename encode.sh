#!/bin/bash
set -e
# usage: ./encode.sh /path/to/ffmpeg "/path/to/Yaal.collections/Photos"
# Re-creates public/media/videos, frames and photos from the client's Instagram material.
FF="$1"
SRC="$2"
OUT="$(cd "$(dirname "$0")" && pwd)/public/media"
mkdir -p "$OUT/videos" "$OUT/frames" "$OUT/photos"
enc() { # src slug trim-seconds frame-times...
  local f="$1" s="$2" t="$3"; shift 3
  "$FF" -y -loglevel error -i "$SRC/$f" -t "$t" -vf "scale=540:-2" -c:v libx264 -crf 28 -preset medium -profile:v high -pix_fmt yuv420p -c:a aac -b:a 96k -movflags +faststart "$OUT/videos/$s.mp4"
  "$FF" -y -loglevel error -ss 1.2 -i "$SRC/$f" -frames:v 1 -vf "scale=720:-2" -q:v 3 "$OUT/videos/$s.jpg"
  for x in "$@"; do "$FF" -y -loglevel error -ss "$x" -i "$SRC/$f" -frames:v 1 -vf "scale=900:-2" -q:v 3 "$OUT/frames/$s-$x.jpg"; done
  echo "done $s"
}
enc VID_20261227_004940_402.mp4 floral-saree 12.5 2 5 8 11
enc VID_20261227_005006_342.mp4 festive-silk 24.5 3 9 12 15 18 21
enc VID_20261227_005030_466.mp4 purple-glow 24 4 9 12 15 18 21
declare -A PH=( [141245]=green-zari-drape [141419]=olive-saree [141436]=silk-cotton-folds [141453]=festive-unboxing [141526]=green-checks
  [141625]=white-floral-organza [141706]=elephant-print [141826]=rust-black-border [141924]=purple-checks [142221]=logo-post )
for k in "${!PH[@]}"; do
  f=$(ls "$SRC" | grep -F "$k")
  "$FF" -y -loglevel error -i "$SRC/$f" -vf "scale=1000:-2" -q:v 3 "$OUT/photos/${PH[$k]}.jpg"
done
V="$OUT/videos"
"$FF" -y -loglevel error \
 -ss 0.5 -t 3 -i "$V/floral-saree.mp4" -ss 15 -t 3 -i "$V/festive-silk.mp4" -ss 12 -t 3 -i "$V/purple-glow.mp4" \
 -ss 6 -t 3 -i "$V/floral-saree.mp4" -ss 19 -t 3 -i "$V/festive-silk.mp4" -ss 20 -t 3 -i "$V/purple-glow.mp4" \
 -filter_complex "$(for i in 0 1 2 3 4 5; do printf "[$i:v]scale=540:960:force_original_aspect_ratio=increase,crop=540:960,fps=30,setsar=1,format=yuv420p[v$i];"; done)[v0][v1][v2][v3][v4][v5]concat=n=6:v=1:a=0[out]" \
 -map "[out]" -an -c:v libx264 -crf 27 -preset slow -movflags +faststart "$V/hero.mp4"
"$FF" -y -loglevel error -ss 0.5 -i "$V/hero.mp4" -frames:v 1 -q:v 3 "$V/hero.jpg"
echo ALL DONE
