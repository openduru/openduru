"""글자 읽기 자료를 앱에 담을 꼴로 바꾼다: python tools/ocr/pack.py 받은폴더 → public/ocr/{det,rec}.bin, keys.txt

받은 곳(Apache-2.0, 바꾼 것은 수를 반 크기로 적은 것뿐이다. 앱이 켤 때 ONNX로 되돌린다):
  det.onnx  huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx       e6f4fa85f00e168c862bc462aebca69eef9b3d3d  inference.onnx
  rec.onnx  huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx 5c6f574b8e2230adf4287b33e736d71b9fabd28e  inference.onnx, inference.yml → rec.yml
"""
import hashlib, os, re, struct, sys
import numpy as np

SHA = {'det': 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d', 'rec': '92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08'}
# 무게가 든 자리: 모델.graph(7).initializer(5) 와 모델.graph(7).node(1).attribute(5).t(5)
INTO = {(): {7}, (7,): {1, 5}, (7, 1): {5}, (7, 1, 5): {5}}

def varint(b, p):
    n = s = 0
    while True:
        c = b[p]; p += 1; n |= (c & 127) << s; s += 7
        if c < 128: return n, p
def fields(b, p, end):
    while p < end:
        k, p = varint(b, p); f, w = k >> 3, k & 7
        if w == 0: v, q = varint(b, p); yield f, v, p, q; p = q
        elif w == 2: n, p = varint(b, p); yield f, None, p, p + n; p += n
        else: q = p + (8 if w == 1 else 4); yield f, None, p, q; p = q
def weights(b, p, end, path=()):
    if path in ((7, 5), (7, 1, 5, 5)):
        t = list(fields(b, p, end)); kind = next((v for f, v, *_ in t if f == 2), 0)
        for f, _, a, z in t:
            if f == 9 and kind == 1 and z - a >= 256: yield a, z
        return
    for f, _, a, z in fields(b, p, end):
        if f in INTO.get(path, ()): yield from weights(b, a, z, path + (f,))

src = sys.argv[1]; out = os.path.join(os.path.dirname(__file__), '../../public/ocr'); os.makedirs(out, exist_ok=True)
for n, sha in SHA.items():
    b = open(f'{src}/{n}.onnx', 'rb').read(); assert hashlib.sha256(b).hexdigest() == sha, n
    parts, at, worst = [], 0, 0
    for a, z in sorted(weights(b, 0, len(b))):
        v = np.frombuffer(b[a:z], '<f4'); h = v.astype('<f2'); assert np.isfinite(h).all(), '반 크기로 적을 수 없는 수'
        worst = max(worst, float(np.abs(h.astype('<f4') - v).max())); parts += [(0, b[at:a]), (1, h.tobytes())]; at = z
    parts.append((0, b[at:]))
    # 'ODH1', 조각 수, 조각마다 (꼴, 바이트 수), 이어서 내용. 꼴 1은 반 크기 수
    data = b'ODH1' + struct.pack('<I', len(parts)) + b''.join(struct.pack('<II', k, len(d)) for k, d in parts) + b''.join(d for _, d in parts)
    open(f'{out}/{n}.bin', 'wb').write(data); print(n, len(b), '→', len(data), '가장 큰 차이', worst)
keys, on = [], False
for l in open(f'{src}/rec.yml', encoding='utf8'):
    l = l.rstrip('\r\n')
    if re.match(r'\s*character_dict:', l): on = True; continue
    if on:
        m = re.match(r'\s*- (.*)$', l)
        if not m: break
        k = m[1]
        if k[:1] == "'": k = k[1:-1].replace("''", "'")
        elif k[:1] == '"': k = k[1:-1].encode().decode('unicode_escape') if '\\' in k else k[1:-1]
        keys.append(k)
open(f'{out}/keys.txt', 'w', encoding='utf8', newline='\n').write('\n'.join(keys)); print('글자', len(keys), [k for k in keys if len(k) != 1][:9])
