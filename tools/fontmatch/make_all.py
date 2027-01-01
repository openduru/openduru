#!/usr/bin/env python3
"""targets.json의 글꼴을 모두 만든다. 사용: make_all.py <바탕 폴더> <정품 통계.json> <출력 폴더>
글자 폭은 정품 PDF의 글자 위치에서 잰 값만 쓴다(rhwp 표는 쓰지 않음)."""
import json, os, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
base, stats, out = sys.argv[1:4]
os.makedirs(out, exist_ok=True)
cfg = json.load(open(os.path.join(here, "targets.json")))
for f in cfg["fonts"]:
    dst = os.path.join(out, f["family"].replace(" ", "") + ".ttf")
    cmd = [sys.executable, os.path.join(here, "build_font.py"), "--base", os.path.join(base, f["base"]),
           "--target-stats", stats, "--target", f["stats"],
           "--family", f["family"], "--out", dst]
    if f.get("wght"):
        cmd += ["--wght", str(f["wght"])]
    subprocess.run(cmd, check=True)
