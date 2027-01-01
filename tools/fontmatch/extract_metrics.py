#!/usr/bin/env python3
"""rhwp 엔진의 글자 폭 표(MIT, font_metrics_generated.rs)를 글꼴별 JSON으로 꺼낸다.

정품 글꼴 파일을 읽지 않는다. rhwp가 이미 공개한 '글자 전진 폭' 숫자만 옮긴다.
사용: extract_metrics.py <rhwp src/renderer 폴더> <출력.json>
출력: { "<글꼴 이름>|<b><i>": { "em": 1024, "ranges": [[start, end, [w...]]...],
        "hangul": {"cho":[...], "jung":[...], "jong":[...], "groups":[c,j,g], "widths":[...]} } }
"""
import json, re, sys
from pathlib import Path

src = Path(sys.argv[1])
text = "\n".join(p.read_text(encoding="utf-8") for p in sorted(src.glob("font_metric*.rs")))

arrays = {}
for m in re.finditer(r"static (FONT_\w+): \[u(?:8|16); \d+\] = \[(.*?)\];", text, re.S):
    arrays[m.group(1)] = [int(x, 0) for x in re.findall(r"0x[0-9A-Fa-f]+|\d+", m.group(2))]

ranges = {}
for m in re.finditer(r"static (FONT_\w+_LATIN_RANGES): \[LatinRange; \d+\] = \[(.*?)\n\];", text, re.S):
    rs = []
    for r in re.finditer(r"start: (0x[0-9A-Fa-f]+|\d+),\s*end: (0x[0-9A-Fa-f]+|\d+),\s*widths: &(\w+)", m.group(2)):
        rs.append([int(r.group(1), 0), int(r.group(2), 0), arrays.get(r.group(3), [])])
    ranges[m.group(1)] = rs

hangul = {}
for m in re.finditer(r"static (FONT_\w+_HANGUL): HangulMetric = HangulMetric \{(.*?)\};", text, re.S):
    b = m.group(2)
    g = lambda k: re.search(k + r": &?(\w+)", b).group(1)
    hangul[m.group(1)] = {
        "groups": [int(g("cho_groups")), int(g("jung_groups")), int(g("jong_groups"))],
        "cho": arrays[g("cho_map").lstrip("&")], "jung": arrays[g("jung_map").lstrip("&")],
        "jong": arrays[g("jong_map").lstrip("&")], "widths": arrays[g("widths").lstrip("&")],
    }

out = {}
for m in re.finditer(r"FontMetric \{\s*name: \"([^\"]+)\",\s*bold: (\w+),\s*italic: (\w+),\s*em_size: (\d+),\s*latin_ranges: &(\w+),\s*hangul: (None|Some\(&(\w+)\)),", text):
    key = f"{m.group(1)}|{'b' if m.group(2) == 'true' else ''}{'i' if m.group(3) == 'true' else ''}"
    out[key] = {"em": int(m.group(4)), "ranges": ranges.get(m.group(5), []),
                "hangul": hangul.get(m.group(7)) if m.group(7) else None}
Path(sys.argv[2]).write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
print(len(out), "faces")
