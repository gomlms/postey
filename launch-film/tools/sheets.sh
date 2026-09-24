#!/bin/bash
# Usage: sheets.sh <dir>  -> 2x2 contact sheets of f-*.png in frame order
cd "$1"; rm -f sheet-*.png
files=($(ls f-*.png | sort -t- -k2 -n)); n=0
for ((i=0;i<${#files[@]};i+=4)); do
  args=(); c=0
  for f in "${files[@]:i:4}"; do args+=(-i "$f"); c=$((c+1)); done
  while [ $c -lt 4 ]; do args+=(-f lavfi -i color=c=black:s=1920x1080); c=$((c+1)); done
  ffmpeg -y -loglevel error "${args[@]}" -filter_complex "[0]scale=960:540[a];[1]scale=960:540[b];[2]scale=960:540[c];[3]scale=960:540[d];[a][b][c][d]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0" -frames:v 1 sheet-$n.png
  echo "sheet-$n: ${files[@]:i:4}"; n=$((n+1))
done
