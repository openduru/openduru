# 대체 글꼴 효과 비교(fontdemo.mjs 결과 a/b 그림과 정품 PDF 쪽). 사용: compare.py <정품 PDF> <쪽들> <폴더>
import sys, subprocess, numpy as np
from PIL import Image, ImageFilter
pdf, pages, d = sys.argv[1], [int(x) for x in sys.argv[2].split(',')], sys.argv[3]
def load(p, size=None):
    im = Image.open(p).convert('L')
    if size: im = im.resize(size, Image.BILINEAR)
    return im
res = []
for p in pages:
    subprocess.run(['pdftoppm', '-r', '150', '-f', str(p), '-l', str(p), '-png', '-singlefile', pdf, f'{d}/han-{p}'], check=True)
    han = load(f'{d}/han-{p}.png')
    row = [p]
    for tag in 'ab':
        try: im = load(f'{d}/{tag}-{p}.png', han.size)
        except FileNotFoundError: continue
        A = 255 - np.asarray(han.filter(ImageFilter.GaussianBlur(1.2)), np.float32)
        B = 255 - np.asarray(im.filter(ImageFilter.GaussianBlur(1.2)), np.float32)
        A -= A.mean(); B -= B.mean()
        c = float((A * B).sum() / (np.linalg.norm(A) * np.linalg.norm(B)))
        ha, hb = np.asarray(han) < 128, np.asarray(im) < 128
        iou = (ha & hb).sum() / max(1, (ha | hb).sum())
        row += [tag, round(c, 4), round(float(iou), 4), round(hb.sum() / max(1, ha.sum()), 3)]
    res.append(row); print(*row)
