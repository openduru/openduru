#!/bin/sh
# 바탕 글꼴(모두 SIL OFL 1.1)을 Google Fonts 저장소에서 받는다. 사용: fetch_bases.sh <폴더>
set -e
D="${1:-base}"; mkdir -p "$D"; cd "$D"
R=https://raw.githubusercontent.com/google/fonts/main/ofl
for p in "notoserifkr/NotoSerifKR%5Bwght%5D.ttf" "notosanskr/NotoSansKR%5Bwght%5D.ttf" \
         nanummyeongjo/NanumMyeongjo-Regular.ttf ibmplexsanskr/IBMPlexSansKR-Regular.ttf \
         ibmplexsanskr/IBMPlexSansKR-Medium.ttf dohyeon/DoHyeon-Regular.ttf; do
  f=$(basename "$p" | sed 's/%5B/[/;s/%5D/]/')
  [ -f "$f" ] || curl -sSfL -o "$f" "$R/$p"
  dir=$(dirname "$p"); [ -f "OFL-$dir.txt" ] || curl -sSfL -o "OFL-$dir.txt" "$R/$dir/OFL.txt"
done
ls -1
