#!/bin/bash
# 합치고 확인한 결과를 openduru 갈래에 병합 커밋으로 담는다: bash tools/engine/finish.sh <엔진 저장소> "<커밋 메시지>"
# (부모는 지금 openduru와 upstream. 임시 갈래의 커밋은 남기지 않는다.)
set -euo pipefail
cd "$1"
[ -z "$(git status --porcelain)" ] || { echo '커밋하지 않은 것이 있습니다.'; exit 1; }
tree=$(git rev-parse 'HEAD^{tree}')
new=$(git commit-tree "$tree" -p openduru -p upstream -m "$2")
git update-ref refs/heads/openduru "$new"
git switch -q openduru
git log --oneline -1
