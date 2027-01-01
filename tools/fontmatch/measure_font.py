#!/usr/bin/env python3
"""무료 후보 글꼴을 measure_pdf.py와 같은 방식으로 재고, 정품 결과물과 모양이 얼마나 닮았는지 순위를 낸다.

사용: measure_font.py <정품 통계.json> <출력.json> <후보 글꼴 파일[:wght]>...
 - 크기 통계(l, r, top, bot, ink)는 measure_pdf.py와 같은 기준(글자 크기 대비).
 - 모양 점수: 자주 쓰는 음절 22자를 먹 범위로 맞춘 그림끼리의 상관계수 평균(1에 가까울수록 닮음).
"""
import json, sys, statistics as st
import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, __import__("os").path.dirname(__file__))
SAMPLE = "의다는에하고이을한로가지기서수인대학있도사생"
STATS = "가나다라마바사아자차카타파하것국는를수없의한글과컴퓨터문서보기오픈두루빠른광고없음읽기정부교육과정"
G, PX = 48, 192

def blur(a):
    k = np.array([1, 2, 1], np.float32) / 4
    a = np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 0, a)
    return np.apply_along_axis(lambda r: np.convolve(r, k, "same"), 1, a)

def render(font, ch):
    im = Image.new("L", (PX * 2, PX * 2), 0)
    ImageDraw.Draw(im).text((PX // 2, PX * 1.3), ch, font=font, fill=255, anchor="ls")
    a = np.asarray(im) > 127
    return a, PX // 2, PX * 1.3

def measure(path, wght=None):
    f = ImageFont.truetype(path, PX)
    if wght is not None:
        try:
            f.set_variation_by_axes([float(wght)])
        except Exception:
            pass
    d = {"l": [], "r": [], "t": [], "b": [], "ink": []}
    for ch in STATS:
        a, ox, oy = render(f, ch)
        ys, xs = np.nonzero(a)
        if not len(xs):
            continue
        d["l"].append((xs.min() - ox) / PX); d["r"].append((xs.max() + 1 - ox) / PX)
        d["t"].append((oy - ys.min()) / PX); d["b"].append((ys.max() + 1 - oy) / PX)
        d["ink"].append(a.sum() / PX / PX)
    shapes = {}
    for ch in SAMPLE:
        a, _, _ = render(f, ch)
        ys, xs = np.nonzero(a)
        if not len(xs):
            continue
        c = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.uint8) * 255
        shapes[ch] = np.asarray(Image.fromarray(c).resize((G, G), Image.BILINEAR), np.float32) / 255
    return {k: round(st.median(v), 4) for k, v in d.items() if v}, shapes

def corr(a, b):
    a, b = blur(a).ravel(), blur(b).ravel()
    a, b = a - a.mean(), b - b.mean()
    return float((a @ b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))

if __name__ == "__main__":
    tstats = json.load(open(sys.argv[1]))
    tz = np.load(sys.argv[1] + ".shapes.npz")
    tshapes = {}
    for k in tz.files:
        f, c = k.split("\t"); tshapes.setdefault(f, {})[c] = tz[k]
    cands = {}
    for spec in sys.argv[3:]:
        path, _, w = spec.partition(":")
        name = path.rsplit("/", 1)[-1].rsplit(".", 1)[0] + (f"@{w}" if w else "")
        stats, shapes = measure(path, w or None)
        cands[name] = {"path": path, "wght": float(w) if w else None, "stats": stats, "shapes": shapes}
    out = {}
    for tf, ts in tshapes.items():
        if len(ts) < 8 or tf not in tstats:
            continue
        rows = []
        for cn, c in cands.items():
            common = [ch for ch in ts if ch in c["shapes"]]
            if len(common) < 8:
                continue
            shape = st.mean(corr(ts[ch], c["shapes"][ch]) for ch in common)
            # 굵기 차이: 먹 비율을 크기 보정(먹 상자 넓이 비) 후 비교
            t, s = tstats[tf], c["stats"]
            area_t = (t["r"] - t["l"]) * (t["t"] + t["b"]); area_s = (s["r"] - s["l"]) * (s["t"] + s["b"])
            dens_t, dens_s = t["ink"] / area_t, s["ink"] / area_s
            rows.append({"cand": cn, "shape": round(shape, 4), "density_ratio": round(dens_s / dens_t, 3)})
        rows.sort(key=lambda r: -(r["shape"] - 0.6 * abs(np.log(r["density_ratio"]))))
        out[tf] = {"target": tstats[tf], "ranking": rows[:6]}
    json.dump({"candidates": {k: {"path": v["path"], "wght": v["wght"], "stats": v["stats"]} for k, v in cands.items()},
               "targets": out}, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
    for tf, v in sorted(out.items(), key=lambda x: -x[1]["target"]["n"])[:40]:
        print(f"{tf:20s}", "  ".join(f"{r['cand']}({r['shape']:.2f},{r['density_ratio']:.2f})" for r in v["ranking"][:4]))
