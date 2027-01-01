#!/bin/bash
# 소리 엔진을 wasm으로 만든다: bash tools/sound/build.sh → vendor/openduru-sound/, public/sound/NOTICES.txt
# 필요한 것: rustup target add wasm32-unknown-unknown, wasm-bindgen(Cargo.lock의 wasm-bindgen과 같은 버전), npx(binaryen)
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root/engines/sound"
out="$root/vendor/openduru-sound"
export CARGO_ENCODED_RUSTFLAGS=$(node "$root/tools/rust-paths.mjs" flags .)
cargo build --release --locked --target wasm32-unknown-unknown --lib
mkdir -p "$out"
wasm-bindgen --target web --no-typescript --out-name sound --out-dir "$out" target/wasm32-unknown-unknown/release/openduru_sound.wasm
npx -y -p binaryen wasm-opt -O3 --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-reference-types --enable-multivalue --enable-mutable-globals "$out/sound_bg.wasm" -o "$out/opt.wasm"
mv "$out/opt.wasm" "$out/sound_bg.wasm"
node "$root/tools/rust-paths.mjs" check "$out/sound_bg.wasm"
node "$root/tools/archive/notices.mjs" "$root/public/sound/NOTICES.txt" openduru-sound "소리 엔진"
ls -la "$out"
