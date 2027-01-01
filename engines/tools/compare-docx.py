#!/usr/bin/env python3
"""워드 정답 PDF ↔ 오픈두루 워드 엔진(odocx) PDF를 쪽마다 견준다.

쓰는 법:
  python3 -I compare-docx.py <키트 결과 폴더(풀어 둔 zip들)> <결과 폴더> --odocx <odocx 경로> \
      --fonts <대체 글꼴 폴더> --map <docx/font-map.json> [--subst <src/font-subst-map.json>] [--dpi 100]

키트 결과 폴더에는 "이름.docx"와 "이름 (워드변환).pdf"가 들어 있다(하위 폴더 포함).
결과: results.json, report.md, 어긋난 쪽 나란히 그림(정품 | 오픈두루 | 겹침).
다른 픽셀 비율 = 한쪽에만 잉크가 있는 픽셀 ÷ 두 그림 잉크의 합집합(2px 여유). 오픈두루 호환성 시험과 같은 잣대.
"""
import argparse, glob, json, os, re, shutil, subprocess, sys, tempfile, time
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--odocx', required=True)
ap.add_argument('--fonts', action='append', default=[])
ap.add_argument('--map'); ap.add_argument('--subst')
ap.add_argument('--installed', action='append', default=[], help='이 PC의 글꼴 폴더(윈도우 앱처럼 깔린 글꼴 먼저)')
ap.add_argument('--dpi', type=int, default=100)
ap.add_argument('--save-max', type=int, default=4, help='문서마다 남길 나란히 그림 수')
ap.add_argument('--th', type=float, default=0.15, help='이보다 다르면 "다름"')
ap.add_argument('--keep', help='오픈두루 PDF를 "문서이름.pdf"로 남길 폴더')
ap.add_argument('--only', help='이름에 이 글자가 든 문서만')
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)
imgdir = os.path.join(a.out, 'images'); os.makedirs(imgdir, exist_ok=True)
try:
    FONT = ImageFont.truetype('/usr/share/fonts/truetype/nanum/NanumGothic.ttf', 16)
except Exception:
    FONT = ImageFont.load_default()

def raster(pdf, prefix):
    subprocess.run(['pdftoppm', '-r', str(a.dpi), '-gray', '-png', pdf, prefix], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)
    files = glob.glob(prefix + '-*.png')
    return {int(re.findall(r'-(\d+)\.png$', f)[0]): f for f in files}

def ink(img, size):
    return img.convert('L').resize(size, Image.BILINEAR).point(lambda v: 255 if v < 200 else 0)

def diff(pa, pb):
    a_, b_ = Image.open(pa), Image.open(pb)
    A, B = ink(a_, a_.size), ink(b_, a_.size)
    Ad, Bd = A.filter(ImageFilter.MaxFilter(5)), B.filter(ImageFilter.MaxFilter(5))
    oa, ob = ImageChops.subtract(A, Bd), ImageChops.subtract(B, Ad)
    cnt = lambda im: im.histogram()[255]
    u = cnt(ImageChops.lighter(A, B))
    return (round((cnt(oa) + cnt(ob)) / u, 3) if u else 0.0), (a_, b_, A, B)

def sbs(name, p, a_, b_, A, B):
    w, h = a_.size
    b2 = b_.convert('RGB').resize((w, h)); Bs = B.resize((w, h))
    ov = Image.new('RGB', (w, h), 'white')
    ov.paste((230, 40, 40), mask=ImageChops.subtract(A, Bs)); ov.paste((40, 90, 230), mask=ImageChops.subtract(Bs, A))
    ov.paste((0, 0, 0), mask=ImageChops.multiply(A, Bs))
    W = Image.new('RGB', (w * 3 + 20, h + 26), 'white')
    W.paste(a_.convert('RGB'), (0, 26)); W.paste(b2, (w + 10, 26)); W.paste(ov, (2 * w + 20, 26))
    d = ImageDraw.Draw(W)
    d.text((5, 4), f'{p}쪽 정품 워드', fill='black', font=FONT)
    d.text((w + 15, 4), '오픈두루 워드 엔진', fill='black', font=FONT)
    d.text((2 * w + 25, 4), '빨강=워드만 파랑=오픈두루만', fill='black', font=FONT)
    fn = re.sub(r'[\\/:*?"<>|]', '_', f'{name}.p{p:03d}.jpg')
    W.save(os.path.join(imgdir, fn), quality=80)
    return fn

