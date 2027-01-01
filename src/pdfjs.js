// pdf.js를 한곳에서 불러온다. 일꾼(Worker) 주소를 채움(polyfills)이 먼저 도는 pdf-worker.js로 맞춘다.
// (오래된 WebView2·크로미움에는 pdf.js 일꾼이 쓰는 Uint8Array.toHex, Math.sumPrecise 등이 없다)
// 문서마다 일꾼을 새로 만드는 pdf.js 기본 방식을 그대로 쓴다(일꾼 하나를 나눠 쓰면 문서를 닫을 때 다른 문서가 끊길 수 있다).
import * as lib from 'pdfjs-dist';
import workerUrl from './pdf-worker.js?worker&url';

lib.GlobalWorkerOptions.workerSrc = workerUrl;

// 글꼴을 넣지 않은 PDF와 스캔 문서(JBIG2·JPEG2000)를 풀 때 쓰는 자료. tools/vite/pdfjs-assets.js가 앱에 넣는다
const at = (dir) => new URL(`pdfjs/${dir}/`, document.baseURI).href;
const pdfjs = { ...lib, getDocument: (o) => lib.getDocument({ cMapUrl: at('cmaps'), cMapPacked: true, standardFontDataUrl: at('standard_fonts'), wasmUrl: at('wasm'), iccUrl: at('iccs'), ...o }) };
export default pdfjs;
export { pdfjs };
