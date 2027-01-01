// 작업 창의 셈: 개요에서 절 옮기기, 클립보드 목록
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
registerHooks({ load: (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, ctx)) });
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { DocOps } = await import('../src/edit/doc-ops.js');
const { sectionOf, moveSection } = await import('../src/edit/outline-ops.js');
const { keepClip } = await import('../src/ui/task-pane.js');
globalThis.measureTextWidth = (font, text) => text.length * Number((/(\d+(?:\.\d+)?)px/.exec(font) || [0, 16])[1]);
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });

const fresh = () => { const doc = HwpDocument.createEmpty(); doc.createBlankDocument(); const ops = new DocOps(doc); ops.insert({ sec: 0, para: 0, off: 0, cell: null }, 'A\na\nA1\na1\nB\nb\nC\nc'); return ops; };
const items = [['A', 1, 0], ['A1', 2, 2], ['B', 1, 4], ['C', 1, 6]].map(([title, level, para]) => ({ title, level, para, sec: 0 }));
const all = (ops) => Array.from({ length: ops.paraCount({ sec: 0, para: 0, off: 0, cell: null }) }, (_, i) => ops.text({ sec: 0, para: i, off: 0, cell: null })).join(' ');
assert.deepEqual(sectionOf(items, 0, 8), [0, 4]); assert.deepEqual(sectionOf(items, 1, 8), [2, 4]); assert.deepEqual(sectionOf(items, 3, 8), [6, 8]);
let ops = fresh(); assert.equal(all(ops), 'A a A1 a1 B b C c');
assert.equal(moveSection(ops, items, 2, 0), 0); assert.equal(all(ops), 'B b A a A1 a1 C c');
ops = fresh(); assert.equal(moveSection(ops, items, 0, 3), 2); assert.equal(all(ops), 'B b A a A1 a1 C c', '거느린 절도 함께');
ops = fresh(); assert.equal(moveSection(ops, items, 0, 4), 4); assert.equal(all(ops), 'B b C c A a A1 a1', '맨 끝으로');
ops = fresh(); assert.equal(moveSection(ops, items, 0, 1), null, '제 안으로는 못 간다'); assert.equal(moveSection(ops, items, 1, 2), null, '제자리'); assert.equal(all(ops), 'A a A1 a1 B b C c');

let l = keepClip([], { text: '가', html: '' }); l = keepClip(l, { text: '나', html: '' }); l = keepClip(l, { text: '가', html: '<b>가</b>' });
assert.deepEqual(l.map((x) => x.text), ['가', '나']); assert.equal(l[0].html, '<b>가</b>'); assert.equal(keepClip(l, { text: '', html: '' }), l);
for (let i = 0; i < 30; i++) l = keepClip(l, { text: String(i), html: '' }); assert.equal(l.length, 20);
console.log('작업 창 통과');