pairs = []
for docx in sorted(glob.glob(os.path.join(a.src, '**', '*.docx'), recursive=True)):
    stem = os.path.splitext(os.path.basename(docx))[0]
    ref = os.path.join(os.path.dirname(docx), f'{stem} (워드변환).pdf')
    if a.only and a.only not in stem: continue
    pairs.append((stem, docx, ref if os.path.exists(ref) else None))

results = []
tmp = tempfile.mkdtemp(prefix='odocx-cmp-')
try:
    for k, (stem, docx, ref) in enumerate(pairs, 1):
        print(f'[{k}/{len(pairs)}] {stem}', flush=True)
        r = {'name': stem, 'word_pdf': bool(ref)}
        ours = os.path.join(tmp, f'{k}.pdf')
        cmd = [a.odocx, 'render', docx, ours]
        for f in a.fonts: cmd += ['--fonts', f]
        for f in a.installed: cmd += ['--installed', f]
        if a.map: cmd += ['--map', a.map]
        if a.subst: cmd += ['--subst', a.subst]
        t0 = time.time()
        try:
            cp = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
        except subprocess.TimeoutExpired:
            r['error'] = '5분 넘게 걸려 멈춤'; results.append(r); continue
        r['seconds'] = round(time.time() - t0, 2)
        if cp.returncode != 0:
            r['error'] = (cp.stderr or cp.stdout).strip()[-300:]; results.append(r); continue
        try:
            info = json.loads(cp.stdout.strip().splitlines()[-1]); r['diagnostics'] = info.get('diagnostics', [])[:20]
        except Exception:
            pass
        if a.keep:
            os.makedirs(a.keep, exist_ok=True); shutil.copy(ours, os.path.join(a.keep, stem + '.pdf'))
        if not ref:
            results.append(r); continue
        W = raster(ref, os.path.join(tmp, f'{k}-w')); O = raster(ours, os.path.join(tmp, f'{k}-o'))
        r['pages_word'], r['pages_ours'] = len(W), len(O)
        pages = []
        for p in sorted(W):
            if p not in O: pages.append({'p': p, 'pix': None}); continue
            v, imgs = diff(W[p], O[p]); pages.append({'p': p, 'pix': v, '_imgs': imgs})
        scored = [x for x in pages if x['pix'] is not None]
        r['same_pages'] = sum(1 for x in scored if x['pix'] <= a.th)
        r['median_pix'] = sorted(x['pix'] for x in scored)[len(scored) // 2] if scored else None
        for x in sorted(scored, key=lambda x: -x['pix'])[:a.save_max]:
            if x['pix'] > a.th: x['image'] = sbs(stem, x['p'], *x['_imgs'])
        for x in pages: x.pop('_imgs', None)
        r['pages'] = pages
        results.append(r)
        for f in glob.glob(os.path.join(tmp, f'{k}-*.png')): os.remove(f)
finally:
    shutil.rmtree(tmp, ignore_errors=True)

json.dump(results, open(os.path.join(a.out, 'results.json'), 'w'), ensure_ascii=False, indent=1)
ok = [r for r in results if 'pages_word' in r]
tot_w = sum(r['pages_word'] for r in ok); tot_same = sum(r['same_pages'] for r in ok)
same_count = sum(1 for r in ok if r['pages_word'] == r['pages_ours'])
lines = ['# 워드 정답 ↔ 오픈두루 워드 엔진 쪽 비교', '',
         f'- 문서 {len(results)}개, 워드 PDF 있는 문서 {len(ok)}개, 엔진 실패 {sum(1 for r in results if "error" in r)}개',
         f'- 쪽 수가 같은 문서: {same_count}/{len(ok)}',
         f'- 거의 같은 쪽(다른 픽셀 {a.th:.0%} 이하): {tot_same}/{tot_w}', '',
         '| 문서 | 쪽(워드/오픈두루) | 거의 같은 쪽 | 다른 픽셀 중앙값 | 비고 |', '|---|---|---|---|---|']
for r in results:
    if 'error' in r:
        lines.append(f"| {r['name']} | - | - | - | 실패: {r['error'][:80]} |"); continue
    if 'pages_word' not in r:
        lines.append(f"| {r['name']} | - | - | - | 워드 PDF 없음 |"); continue
    lines.append(f"| {r['name']} | {r['pages_word']}/{r['pages_ours']} | {r['same_pages']}/{r['pages_word']} | {r['median_pix']} | |")
open(os.path.join(a.out, 'report.md'), 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines[:6]))
