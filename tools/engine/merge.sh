#!/bin/bash
# 새 원본을 우리 엔진에 합칠 준비: bash tools/engine/merge.sh <엔진 저장소> <새 rhwp 폴더> [새 차트 묶음 폴더]
#
# 엔진 저장소에는 갈래가 둘 있다. upstream = 원본만, openduru = 원본 + 우리 고침.
# 1) 새 원본을 upstream에 커밋한다.
# 2) 원본 두 판에 det-hash를 입힌 임시 갈래(n-base, n-theirs)를 만든다. 우리 판은 이미 입혀져 있어,
#    이렇게 하면 이름만 다른 줄에서 부딪치지 않는다(0.9.3 때 부딪친 파일 41 → 26개).
# 3) n-ours에 n-theirs를 합친다. 부딪친 파일 목록이 나온다. 하나씩 풀고 커밋한 뒤 finish.sh를 돌린다.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$1 new=$(cd "$2" && pwd) chart=${3:+$(cd "$3" && pwd)}
cd "$repo"
[ -z "$(git status --porcelain)" ] || { echo '커밋하지 않은 것이 있습니다.'; exit 1; }
ver=$(grep -m1 '^version' "$new/Cargo.toml" | cut -d'"' -f2)
old=$(git rev-parse upstream)
git switch -q upstream
git rm -rq --ignore-unmatch . && cp -r "$new"/. . && rm -f .cargo_vcs_info.json .cargo-ok
if [ -n "$chart" ]; then rm -rf crates/rhwp-ooxml-chart; mkdir -p crates; cp -r "$chart" crates/rhwp-ooxml-chart; rm -f crates/rhwp-ooxml-chart/.cargo_vcs_info.json crates/rhwp-ooxml-chart/.cargo-ok
else git checkout -q "$old" -- crates; fi
git add -A && git commit -qm "rhwp $ver 원본"
git branch -D n-base n-theirs n-ours 2>/dev/null || true
det() { python -X utf8 "$here/det-hash.py" . ; git add -A; git commit -q --allow-empty -m "$1"; }
git switch -qc n-base "$old"; det '견주기: 옛 원본'
git switch -qc n-theirs; git rm -rq . ; git checkout -q upstream -- . ; det '견주기: 새 원본'
git switch -qc n-ours n-base; git rm -rq . ; git checkout -q openduru -- . ; det '견주기: 우리 것'
echo "둘 다 고친 파일: $(comm -12 <(git diff --name-only n-base n-theirs | sort) <(git diff --name-only n-base n-ours | sort) | wc -l)개"
git merge --no-commit n-theirs || true
echo '부딪친 파일:'; git diff --name-only --diff-filter=U
