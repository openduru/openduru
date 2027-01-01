#!/bin/bash
# 우리 고침을 패치로 뽑는다: bash tools/engine/patch.sh <엔진 저장소> <시작 커밋> <끝 커밋> <패치 파일>
#   새 원본을 합친 뒤:  patch.sh ../engine upstream openduru vendor/rhwp-core/openduru-patches/0037-….patch
#   그 뒤의 고침 하나:  patch.sh ../engine openduru~1 openduru …/0038-….patch
# 적용: 엔진 소스 폴더에서 git apply 패치파일
set -euo pipefail
out=$(realpath -m "$4")
git -C "$1" diff --binary "$2" "$3" -- . ':!pkg' ':!pkg-dev' > "$out"
echo "$(grep -c '^diff --git' "$out")개 파일, $(wc -c < "$out") 바이트"
