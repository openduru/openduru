#!/usr/bin/env python3
"""우리 셈이 원래 모델과 같은지 볼 값을 만든다: python3 tools/faces/check.py yunet.onnx > engines/faces/src/check.txt
필요한 것: pip install onnxruntime numpy. 무늬는 lib.rs의 시험과 같다. 앞 다섯은 모든 칸의 합(확실한 정도는 0.01 이상만), 뒤 다섯은 가장 확실한 칸."""
import sys
import numpy as np, onnxruntime as ort
x, y = np.meshgrid(np.arange(640), np.arange(640))
rgb = [(x * 7 + y * 3) % 256, (x * y // 16) % 256, ((x - 320) ** 2 + (y - 320) ** 2) // 200 % 256]
s = ort.InferenceSession(sys.argv[1], providers=['CPUExecutionProvider'])
o = dict(zip([v.name for v in s.get_outputs()], s.run(None, {'input': np.stack(rgb[::-1])[None].astype('float32')})))
rows = []
for k in (8, 16, 32):
    n = 640 // k; b = o[f'bbox_{k}'][0]; r, c = np.divmod(np.arange(n * n), n)
    w, h = np.exp(b[:, 2]) * k, np.exp(b[:, 3]) * k
    rows.append(np.stack([(c + b[:, 0]) * k - w / 2, (r + b[:, 1]) * k - h / 2, w, h, np.sqrt(o[f'cls_{k}'][0, :, 0] * o[f'obj_{k}'][0, :, 0])], 1))
a = np.concatenate(rows).astype('float64')
small = a[:, 4] < 0.01; a[small, 4] = 0  # 아주 작은 값은 셈마다 끝자리가 달라 견주지 않는다
print(*a.sum(0), *a[a[:, 4].argmax()])
