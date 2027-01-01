#!/usr/bin/env bash
# 윈도우용 변환기를 만들고 zip과 버전 확인 파일(openduru-convert.json)을 만든다.
#   scripts/make-release.sh [저장소 릴리스 주소 앞부분]
# 예: scripts/make-release.sh https://github.com/openduru/openduru/releases/download/v0.1.7
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
cd "$HERE"
VER=$(node -p "require('./package.json').version")
BASE="${1:-https://github.com/openduru/openduru/releases/download/v$VER}"
npm run build
( cd src-tauri && cargo build --release --target x86_64-pc-windows-gnu )
EXE=src-tauri/target/x86_64-pc-windows-gnu/release/openduru-convert.exe
OUT="$HERE/release"; rm -rf "$OUT"; mkdir -p "$OUT/pkg/THIRD_PARTY_LICENSES"
# windows-gnu 빌드는 WebView2Loader.dll을 따로 부른다(exe 옆에 꼭 있어야 함, Microsoft WebView2 SDK 재배포 파일)
DLL="$(dirname "$EXE")/WebView2Loader.dll"
cp "$EXE" "$DLL" LICENSE NOTICE.md ENGINE-PATCHES.md "$OUT/pkg/"
cp -r vendor/rhwp-core/notices/. "$OUT/pkg/THIRD_PARTY_LICENSES/"
cp vendor/rhwp-core/LICENSE "$OUT/pkg/THIRD_PARTY_LICENSES/rhwp-LICENSE"
# 무료 대체 글꼴(exe 안에 들어 있음)의 라이선스·만든 과정
cp public/fonts/subst/OFL.txt "$OUT/pkg/THIRD_PARTY_LICENSES/OpenDuru-fonts-OFL.txt"
cp public/fonts/subst/FONTLOG.txt "$OUT/pkg/THIRD_PARTY_LICENSES/OpenDuru-fonts-FONTLOG.txt"
cat > "$OUT/pkg/사용법.txt" <<TXT
오픈두루 변환기 $VER — 한글 없이 HWP·HWPX를 PDF로

명령 프롬프트에서:
  openduru-convert check
  openduru-convert "C:\\문서\\보고서.hwp"
  openduru-convert --help

윈도우 10·11과 WebView2 런타임이 필요합니다(대부분 이미 있음).
PC에 없는 한컴 글꼴은 무료 대체 글꼴(OFL)로 그립니다(끄려면 --fonts system).
광고·추적·네트워크 연결이 없고, 문서는 PC 밖으로 나가지 않습니다.
TXT
ZIP="openduru-convert-$VER-win-x64.zip"
# 한글 파일 이름(사용법.txt)에 UTF-8 표시를 켜야 한국어 윈도우(.NET ZipFile·탐색기)에서 안 깨진다
python3 "$HERE/scripts/zip-utf8.py" "$OUT/$ZIP" "$OUT/pkg"
EXE_SHA=$(sha256sum "$EXE" | cut -d' ' -f1)
DLL_SHA=$(sha256sum "$DLL" | cut -d' ' -f1)
ZIP_SHA=$(sha256sum "$OUT/$ZIP" | cut -d' ' -f1)
SIZE=$(stat -c %s "$OUT/$ZIP")
node -e '
const [ver, base, zip, zsha, esha, size, out, dsha] = process.argv.slice(1);
const engine = require(process.cwd() + "/src/engine-info.json");
const m = { schema: 1, name: "openduru-convert", version: ver, released: new Date().toISOString().slice(0,10), jsonSchema: 1, engine,
  "windows-x64": { url: `${base}/${zip}`, sha256: zsha, size: Number(size), exe: "openduru-convert.exe",
    files: [ { name: "openduru-convert.exe", sha256: esha }, { name: "WebView2Loader.dll", sha256: dsha } ] },
  notes: "" };
require("fs").writeFileSync(out, JSON.stringify(m, null, 2) + "\n");
' "$VER" "$BASE" "$ZIP" "$ZIP_SHA" "$EXE_SHA" "$SIZE" "$OUT/openduru-convert.json" "$DLL_SHA"
rm -rf "$OUT/pkg"
echo "만듦: $OUT/$ZIP ($SIZE 바이트, sha256 $ZIP_SHA)"
echo "만듦: $OUT/openduru-convert.json"
