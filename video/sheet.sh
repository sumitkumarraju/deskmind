#!/bin/sh
# Contact sheet of a render at given seconds: ./sheet.sh in.mp4 out.jpg 1 2 3 ...
cd "$(dirname "$0")"; in=$1; out=$2; shift 2; i=0; args=""
for s in "$@"; do ffmpeg -v error -y -ss "$s" -i "$in" -frames:v 1 -vf "scale=640:-1" "out/_s$i.png"; args="$args -i out/_s$i.png"; i=$((i+1)); done
n=$i; cols=3; rows=$(( (n + cols - 1) / cols ))
ffmpeg -v error -y $args -filter_complex "xstack=inputs=$n:layout=$(python3 -c "print('|'.join(f'{(k%$cols)*640}_{(k//$cols)*360}' for k in range($n)))"):fill=black" "$out"
rm -f out/_s*.png
