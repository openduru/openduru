#!/usr/bin/env python3
"""PDF 한 줄 고치기 시험: 문서마다 1쪽에서 한글 두 글자 낱말을 골라, 같은 쪽에 있는 다른 두 글자로 바꿔 본다(1단계)
그리고 문서에 없는 글자로도 바꿔 본다(2·3·4단계 판단). 바뀐 곳이 그 줄뿐인지(odpdf의 확인)를 센다.
쓰는 법: python3 -I edit-trial.py <odpdf> <PDF 폴더> <결과.json> --fonts DIR --subst MAP [--limit N]
"""
import argparse, glob, json, os, random, re, subprocess, tempfile
ap = argparse.ArgumentParser(); ap.add_argument('odpdf'); ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--fonts', action='append', default=[]); ap.add_argument('--subst', action='append', default=[]); ap.add_argument('--limit', type=int, default=30)
a = ap.parse_args(); random.seed(7)
extra = sum([['--fonts', f] for f in a.fonts], []) + sum([['--subst', s] for s in a.subst], [])
tmp = tempfile.mkdtemp()
res = []
for pdf in sorted(glob.glob(os.path.join(a.src, '*.pdf')))[:a.limit]:
    r = {'file': os.path.basename(pdf)}
    try:
        lines = json.loads(subprocess.run([a.odpdf, 'lines', pdf, '--page', '1'], capture_output=True, text=True, timeout=120).stdout)['lines']
    except Exception as e:
        r['error'] = f'lines: {e}'; res.append(r); continue
    words = []
    for l in lines:
        for w in re.findall(r'[가-힣]{2}', l['text']):
            words.append(w)
    if len(set(words)) < 2: r['skip'] = '한글 두 글자 낱말이 모자람'; res.append(r); continue
    find = random.choice(words)
    pool = set(''.join(words))
    rep1 = ''.join(random.sample(sorted(pool), 2))
    for name, rep in [('same_font', rep1), ('new_glyph', '뷁쀍')]:
        cp = subprocess.run([a.odpdf, 'edit', pdf, os.path.join(tmp, 'o.pdf'), '--page', '1', '--find', find, '--replace', rep,
                             '--accept-look-change', '--allow-wider'] + extra, capture_output=True, text=True, timeout=300)
        try: j = json.loads(cp.stdout.strip().splitlines()[-1])
        except Exception: j = {'status': 'crash', 'stderr': cp.stderr[-200:]}
        r[name] = {'find': find, 'replace': rep, 'status': j.get('status'), 'tier': j.get('tier'), 'only_this_line': (j.get('check') or {}).get('only_this_line'), 'message': j.get('message') or j.get('error')}
    res.append(r)
json.dump(res, open(a.out, 'w'), ensure_ascii=False, indent=1)
from collections import Counter
for k in ['same_font', 'new_glyph']:
    c = Counter((x[k]['status'], x[k]['tier']) for x in res if k in x)
    print(k, dict(c))
print('only_this_line false:', sum(1 for x in res for k in ['same_font', 'new_glyph'] if k in x and x[k]['only_this_line'] is False))
