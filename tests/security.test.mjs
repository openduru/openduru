// 문서는 남이 만든 것이다: 글이 화면의 태그가 되지 않고, 꾸민 파일이 메모리를 다 쓰지 못한다
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire, registerHooks } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import { inflateRaw, readZip, writeZip, MAX_UNPACKED } from '../src/tools/zip.js';
import { readCfb } from '../src/tools/cfb.js';
// 화면 파일을 노드에서 읽는다: 꾸밈은 비우고, 아이콘 묶음(vite)은 빈 것으로
registerHooks({ load: (url, ctx, next) => (/\/ui\/icons\.js$/.test(url) ? { format: 'module', source: fs.readFileSync(new URL(url), 'utf8').replace(/import\.meta\.glob\(.*\)/g, '{}'), shortCircuit: true } : url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, url.endsWith('.json') ? { ...ctx, importAttributes: { type: 'json' } } : ctx)) });
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
globalThis.measureTextWidth ||= (font, text) => text.length * 8;
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; };

// 압축 폭탄: 몇 KB가 풀리면 끝없이 커진다
const spaces = deflateRawSync(Buffer.alloc(3 << 20, 32));
await assert.rejects(inflateRaw(spaces, 1 << 20), /너무 커지는/); pass++;
ok((await inflateRaw(spaces)).length === 3 << 20 && MAX_UNPACKED <= 2 ** 30);
const zip = await writeZip([{ name: 'a.xml', data: new TextEncoder().encode('<a/>') }]);
ok((await readZip(zip))[0].data.length === 4);

// 스트림 크기를 4GB로 적은 HWP도 파일 크기만큼만 잡는다
const doc = new HwpDocument(blankBytes(HwpDocument, 'hwpx')); doc.insertText(0, 0, 0, '도담');
const hwp = doc.exportHwp(), good = readCfb(hwp);
ok(good.entries.some((e) => e.path === 'DocInfo'));
const evil = hwp.slice(), dv = new DataView(evil.buffer, evil.byteOffset), dir = 512 + dv.getUint32(48, true) * 512;
for (let i = 1; i < 4; i++) dv.setUint32(dir + i * 128 + 120, 0xfffffff0, true);
ok(readCfb(evil).entries.every((e) => !e.data || e.data.length <= evil.length));
const odd = hwp.slice(); new DataView(odd.buffer, odd.byteOffset).setUint16(30, 31, true);
assert.throws(() => readCfb(odd), /깨졌습니다/); pass++;

// 글, 글꼴 이름, 머리말, 개체 설명에 적힌 태그는 그림에서도 웹 문서에서도 글로 남는다
const TAG = '"\'><img src=x onerror=alert(1)><script>1</script>';
doc.insertText(0, 0, 0, TAG);
const id = doc.findOrCreateFontId(TAG); doc.applyCharFormat(0, 0, 0, 10, JSON.stringify({ fontId: id }));
const { writeHtml } = await import('../src/convert/doc/write-html.js'), { readHwpx } = await import('../src/convert/doc/read-hwpx.js');
for (const [name, out] of [['그림', doc.renderPageSvg(0)], ['복사', doc.exportSelectionHtml(0, 0, 0, 0, 40)], ['웹 문서', writeHtml(await readHwpx(doc.exportHwpx()), TAG)]]) {
  const s = typeof out === 'string' ? out : new TextDecoder().decode(out.bytes || out);
  ok(s.length > 100 && !/<img src=x|<script>1/i.test(s), name);
}
doc.free();

// 웹 문서는 앱 밖의 브라우저에서 열린다. 스크립트와 바깥 연결을 파일 스스로도 막는다
const page = new TextDecoder().decode(writeHtml({ sections: [] , notes: [] }, TAG)), policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)?.[1] || '';
ok(/default-src 'none'/.test(policy) && !/script-src|https?:/.test(policy), '웹 문서의 규칙');

// 창과 메뉴에 나오는 문서 속 이름(글꼴, 시트, 글머리표, 압축 안 확장자, 슬라이드 배치)
const { mergeDialog } = await import('../src/edit/repeat-dialogs.js'), { artDialog } = await import('../src/edit/text-art-ui.js'), { headDialog } = await import('../src/edit/format-dialogs.js'), { colorField } = await import('../src/edit/hwp-dialog.js');
let html = ''; const seen = async (title, body) => { html = typeof body === 'string' ? body : body.map((t) => t.html).join(''); return null; }, plain = (name, s) => ok(s.includes('&lt;img src=x') && !s.includes('<img src=x'), name);
await mergeDialog(seen, ['이름'], [{ name: TAG, names: ['이름'], list: [['가']] }, { name: '둘', names: [], list: [] }], TAG, 0); plain('메일 머지의 시트 이름', html);
await artDialog(seen, { font: TAG, text: TAG }); plain('글맵시 글꼴', html);
await headDialog(seen, { type: 'Bullet', char: TAG }); plain('글머리표 글자', html);
plain('색', colorField('c', TAG));
const { kindText } = await import('../src/archive/view.js');
ok(!kindText({ name: '가.<q1>' }).includes('<') && kindText({ name: '가.zzz' }) === 'ZZZ 파일', '압축 안 확장자');
const code = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
ok(/esc\(next\.name\)/.test(code('slides/edit-ui.js')) && /esc\(q\.name\)/.test(code('slides/edit-ui.js')), '슬라이드 배치 이름');
ok(/const on = \(yes, name\) => `[^`]*esc\(name\)/.test(code('media/deck.js')) && /on\(i === track, t\.label\)/.test(code('media/deck.js')) && /on\(s\.on, s\.label\)/.test(code('media/deck.js')), '영상 안의 자막과 소리 이름');

// 앱 창의 규칙
const conf = JSON.parse(fs.readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')).app.security.csp, script = /script-src ([^;]+)/.exec(conf)[1];
ok(!/unsafe-inline|unsafe-eval(?<!wasm-unsafe-eval)|https?:/.test(script), '바깥 스크립트와 글로 된 스크립트는 돌지 않는다');
for (const k of ["object-src 'none'", "base-uri 'none'", "form-action 'none'"]) ok(conf.includes(k), k);
const deny = JSON.parse(fs.readFileSync(new URL('../src-tauri/capabilities/default.json', import.meta.url), 'utf8')).permissions.find((p) => p.identifier === 'fs:scope').deny.map((d) => d.path);
for (const k of ['**/*.exe', '**/*.lnk', '**/*.ps1']) ok(deny.includes(k), k);
console.log(`security: ${pass} 통과`);
