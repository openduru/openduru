#!/usr/bin/env bash
# 오픈두루 저장소에서 변환에 쓰는 화면 코드와 고친 rhwp 엔진을 가져온다.
#   scripts/sync-from-openduru.sh <오픈두루 저장소 폴더>
# 오픈두루를 고친 뒤(새 엔진 패치 등) 이것만 다시 돌리고 빌드하면 변환기도 같은 결과를 낸다.
set -euo pipefail
OD="${1:?오픈두루 저장소 폴더를 주세요}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
test -f "$OD/src/hwp-doc.js" || { echo "오픈두루 저장소가 아닙니다: $OD" >&2; exit 1; }
mkdir -p "$HERE/src/shared/convert" "$HERE/vendor" "$HERE/src-tauri/icons"
for f in hwp-doc.js svg-scope.js fonts.js polyfills.js equation-fonts.js font-subst.js font-subst-map.json toc.js legacy-symbols.js file-sniff.js; do cp "$OD/src/$f" "$HERE/src/shared/$f"; done
# 무료 대체 글꼴(SIL OFL 1.1, 폭을 정품 한글 배치에 맞춤): 없는 한컴 글꼴을 이것으로 그린다
rm -rf "$HERE/public/fonts/subst"; mkdir -p "$HERE/public/fonts"; cp -r "$OD/public/fonts/subst" "$HERE/public/fonts/subst"
for f in print-layout.js raster-pdf.js merge.js; do cp "$OD/src/convert/$f" "$HERE/src/shared/convert/$f"; done
rm -rf "$HERE/vendor/rhwp-core"; cp -r "$OD/vendor/rhwp-core" "$HERE/vendor/rhwp-core"
cp "$OD/src-tauri/icons/icon.ico" "$OD/src-tauri/icons/32x32.png" "$OD/src-tauri/icons/128x128.png" "$HERE/src-tauri/icons/"
cp "$OD/docs/ENGINE-PATCHES.md" "$HERE/ENGINE-PATCHES.md"
# 어떤 오픈두루에서 가져왔는지 남긴다(변환기가 --version과 JSON에 그대로 보여 준다)
OD_VER=$(node -p "require('$OD/package.json').version")
RHWP_VER=$(node -p "require('$OD/vendor/rhwp-core/package.json').version")
OD_COMMIT=$(git -C "$OD" rev-parse --short HEAD 2>/dev/null || echo unknown)
PATCHES=$(ls "$OD/vendor/rhwp-core/openduru-patches/" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(s.split("\n").filter(Boolean))))')
cat > "$HERE/src/engine-info.json" <<JSON
{ "openduru": "$OD_VER", "openduruCommit": "$OD_COMMIT", "rhwp": "$RHWP_VER", "patches": $PATCHES }
JSON
# 변환기 버전 = 오픈두루 버전(같은 엔진). 릴리스도 오픈두루 릴리스에 같이 올린다(INTEGRATION.md)
node -e '
const fs=require("fs");
for (const f of [process.argv[1]+"/package.json", process.argv[1]+"/src-tauri/tauri.conf.json"]) { const j=JSON.parse(fs.readFileSync(f)); j.version=process.argv[2]; fs.writeFileSync(f, JSON.stringify(j,null,2)+"\n"); }
const c=process.argv[1]+"/src-tauri/Cargo.toml"; fs.writeFileSync(c, fs.readFileSync(c,"utf8").replace(/^version = ".*"$/m, `version = "${process.argv[2]}"`));
' "$HERE" "$OD_VER"
echo "가져옴: 오픈두루 $OD_VER ($OD_COMMIT), rhwp $RHWP_VER, 패치 $PATCHES"
