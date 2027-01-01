#!/bin/bash
# 압축 엔진을 wasm으로 만든다: bash tools/archive/build.sh → vendor/openduru-archive/, public/archive/NOTICES.txt
# 필요한 것: rustup target add wasm32-unknown-unknown, wasm-bindgen(Cargo.lock의 wasm-bindgen과 같은 버전), npx(binaryen)
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
cd "$root/engines/archive"
out="$root/vendor/openduru-archive"
export CARGO_ENCODED_RUSTFLAGS=$(node "$root/tools/rust-paths.mjs" flags .)
cargo build --release --locked --target wasm32-unknown-unknown --lib
mkdir -p "$out"
wasm-bindgen --target web --no-typescript --out-name archive --out-dir "$out" target/wasm32-unknown-unknown/release/openduru_archive.wasm
npx -y -p binaryen wasm-opt -Oz --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-reference-types --enable-multivalue --enable-mutable-globals "$out/archive_bg.wasm" -o "$out/opt.wasm"
mv "$out/opt.wasm" "$out/archive_bg.wasm"
node "$root/tools/rust-paths.mjs" check "$out/archive_bg.wasm"
node "$root/tools/archive/notices.mjs" "$root/public/archive/NOTICES.txt"
ls -la "$out"
