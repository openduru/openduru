#!/bin/bash
# 원본 받기와 체크섬 확인: bash tools/engine/fetch.sh <묶음> <버전> <새 빈 폴더>
#   예) bash tools/engine/fetch.sh rhwp 0.9.4 ../work/dl-0.9.4
# 받은 것은 그 폴더에만 풀고, 푼 폴더 안에서 프로그램을 돌리지 않는다.
set -euo pipefail
name=$1 ver=$2 out=$3
[ -e "$out/$name-$ver" ] && { echo "이미 있습니다: $out/$name-$ver"; exit 1; }
mkdir -p "$out"
ua='User-Agent: engine-update-check/1.0'
want=$(curl -fsSL -H "$ua" "https://crates.io/api/v1/crates/$name/$ver" | grep -oE '"checksum":"[0-9a-f]{64}"' | head -1 | cut -d'"' -f4)
curl -fsSL -H "$ua" -o "$out/$name-$ver.crate" "https://static.crates.io/crates/$name/$name-$ver.crate"
got=$(sha256sum "$out/$name-$ver.crate" | cut -d' ' -f1)
[ -n "$want" ] && [ "$want" = "$got" ] || { echo "체크섬이 다릅니다: $want / $got"; exit 1; }
tar xzf "$out/$name-$ver.crate" -C "$out"
echo "체크섬 맞음, 풀었음: $out/$name-$ver"
grep -m1 '^license' "$out/$name-$ver/Cargo.toml"
