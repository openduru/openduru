#!/usr/bin/env python3
"""YuNet(face_detection_yunet_2023mar.onnx, MIT)에서 우리 엔진이 쓰는 수만 차례대로 꺼낸다.
쓰는 법: python3 tools/faces/make-weights.py yunet.onnx engines/faces/src/yunet.bin
필요한 것: pip install onnx. 눈·코·입 자리(kps)는 쓰지 않아 뺀다."""
import hashlib, sys
import onnx
from onnx import numpy_helper

raw = open(sys.argv[1], 'rb').read()
assert hashlib.sha256(raw).hexdigest() == '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4', '아는 모델 파일이 아님'
g = onnx.load_from_string(raw).graph
w = {i.name: numpy_helper.to_array(i) for i in g.initializer}
out, n = b'', 0
for node in g.node:
    if node.op_type != 'Conv' or 'kps' in node.input[1]: continue
    if node.output[0] in {i for x in g.node if x.op_type == 'Conv' and 'kps' in x.input[1] for i in x.output}: continue
    for k in node.input[1:3]: out += w[k].astype('<f4').tobytes()
    print(n, node.input[0], '->', node.output[0], w[node.input[1]].shape); n += 1
open(sys.argv[2], 'wb').write(out)
print(len(out) // 4, '개')
