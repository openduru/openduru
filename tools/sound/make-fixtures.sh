#!/bin/bash
# 소리 시험 파일을 만든다(모두 계산으로 만든 소리): bash tools/sound/make-fixtures.sh → tests/fixtures/sound/. ffmpeg가 있어야 한다
set -euo pipefail
cd "$(dirname "$0")/../../tests/fixtures/sound"
f() { ffmpeg -v error -y -bitexact "$@"; }
up="aevalsrc=0.4*sin(2*PI*(300*t+20*t*t)):d=12:s=48000"   # 300Hz에서 780Hz까지 올라가는 소리
two="aevalsrc=0.4*sin(2*PI*440*t)|0.2*sin(2*PI*660*t):d=2:s=44100"
f -f lavfi -i "$two" 두줄.wav
f -f lavfi -i "$two" -b:a 96k 두줄.mp3
f -f lavfi -i "$two" -c:a libvorbis 두줄.ogg
f -f lavfi -i "$two" -sample_fmt s16 두줄.flac
f -f lavfi -i "$two" -c:a libopus -b:a 48k 두줄.opus
f -f lavfi -i testsrc=d=2:s=64x48:r=5 -f lavfi -i "$two" -c:v mpeg4 -c:a aac -b:a 64k -shortest 영상.mp4
f -f lavfi -i "$up" -c:a aac -b:a 32k 오르는소리.m4a
f -f lavfi -i "$up" -c:a libmp3lame -q:a 9 오르는소리.mp3
