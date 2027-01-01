"""워드 PDF ↔ 오픈두루 PDF 줄 위치 차이를 문서마다 모은다.
사용: WORD_DIR=<워드변환 PDF 폴더> python3 drift-batch.py <오픈두루 PDF 폴더> <결과.json>"""
import sys, os, json, subprocess, statistics
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib.util
spec = importlib.util.spec_from_file_location('ld', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'line-drift.py')); ld = importlib.util.module_from_spec(spec); spec.loader.exec_module(ld)
D = os.environ.get('WORD_DIR', '/mnt/project-files/openduru-corpus/docx/word-0.5'); O = sys.argv[1]; out = sys.argv[2]
kinds = json.load(open(os.environ['WORD_FONTS'])) if os.environ.get('WORD_FONTS') else {}
res = {}
for f in sorted(os.listdir(D)):
    if not f.endswith(' (워드변환).pdf'): continue
    stem = f[:-len(' (워드변환).pdf')]
    ours = os.path.join(O, stem + '.pdf')
    if not os.path.exists(ours): continue
    try: W, Ol, pairs = ld.compare(os.path.join(D, f), ours, 30)
    except Exception as e: continue
    sp = [(a, b) for a, b in pairs if a[0] == b[0]]
    ds = [b[1]['y'] - a[1]['y'] for a, b in sp]
    steps = []
    for k in range(1, len(sp)):
        if sp[k][0][0] == sp[k-1][0][0]:
            steps.append((round(ds[k] - ds[k-1], 1), sp[k][0][1]['t'][:30], round(sp[k][0][1]['y'] - sp[k-1][0][1]['y'], 1)))
    firsts = {}
    for (a, b), d in zip(sp, ds): firsts.setdefault(a[0], d)
    res[stem] = {'kind': kinds.get(stem, {}).get('kind'), 'lines_w': sum(map(len, W)), 'pairs': len(pairs), 'same_page': len(sp),
                 'first_d': [round(v, 1) for v in firsts.values()][:6],
                 'med_step': round(statistics.median([s[0] for s in steps]), 2) if steps else None,
                 'mean_step': round(statistics.mean([s[0] for s in steps]), 2) if steps else None,
                 'big_steps': [s for s in steps if abs(s[0]) >= 2][:12],
                 'mean_abs_d': round(statistics.mean([abs(x) for x in ds]), 2) if ds else None,
                 'within2': round(sum(1 for x in ds if abs(x) <= 2) / max(1, sum(map(len, W))), 3)}
json.dump(res, open(out, 'w'), ensure_ascii=False, indent=1)
print(len(res))
