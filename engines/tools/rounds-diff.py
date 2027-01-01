"""두 차례 비교 결과(compare-docx results.json + drift-batch json)를 문서마다 견준다.
사용: python3 rounds-diff.py 전.results.json 전.drift.json 후.results.json 후.drift.json"""
import json, sys, statistics
# usage: rounds-diff.py base_cmp_results base_drift new_cmp_results new_drift
bc, bd, nc, nd = [json.load(open(p)) for p in sys.argv[1:5]]
bc = {r['name']: r for r in bc}; nc = {r['name']: r for r in nc}
def score(r):
    if 'pages_word' not in r: return None
    pix = [p['pix'] for p in r['pages'] if p['pix'] is not None]
    return dict(pm=r['pages_word'] == r['pages_ours'], same=r['same_pages'], mean=statistics.mean(pix) if pix else 1.0, pw=r['pages_word'], po=r['pages_ours'])
better = worse = 0; rows = []
for k in sorted(nc):
    a, b = score(bc.get(k, {})) if k in bc else None, score(nc[k])
    if not a or not b: continue
    da, db = bd.get(k, {}), nd.get(k, {})
    w2a, w2b = da.get('within2') or 0, db.get('within2') or 0
    flags = []
    if a['pm'] and not b['pm']: flags.append('쪽수 틀어짐')
    if b['same'] < a['same']: flags.append(f"같은쪽 {a['same']}→{b['same']}")
    if b['mean'] > a['mean'] + 0.02: flags.append(f"픽셀 {a['mean']:.3f}→{b['mean']:.3f}")
    if w2b < w2a - 0.05: flags.append(f"줄일치 {w2a}→{w2b}")
    good = []
    if b['pm'] and not a['pm']: good.append('쪽수 맞음')
    if b['same'] > a['same']: good.append(f"같은쪽 {a['same']}→{b['same']}")
    if b['mean'] < a['mean'] - 0.02: good.append(f"픽셀 {a['mean']:.3f}→{b['mean']:.3f}")
    if w2b > w2a + 0.05: good.append(f"줄일치 {w2a}→{w2b}")
    if flags: worse += 1; rows.append(('나빠짐', k, flags, good))
    elif good: better += 1; rows.append(('좋아짐', k, good, []))
def tot(c):
    s = [score(r) for r in c.values()]; s = [x for x in s if x]
    return sum(x['pm'] for x in s), sum(x['same'] for x in s), sum(x['pw'] for x in s)
def w2(d): return round(statistics.mean([v.get('within2') or 0 for v in d.values()]), 3)
print('전:', tot(bc), '줄일치 평균', w2(bd)); print('후:', tot(nc), '줄일치 평균', w2(nd))
print('좋아진 문서', better, '나빠진 문서', worse)
for r in rows: print(*r)
