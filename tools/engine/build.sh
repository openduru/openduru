#!/bin/bash
# 엔진을 wasm으로 만든다: bash tools/engine/build.sh <엔진 저장소> [final]
# final이 아니면 빠른 설정(약 2분) → pkg-dev/, final이면 배포 설정과 wasm-opt(약 10분) → pkg/
# 필요한 것: rustup target add wasm32-unknown-unknown, wasm-bindgen(Cargo.lock의 wasm-bindgen과 같은 버전), npx
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cd "$1"
# 만든 파일에 이 컴퓨터의 폴더 이름이 남지 않게
export CARGO_ENCODED_RUSTFLAGS=$(node "$here/../rust-paths.mjs" flags .)
if [ "${2:-}" = final ]; then out=pkg target=target
else out=pkg-dev target=target-dev; export CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=1; fi
CARGO_TARGET_DIR=$target cargo build --release --target wasm32-unknown-unknown --lib
wasm-bindgen --target web --out-name rhwp --out-dir $out $target/wasm32-unknown-unknown/release/rhwp.wasm
node "$here/restart.mjs" $out/rhwp.js $out/rhwp.d.ts
if [ "$out" = pkg ]; then
  npx -y -p binaryen wasm-opt -O2 --enable-bulk-memory --enable-nontrapping-float-to-int --enable-sign-ext --enable-reference-types --enable-multivalue --enable-mutable-globals $out/rhwp_bg.wasm -o $out/opt.wasm
  mv $out/opt.wasm $out/rhwp_bg.wasm
fi
node "$here/../rust-paths.mjs" check $out/rhwp_bg.wasm
ls -la $out
