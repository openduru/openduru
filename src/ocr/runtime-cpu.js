// 글자 읽기를 돌리는 부품(휴대폰): 오래된 웹뷰에서도 도는 CPU 판
import * as ort from '../../vendor/onnxruntime/ort.wasm.bundle.min.mjs';
import wasm from '../../vendor/onnxruntime/ort-wasm-simd-threaded.wasm?url';
export { ort, wasm }; export const canGpu = false;
