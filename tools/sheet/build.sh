#!/bin/bash
# 엑셀 보기 엔진을 wasm으로 만든다: bash tools/sheet/build.sh → vendor/openduru-sheet/, public/sheet/NOTICES.txt
# 필요한 것: rustup target add wasm32-unknown-unknown, wasm-bindgen(Cargo.lock의 wasm-bindgen과 같은 버전), npx(binaryen)
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root/engines/sheet"
out="$root/vendor/openduru-sheet"
export CARGO_ENCODED_RUSTFLAGS=$(node "$root/tools/rust-paths.mjs" flags .)
cargo build --release --locked --target wasm32-unknown-unknown --lib
mkdir -p "$out"
wasm-bindgen --target web --no-typescript --out-name sheet --out-dir "$out" target/wasm32-unknown-unknown/release/openduru_sheet.wasm
[ -n "${FAST:-}" ] || npx -y -p binaryen wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-reference-types --enable-multivalue --enable-mutable-globals "$out/sheet_bg.wasm" -o "$out/opt.wasm"
[ -n "${FAST:-}" ] || mv "$out/opt.wasm" "$out/sheet_bg.wasm"
node "$root/tools/rust-paths.mjs" check "$out/sheet_bg.wasm"
node "$root/tools/archive/notices.mjs" "$root/public/sheet/NOTICES.txt" openduru-sheet "엑셀 보기 엔진"
ls -la "$out"
