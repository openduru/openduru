#!/usr/bin/env python3
"""워드 정답 PDF와 오픈두루 PDF의 줄 위치를 글자로 짝지어, 줄마다 세로 위치 차이(pt)를 잰다.
쓰는 법: python3 -I line-drift.py <word.pdf> <ours.pdf> [--pages N] [--json out.json]
결과: 쪽마다 짝지은 줄 수, 첫 줄 차이, 줄당 평균 증가(기울기), 큰 계단(문단 간격 차이로 보이는 곳)."""
import sys, subprocess, re, json, html, difflib
def lines(pdf, maxp):
    """쪽마다 줄 목록. y는 글자 기준선(위에서 잰 pt): 글꼴마다 다른 bbox가 아니라 실제 놓인 자리를 견준다."""
    try:
        return lines_baseline(pdf, maxp)
    except Exception:
        return lines_bbox(pdf, maxp)
def lines_baseline(pdf, maxp):
    from pdfminer.high_level import extract_pages
    from pdfminer.layout import LTChar, LTTextLineHorizontal, LAParams
    import collections
    pages = []
    for page in extract_pages(pdf, maxpages=maxp, laparams=LAParams()):
        H = page.height; ls = []
        def walk(o):
            if isinstance(o, LTTextLineHorizontal):
                cs = [c for c in o if isinstance(c, LTChar)]
                t = o.get_text().strip()
                if cs and t:
                    base = collections.Counter(round(H - c.matrix[5], 1) for c in cs if c.get_text().strip()).most_common(1)
                    if base:
                        ls.append({'t': t, 'x': o.x0, 'y': base[0][0], 'h': o.height})
                return
            try:
                for x in o: walk(x)
            except TypeError: pass
        walk(page)
        ls.sort(key=lambda l: (round(l['y'], 0), l['x']))
        pages.append(ls)
    return pages
def lines_bbox(pdf, maxp):
    x = subprocess.run(['pdftotext', '-bbox-layout', '-l', str(maxp), pdf, '-'], capture_output=True, text=True, errors='replace').stdout
    pages = []
    for pg in re.findall(r'<page [^>]*>(.*?)</page>', x, re.S):
        ls = []
        for m in re.finditer(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</line>', pg, re.S):
            words = [html.unescape(w) for w in re.findall(r'<word [^>]*>(.*?)</word>', m.group(5))]
            t = ' '.join(words).strip()
            if t: ls.append({'t': t, 'x': float(m.group(1)), 'y': float(m.group(4)), 'h': float(m.group(4)) - float(m.group(2))})
        ls.sort(key=lambda l: (round(l['y'], 0), l['x']))
        pages.append(ls)
    return pages
def norm(t): return re.sub(r'\s+', '', t)
def compare(wpdf, opdf, maxp=50):
    W, O = lines(wpdf, maxp), lines(opdf, maxp)
    # 모든 쪽의 줄을 이어 붙여 글자로 짝짓는다(쪽이 밀려도 짝지을 수 있게)
    wl = [(p, l) for p, ls in enumerate(W) for l in ls]; ol = [(p, l) for p, ls in enumerate(O) for l in ls]
    sm = difflib.SequenceMatcher(None, [norm(l['t']) for _, l in wl], [norm(l['t']) for _, l in ol], autojunk=False)
    pairs = []
    for a, b, n in sm.get_matching_blocks():
        for k in range(n): pairs.append((wl[a + k], ol[b + k]))
    return W, O, pairs
if __name__ == '__main__':
    w, o = sys.argv[1], sys.argv[2]
    W, O, pairs = compare(w, o)
    same_page = [(a, b) for a, b in pairs if a[0] == b[0]]
    print(f'줄: 워드 {sum(map(len, W))}, 오픈두루 {sum(map(len, O))}, 글자로 짝지음 {len(pairs)}, 같은 쪽 {len(same_page)}')
    prev = None
    for (wp, wl), (op, ol) in pairs[:80]:
        d = ol['y'] - wl['y'] if wp == op else None
        step = '' if prev is None or d is None else f'{d - prev:+.1f}'
        print(f"{wp+1}/{op+1} y {wl['y']:.1f}→{ol['y']:.1f} d={'' if d is None else f'{d:+.1f}'} {step:>6}  h {wl['h']:.1f}/{ol['h']:.1f}  {wl['t'][:40]}")
        prev = d
