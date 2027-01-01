// 글자 읽기를 돌리는 부품(PC): 그래픽 가속(WebGPU)과 CPU를 모두 할 수 있다. 휴대폰은 vite.config.js가 runtime-cpu.js로 바꿔 담는다
import * as ort from '../../vendor/onnxruntime/ort.jspi.bundle.min.mjs';
import wasm from '../../vendor/onnxruntime/ort-wasm-simd-threaded.jspi.wasm?url';
export { ort, wasm }; export const canGpu = true;
