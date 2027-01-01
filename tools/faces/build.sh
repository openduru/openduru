#!/bin/bash
# 얼굴 찾기 엔진을 wasm으로 만든다: bash tools/faces/build.sh → vendor/openduru-faces/
# 필요한 것: rustup target add wasm32-unknown-unknown, npx(binaryen)
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root/engines/faces"
out="$root/vendor/openduru-faces"
mkdir -p "$out"
RUSTFLAGS="-C target-feature=+simd128" cargo build --release --locked --target wasm32-unknown-unknown --lib
npx -y -p binaryen wasm-opt -O3 --enable-simd --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-mutable-globals target/wasm32-unknown-unknown/release/openduru_faces.wasm -o "$out/faces.wasm"
node "$root/tools/rust-paths.mjs" check "$out/faces.wasm"
cp "$root/tools/faces/YuNet-LICENSE.txt" "$out/"
ls -la "$out"
