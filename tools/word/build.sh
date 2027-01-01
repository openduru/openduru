#!/bin/bash
# 워드 엔진을 wasm으로 만든다(안드로이드와 웹이 쓴다): bash tools/word/build.sh → vendor/openduru-word/, public/word/NOTICES.txt
# 고쳐 보는 동안에는 FAST=1(줄이기를 건너뛴다). 올리기 전에는 꼭 FAST 없이 다시 만든다
# 필요한 것: rustup target add wasm32-unknown-unknown, wasm-bindgen(Cargo.lock의 wasm-bindgen과 같은 버전), npx(binaryen)
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root/engines/word-web"
out="$root/vendor/openduru-word"
export CARGO_ENCODED_RUSTFLAGS=$(node "$root/tools/rust-paths.mjs" flags .)
cargo build --release --locked --target wasm32-unknown-unknown --lib
mkdir -p "$out"
wasm-bindgen --target web --no-typescript --out-name word --out-dir "$out" "${CARGO_TARGET_DIR:-target}"/wasm32-unknown-unknown/release/openduru_word_web.wasm
[ -n "${FAST:-}" ] || npx -y -p binaryen wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-reference-types --enable-multivalue --enable-mutable-globals "$out/word_bg.wasm" -o "$out/opt.wasm"
[ -n "${FAST:-}" ] || mv "$out/opt.wasm" "$out/word_bg.wasm"
node "$root/tools/rust-paths.mjs" check "$out/word_bg.wasm"
node "$root/tools/archive/notices.mjs" "$root/public/word/NOTICES.txt" openduru-word-web "워드 엔진"
ls -la "$out"
