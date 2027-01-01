#!/usr/bin/env python3
"""무료(OFL) 글꼴을 바탕으로, 한글 정품 글꼴과 글자 폭·크기·기준선이 맞는 '대체 글꼴'을 만든다.

정품 글꼴 파일은 읽지도 넣지도 않는다. 쓰는 것은
  ① rhwp 엔진이 공개한 글자 전진 폭(extract_metrics.py 결과)
  ② 정품 한글이 만든 PDF를 그림으로 재어 얻은 먹 크기 통계(measure_pdf.py 결과, 숫자 몇 개)
뿐이다. 윤곽선은 모두 바탕 글꼴의 것을 늘이고 줄이기만 한다.

사용:
  build_font.py --base 바탕.ttf [--wght 400] --metrics metrics.json --face "휴먼명조|"
                --target-stats target.json --target "휴먼명조" --family "OpenDuru Myeongjo"
                --out 출력.ttf
"""
import argparse, json, math, statistics as st
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

ap = argparse.ArgumentParser()
ap.add_argument("--base", required=True); ap.add_argument("--wght", type=float)
ap.add_argument("--metrics", help="rhwp 폭 표(extract_metrics.py). --use-rhwp-widths일 때만 씀")
ap.add_argument("--face", help="rhwp 폭 표의 글꼴 이름")
ap.add_argument("--use-rhwp-widths", action="store_true",
                help="PDF에서 재지 못한 글자에 rhwp 표의 폭을 쓴다(기본은 쓰지 않음: 배포용은 PDF 실측 폭만)")
ap.add_argument("--target-stats", required=True, nargs="+"); ap.add_argument("--target", required=True)
ap.add_argument("--family", required=True); ap.add_argument("--out", required=True)
ap.add_argument("--clamp", type=float, default=0.2, help="라틴 글자 가로 늘임·줄임 한도(±비율)")
a = ap.parse_args()

import sys, os
sys.path.insert(0, os.path.dirname(__file__))
from measure_font import measure  # 같은 기준으로 바탕 글꼴을 잰다

face = json.load(open(a.metrics))[a.face] if a.use_rhwp_widths else {"em": 1000, "ranges": [], "hangul": None}
tstats = None
for p in a.target_stats:
    d = json.load(open(p))
    if a.target in d and (tstats is None or d[a.target]["n"] > tstats["n"]):
        tstats = d[a.target]
if not tstats:
    sys.exit(f"정품 통계에 {a.target} 없음")
bstats, _ = measure(a.base, a.wght)

font = TTFont(a.base)
if "fvar" in font:
    from fontTools.varLib import instancer
    axes = {ax.axisTag: ax.defaultValue for ax in font["fvar"].axes}
    if a.wght is not None:
        axes["wght"] = a.wght
    font = instancer.instantiateVariableFont(font, axes, updateFontNames=False)
upem = font["head"].unitsPerEm
cmap = font.getBestCmap()
gs = font.getGlyphSet()
glyf, hmtx = font["glyf"], font["hmtx"]

measured = tstats.get("adv", {})

def target_width(cp):
    """정품 전진 폭(em 비율). ① 정품 PDF 글자 위치에서 잰 값 ② (선택) rhwp 표 ③ 모르면 None."""
    if 0xAC00 <= cp <= 0xD7A3 and "가" in measured:
        return measured["가"]
    if chr(cp) in measured and not 0xAC00 <= cp <= 0xD7A3:
        return measured[chr(cp)]
    em = face["em"]
    if 0xAC00 <= cp <= 0xD7A3 and face.get("hangul"):
        h = face["hangul"]; i = cp - 0xAC00
        cho, jung, jong = i // 588, (i % 588) // 28, i % 28
        _, jg, gg = h["groups"]
        gi = h["cho"][cho] * jg * gg + h["jung"][jung] * gg + h["jong"][jong]
        return h["widths"][gi] / em if gi < len(h["widths"]) else None
    for s, e, ws in face["ranges"]:
        if s <= cp <= e and cp - s < len(ws) and ws[cp - s] > 0:
            return ws[cp - s] / em
    return None

