import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pdfjsAssets } from './tools/vite/pdfjs-assets.js';
import { licenseFile } from './tools/licenses.mjs';
import { koreanToTable } from './tools/i18n/plugin.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// 안드로이드·iOS 앱(tauri android/ios)은 휴대폰 화면(mobile.html)으로 시작하고, 태블릿이면 PC 화면(index.html)으로 옮겨 간다. 윈도우와 웹은 index.html만 담는다.
const android = ['android', 'ios'].includes(process.env.TAURI_ENV_PLATFORM) || process.env.OPENDURU_PAGE === 'mobile';

// 웹(web.openduru.com)은 두 화면을 모두 담는다: tools/web/build.mjs. 눌러 둔 한글 엔진을 풀고, 설치한 앱의 작은 창(job.html)은 뺀다
const web = process.env.OPENDURU_PAGE === 'web';

// Tauri는 고정 포트의 개발 서버를 기대한다. base를 './'로 두면 웹 데모를 어느 주소에 올려도 동작한다.
// 윈도우 앱은 워드 엔진을 프로세스로 띄운다. 화면 쪽 엔진(17MB)까지 담지 않는다
const windows = process.env.TAURI_ENV_PLATFORM === 'windows';
// 휴대폰 앱에는 글자 읽기의 CPU 판만 담는다(그래픽 가속 판은 새 웹뷰에서만 돈다)
const cpuOcr = { name: 'cpu-ocr', enforce: 'pre', resolveId: (id, from) => (android && id === './runtime.js' && from?.replace(/\\/g, '/').endsWith('/src/ocr/worker.js') ? fileURLToPath(new URL('./src/ocr/runtime-cpu.js', import.meta.url)) : null) };
// 웹은 기기를 먼저 보고 PC·태블릿·휴대폰 화면을 고른다
const webStart = { name: 'web-start', transformIndexHtml: { order: 'pre', handler: (html) => (web ? html.replace(/\/src\/(main|mobile\/boot)\.js/, '/src/web/start.js') : html) } };
const noWebWord = { name: 'no-web-word', load: (id) => (windows && id.replace(/\\/g, '/').endsWith('/src/word/web-engine.js') ? "export const webEngine = async () => { throw new Error('워드 엔진이 없습니다.'); };" : null) };

export default defineConfig({
  base: './',
  clearScreen: false,
  plugins: [koreanToTable(), cpuOcr, noWebWord, webStart, licenseFile(fileURLToPath(new URL('.', import.meta.url))), pdfjsAssets(fileURLToPath(new URL('.', import.meta.url)))],
  // 0.6.0-1은 '시험판 1'로 나갔고, 0.6.0-2부터 '프리뷰 1'이다. 덮어 깔리려면 번호가 올라야 해서 하나씩 어긋난다
  define: { __WEB__: web, __APP_NUMBER__: JSON.stringify(pkg.version), __APP_VERSION__: JSON.stringify(pkg.version.replace(/-(\d+)$/, (_, n) => ` 프리뷰 ${n - 1}`)) },
  server: { port: 5173, strictPort: true },
  build: {
    target: 'es2022',
    outDir: web ? 'dist-web' : 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      // job.html: 탐색기 오른쪽 단추 메뉴의 작은 창(src/archive/job.js)
      input: android || web ? { mobile: 'mobile.html', index: 'index.html' } : { index: 'index.html', job: 'job.html', playlist: 'playlist.html', menu: 'menu.html' },
      // pdf.js 작업 파일(.mjs)을 .js로 내보내야 어떤 웹 서버에서도 올바른 형식으로 전달된다.
      output: {
        assetFileNames: (a) => (a.names?.[0] || a.name || '').endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  worker: { format: 'es', plugins: () => [cpuOcr] },
  optimizeDeps: { exclude: ['@rhwp/core', 'kiwi-nlp'] },
});
