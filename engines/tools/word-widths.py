#!/usr/bin/env python3
"""워드가 만든 PDF들에서 글꼴별 글자 전진 폭(em)을 재어 docx/word-widths.json을 만든다(클린룸: 출력물만 잰다).

사용: python3 -I word-widths.py <워드변환 PDF 폴더> <결과.json> [--fonts MalgunGothic,Batang,...]
- 글자마다 가장 많이 나온 폭을 쓰고, 두 번 넘게 본 글자만 넣는다.
- 한글 음절은 대개 모두 같은 폭이라 가장 흔한 값을 "hangul"로 따로 적는다(안 본 음절에 씀).
"""
import argparse, collections, json, os
from pdfminer.high_level import extract_pages
from pdfminer.layout import LTChar

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--fonts', default='MalgunGothic,MalgunGothicBold,Batang,BatangChe,Gulim,GulimChe,Dotum,DotumChe,NanumGothic,NanumGothicBold')
ap.add_argument('--pages', type=int, default=6)
a = ap.parse_args()
want = set(a.fonts.split(','))
W = collections.defaultdict(lambda: collections.defaultdict(collections.Counter))
for f in sorted(os.listdir(a.src)):
    if not f.lower().endswith('.pdf'): continue
    try:
        for page in extract_pages(os.path.join(a.src, f), maxpages=a.pages):
            def walk(o):
                if isinstance(o, LTChar):
                    t = o.get_text(); fn = o.fontname.split('+')[-1]
                    # 가로세로 같은 비율로 찍힌 글자만(장평·기울임 없는 것)
                    if fn in want and len(t) == 1 and o.size > 0 and abs(o.matrix[0] - o.matrix[3]) < 1e-3 and o.matrix[1] == 0:
                        W[fn][t][round(o.adv / o.size, 4)] += 1
                    return
                try:
                    for x in o: walk(x)
                except TypeError: pass
            walk(page)
    except Exception:
        pass
out = {}
for fn, chars in sorted(W.items()):
    w = {ch: c.most_common(1)[0][0] for ch, c in sorted(chars.items()) if sum(c.values()) >= 2}
    hg = collections.Counter(v for k, v in w.items() if '\uac00' <= k <= '\ud7a3')
    out[fn] = {'hangul': hg.most_common(1)[0][0] if hg else None, 'samples': sum(sum(c.values()) for c in chars.values()), 'w': w}
json.dump(out, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True)
for fn, v in out.items(): print(fn, '글자', len(v['w']), '한글', v['hangul'], '표본', v['samples'])
