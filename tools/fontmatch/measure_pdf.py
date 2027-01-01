#!/usr/bin/env python3
"""정품 한글이 만든 PDF를 '그려진 결과'로 재어 글꼴별 한글 음절의 먹(잉크) 크기 통계를 낸다.

윤곽선이나 글꼴 파일을 꺼내지 않는다. 쪽을 그림으로 그린 뒤 글자 칸 안의 검은 점 범위만 잰다.
결과는 글자 크기(em) 대비 비율의 평균·중앙값 숫자뿐이다.
글자 전진 폭(adv)은 PDF에 찍힌 글자 위치끼리의 거리(다음 글자 시작 - 이 글자 시작)를 글자 크기로 나눈 값의
최빈값이다. 문서의 자간·정렬이 섞이므로 같은 글자를 여러 번 본 값 가운데 가장 흔한 값만 쓴다.
사용: measure_pdf.py <출력.json> <PDF>[@T=글꼴이름]...
  @T=이름: 그 PDF에서 가장 많이 쓴 Type3 글꼴(HFT 글꼴은 T1, T8처럼 이름 없이 들어간다)을 그 이름으로 센다.
           이름을 모르는 Type3 글꼴은 세지 않는다.
"""
import json, re, sys, statistics as st
import pymupdf, numpy as np

ZOOM = 4  # 288dpi
SAMPLE = "의다는에하고이을한로가지기서수인대학있도사생"  # 모양 비교용 자주 쓰는 음절
G = 48
acc = {}
advs = {}  # 글꼴 -> 글자 -> [폭(em)...]  (한글 음절은 '가'로 묶음)
shapes = {}  # (글꼴, 음절) -> [합친 그림, 개수]  (비교용 임시 자료, 저장소에 넣지 않음)

def fix_name(n):
    try:
        k = n.encode("latin-1").decode("cp949")
        if k != n and all(0xAC00 <= ord(c) <= 0xD7A3 or c.isascii() for c in k):
            return k
    except Exception:
        pass
    return n

def norm_shape(cell):
    """먹 범위로 잘라 G×G로 맞춘 그림(0~1)."""
    ys, xs = np.nonzero(cell)
    c = cell[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.float32)
    from PIL import Image
    return np.asarray(Image.fromarray((c * 255).astype(np.uint8)).resize((G, G), Image.BILINEAR), dtype=np.float32) / 255

def is_hangul(c):
    return 0xAC00 <= ord(c) <= 0xD7A3

for spec in sys.argv[2:]:
    path, _, t3name = spec.partition("@T=")
    try:
        doc = pymupdf.open(path)
    except Exception as e:
        print("skip", path, e, file=sys.stderr); continue
    t3 = {}
    if t3name:
        for page in doc:
            for b in page.get_text("rawdict")["blocks"]:
                for l in b.get("lines", []):
                    for sp in l["spans"]:
                        if re.fullmatch(r"T\d+", sp["font"]):
                            t3[sp["font"]] = t3.get(sp["font"], 0) + len(sp["chars"])
    t3top = max(t3, key=t3.get) if t3 else None
    for page in doc:
        raw = page.get_text("rawdict")
        chars = []
        for b in raw["blocks"]:
            for l in b.get("lines", []):
                if abs(l["dir"][0] - 1) > 1e-3:
                    continue  # 가로 글만
                for s in l["spans"]:
                    font = fix_name(re.sub(r"^[A-Z]{6}\+", "", s["font"]))
                    if re.fullmatch(r"T\d+", font):
                        if font != t3top:
                            continue
                        font = t3name
                    cs = s["chars"]
                    if not re.fullmatch(r"T\d+", font) or font == t3name:
                        for k in range(len(cs) - 1):
                            c0, c1 = cs[k]["c"], cs[k + 1]["c"]
                            if c0 == " " or c1 == " " or s["size"] < 6:
                                continue
                            w = (cs[k + 1]["origin"][0] - cs[k]["origin"][0]) / s["size"]
                            if 0.05 < w < 2:
                                key = "가" if is_hangul(c0) else c0
                                advs.setdefault(font, {}).setdefault(key, []).append(round(w, 3))
                    for ch in s["chars"]:
                        c = ch["c"]
                        if is_hangul(c) and s["size"] >= 7:
                            chars.append((font, s["size"], ch["origin"], ch["bbox"], c))
        if not chars:
            continue
        pix = page.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM), colorspace=pymupdf.csGRAY)
        img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
        for font, size, (ox, oy), (x0, y0, x1, y1), c in chars:
            # 글자 칸: 가로는 1em(한글은 고정폭), 세로는 기준선 위 1em ~ 아래 0.35em
            X0, X1 = int(ox * ZOOM), int((ox + size) * ZOOM)
            Y0, Y1 = int((oy - size * 1.0) * ZOOM), int((oy + size * 0.35) * ZOOM)
            if X0 < 0 or Y0 < 0 or X1 > img.shape[1] or Y1 > img.shape[0]:
                continue
            cell = img[Y0:Y1, X0:X1] < 128
            if cell.sum() < 4:
                continue
            ys, xs = np.nonzero(cell)
            em = size * ZOOM
            d = acc.setdefault(font, {"n": 0, "l": [], "r": [], "t": [], "b": [], "ink": []})
            d["n"] += 1
            d["l"].append(xs.min() / em); d["r"].append((xs.max() + 1) / em)
            d["t"].append((oy * ZOOM - (Y0 + ys.min())) / em)        # 기준선 위 높이
            d["b"].append(((Y0 + ys.max() + 1) - oy * ZOOM) / em)    # 기준선 아래 깊이
            d["ink"].append(cell.sum() / (em * em))
            if c in SAMPLE and size * ZOOM >= 36:
                e = shapes.setdefault((font, c), [np.zeros((G, G), np.float32), 0])
                e[0] += norm_shape(cell); e[1] += 1
def mode(ws):
    from collections import Counter
    c = Counter(round(w / 0.005) * 0.005 for w in ws)
    v, n = c.most_common(1)[0]
    return round(v, 3) if n >= 3 and n / len(ws) >= 0.3 else None

out = {}
for f, d in acc.items():
    if d["n"] < 30:
        continue
    out[f] = {"n": d["n"], **{k: round(st.median(d[k]), 4) for k in ("l", "r", "t", "b", "ink")}}
    adv = {c: m for c, ws in advs.get(f, {}).items() if (m := mode(ws)) is not None}
    out[f]["adv"] = adv
json.dump(out, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
np.savez_compressed(sys.argv[1] + ".shapes.npz", **{f"{f}\t{c}": a / n for (f, c), (a, n) in shapes.items() if n >= 2})
for f, v in sorted(out.items(), key=lambda x: -x[1]["n"]):
    print(f"{f:28s} n={v['n']:6d} l={v['l']:.3f} r={v['r']:.3f} top={v['t']:.3f} bot={v['b']:.3f} ink={v['ink']:.3f}")