# 한글: 먹 상자를 정품 통계에 맞춘다(가로·세로 따로 늘임, 기준선 맞춤)
t, b = tstats, bstats
hsx = (t["r"] - t["l"]) / (b["r"] - b["l"])
hsy = (t["t"] + t["b"]) / (b["t"] + b["b"])
htx = (t["l"] - b["l"] * hsx) * upem
hty = (hsy * b["b"] - t["b"]) * upem

def redraw(gname, m):
    rec = DecomposingRecordingPen(gs)
    gs[gname].draw(rec)
    pen = TTGlyphPen(None)
    rec.replay(TransformPen(pen, m))
    g = pen.glyph()
    g.recalcBounds(glyf) if hasattr(g, "recalcBounds") else None
    return g

done, seen = 0, set()
new = {}
for cp, gname in cmap.items():
    if gname in seen:
        continue
    tw = target_width(cp)
    hangul = 0xAC00 <= cp <= 0xD7A3 or 0x3131 <= cp <= 0x318E or 0x1100 <= cp <= 0x11FF
    seen.add(gname)
    adv0 = hmtx[gname][0]
    if hangul:
        adv = round((tw if tw else 1.0) * upem)
        m = (hsx, 0, 0, hsy, htx, hty)
    elif tw is None:
        # 폭을 모르는 글자: 한글과 같은 세로 비율로 고르게 줄이거나 늘려 크기·기준선만 맞춘다
        adv = round(adv0 * hsy)
        m = (hsy, 0, 0, hsy, 0, hty)
    else:
        adv = round(tw * upem)
        sx = adv / adv0 if adv0 else 1.0
        sxc = min(max(sx, 1 - a.clamp), 1 + a.clamp)
        dx = (adv - adv0 * sxc) / 2  # 한도에 걸리면 남는 폭을 양쪽에 나눈다
        m = (sxc, 0, 0, hsy, dx, hty)
    new[gname] = (redraw(gname, m), adv)
    done += 1

for gname, (g, adv) in new.items():
    glyf[gname] = g
    g.recalcBounds(glyf)
    hmtx[gname] = (adv, getattr(g, "xMin", 0))

# 힌트는 늘인 윤곽과 맞지 않으므로 없앤다. 자간 조정(kern/GPOS)도 정품 폭과 어긋나므로 뺀다.
for tag in ("fpgm", "prep", "cvt ", "hdmx", "LTSH", "VDMX", "kern", "GPOS", "STAT"):
    if tag in font:
        del font[tag]
for gname in glyf.keys():
    g = glyf[gname]
    if hasattr(g, "program"):
        from fontTools.ttLib.tables import ttProgram
        g.program = ttProgram.Program(); g.program.fromBytecode(b"")

# 이름 바꾸기: 바탕 글꼴의 예약 이름(OFL Reserved Font Name)과 정품 이름을 쓰지 않는다
name = font["name"]
base_copy = name.getDebugName(0) or ""
ps = a.family.replace(" ", "") + "-Regular"
for rec in list(name.names):
    if rec.nameID in (1, 2, 3, 4, 6, 16, 17, 21, 22):
        name.removeNames(nameID=rec.nameID)
for nid, val in ((1, a.family), (2, "Regular"), (3, f"{ps};openduru-fontmatch"), (4, a.family), (6, ps)):
    name.setName(val, nid, 3, 1, 0x409); name.setName(val, nid, 1, 0, 0)
name.setName(base_copy + " / Modified Version by the OpenDuru project (metrics adjusted).", 0, 3, 1, 0x409)
name.setName(f"Derived from {os.path.basename(a.base)} under the SIL Open Font License 1.1. "
             "Advance widths follow public metric data; no outlines from other fonts are included.", 10, 3, 1, 0x409)
font["OS/2"].usWeightClass = 400
font["head"].macStyle = 0
font.save(a.out)
print(f"{a.out}: {done} glyphs, hangul sx={hsx:.3f} sy={hsy:.3f} tx={htx:.0f} ty={hty:.0f} upem={upem}")
