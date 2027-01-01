// pdf.js 일꾼(Worker). 오래된 WebView2에도 없는 최신 내장 함수(Uint8Array.toHex 등)를 일꾼 안에도 먼저 채운다.
// (일꾼은 본 화면과 따로 돌아서 본 화면의 채움이 닿지 않는다. 없으면 /ID 없는 PDF를 열 때 "toHex is not a function")
import './polyfills.js';
import 'pdfjs-dist/build/pdf.worker.min.mjs';
