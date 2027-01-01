// 한글 저장 결과 확인: 다시 열어 쪽 수가 같아도 글이나 표·그림이 빠졌으면 알아챈다
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadAdapter } from '../tools/perf/node-cost.mjs';
import { loadEngine, makeDocs } from '../tools/perf/make-doc.mjs';
const root = path.resolve(import.meta.dirname, '..'), { HwpDocument, blankBytes } = await loadEngine(root), docs = makeDocs(HwpDocument, blankBytes, 1), { mod, close } = await loadAdapter(root);
const a = new mod.HwpAdapter(docs['looks.hwpx'], 'looks.hwpx'); a.doc.insertText(0, 0, 0, '고침'); a.dirty = true;
for (const ext of ['hwp', 'hwpx']) assert.deepEqual(await a.verifyExport(await a.export(ext), ext), { ok: true }, ext);
const harm = async (fn) => { const d = new HwpDocument(await a.export('hwpx')); fn(d); const pages = d.pageCount(), out = d.exportHwpx(); d.free(); assert.equal(pages, a.pageCount(), '쪽 수는 같다'); return (await a.verifyExport(out)).reason; };
assert.equal(await harm((d) => d.deleteText(0, 0, 0, 1)), '글이 지금 문서와 다릅니다');
const one = JSON.parse(a.doc.getControls()).find((c) => ['gso', 'tbl'].includes(c.ctrlId.trim()) && c.list === 0); assert.match(await harm((d) => d.deleteControlAt(one.list, one.para, one.controlIndex)), /^(표|그림이나 도형) \d+개가 빠졌습니다$/);
assert.match((await a.verifyExport(new Uint8Array(100))).reason, /열리지 않습니다/);
a.dirty = false; a.refreshAfterFonts(); assert.match(a.doc.getPageText(0), /고침/, '저장한 뒤 글꼴을 불러와도 고친 내용이 남는다');
a.dispose(); await close(); console.log('저장 결과 확인 통과'); process.exit(0);
