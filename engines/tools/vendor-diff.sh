#!/bin/bash
# vendor/ 아래 고친 rdocx 조각과 crates.io 원본의 차이를 vendor/patches/<crate>.patch 로 다시 만든다.
# 사용: tools/vendor-diff.sh  (원본은 ~/.cargo/registry 에서 찾고, 없으면 ORIG 폴더에서 찾음)
set -e
cd "$(dirname "$0")/.."
root=$PWD
REG=$(ls -d ~/.cargo/registry/src/index.crates.io-*/ | head -1); REG=${REG%/}
for d in vendor/*/; do
  name=$(basename "$d"); [ "$name" = patches ] && continue
  ver=$(grep -m1 '^version' "$d/Cargo.toml" | cut -d'"' -f2)
  orig="$REG/$name-$ver"
  [ -d "$orig" ] || orig="${ORIG:-$REG}/$name-$ver"
  [ -d "$orig" ] || { echo "원본 없음: $orig" >&2; continue; }
  (cd "$(dirname "$orig")" && diff -ruN --strip-trailing-cr "$name-$ver/src" "$root/vendor/$name/src" || true) \
    | sed -e "s|$root/vendor/|b/|g" -e "s|^diff -ruN --strip-trailing-cr $name-$ver/|diff -ruN a/$name/|" -e "s|^--- $name-$ver/|--- a/$name/|" > "vendor/patches/$name.patch"
  echo "$name: $(grep -c '^@@' vendor/patches/$name.patch) 곳"
done
