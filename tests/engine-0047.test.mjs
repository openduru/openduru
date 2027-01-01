// 엔진 0047: 각주 안의 표, 칸 안의 자동 번호, 쪽을 넘는 문단에 붙은 글상자, 누른 자리의 각주
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const pkgDir = process.env.RHWP_PKG || createRequire(import.meta.url).resolve('@rhwp/core/package.json').replace(/package\.json$/, '');
const { default: init, HwpDocument } = await import(pathToFileURL(pkgDir + 'rhwp.js').href);
const { blankBytes } = await import('../src/sample-content.js');
const { Lost } = await import('../src/convert/doc/model.js');
const { writeHwpx } = await import('../src/convert/doc/write-hwpx.js');
const { DocOps } = await import('../src/edit/doc-ops.js');
await init({ module_or_path: fs.readFileSync(pkgDir + 'rhwp_bg.wasm') });
let pass = 0;
const ok = (v, note) => { assert.ok(v, note); pass++; }, same = (a, b, note) => { assert.deepEqual(a, b, note); pass++; };
const blank = blankBytes(HwpDocument, 'hwpx'), char = { font: '함초롬바탕', size: 10, color: '#000000' };
const P = (...runs) => ({ t: 'p', shape: { align: 'left', line: { pct: 160 } }, mark: char, runs: runs.map((r) => (typeof r === 'string' ? { text: r, char } : r)) });
const line = { w: 0.4, color: '#000000' }, side = { top: line, bottom: line, left: line, right: line };
const T = (tag, more = {}) => ({ t: 'table', widths: [100, 100], heights: [16, 16], cells: [0, 1, 2, 3].map((i) => ({ row: i >> 1, col: i & 1, rs: 1, cs: 1, ...side, blocks: [P(tag + '영일이삼'[i])] })), ...more });
const make = async (blocks) => new HwpDocument(await writeHwpx({ lost: new Lost(), sections: [{ page: { w: 595, h: 842, left: 85, right: 85, top: 85, bottom: 70, head: 42, foot: 42 }, cols: { n: 1, gap: 0 }, heads: [], blocks }] }, blank));
const note = (...blocks) => ({ note: { end: false, blocks } });
const runs = (d, page = 0) => JSON.parse(d.getPageTextLayout(page)).runs, find = (d, text, page = 0) => runs(d, page).find((r) => r.text.trim() === text);
const FLOAT = { x: 0, y: 0, wrap: 'top' };

// 각주 안의 표: 글자처럼 놓인 표, 떠 있는 표, 글과 함께 붙은 표, 한 문단의 표 둘
const forms = {
  '글자처럼': [P('앞'), T('가'), P('뒤')], '표가 먼저': [T('가'), P('뒤')], '떠 있는 표': [P('앞'), T('가', { float: FLOAT }), P('뒤')],
  '표 둘': [P('앞'), T('가', { float: FLOAT }), T('나', { float: FLOAT }), P('뒤')],
};
for (const [name, blocks] of Object.entries(forms)) {
  const d = await make([P('본문', note(...blocks), ' 끝')]), cells = runs(d).filter((r) => /^[가나][영일이삼]$/.test(r.text.trim()));
  same(cells.map((r) => r.text.trim()).sort(), name === '표 둘' ? ['가삼', '가영', '가이', '가일', '나삼', '나영', '나이', '나일'] : ['가삼', '가영', '가이', '가일'], name);
  const after = find(d, '뒤'), low = Math.max(...cells.map((r) => r.y));
  ok(after && after.y > low, `${name}: 표 다음 문단은 표 아래`);
  ok(after.y < 1123 - 70 / 0.75, `${name}: 아래 여백을 넘지 않는다`);
  if (name === '표 둘') ok(Math.min(...cells.filter((r) => r.text.startsWith('나')).map((r) => r.y)) > Math.max(...cells.filter((r) => r.text.startsWith('가')).map((r) => r.y)), '표끼리 겹치지 않는다');
  const before = d.renderPageSvg(0);
  for (const kind of ['exportHwp', 'exportHwpx']) { const e = new HwpDocument(d[kind]()); same(e.renderPageSvg(0) === before, true, `${name}: ${kind} 뒤에도 같다`); e.free(); }
  d.free();
}

// 번호가 표의 칸 안에 있으면 그 칸에 한 번만
{
  const t = T('가'); t.cells[0].blocks = [P({ noteMark: true, char }, '저자')];
  const d = await make([P('본문', note(t, P('')), ' 끝')]), svg = d.renderPageSvg(0), text = svg.replace(/<[^>]+>|\s/g, '');
  same(text.split('1)').length - 1, 2, '본문의 번호 하나와 칸 안의 번호 하나');
  d.free();
}

// 각주가 여럿일 때 누른 각주를 찾는다. 각주 안의 표를 눌러도 본문 자리로 잘못 알지 않는다
{
  const d = await make([P('가', note(P('첫 각주')), '나', note(T('표')), '다', note(P('끝 각주')))]);
  for (const [text, no] of [['첫 각주', 0], ['표영', 1], ['끝 각주', 2]]) { const r = find(d, text); same(JSON.parse(d.hitTestFootnote(0, r.x + 2, r.y + 4)).footnoteIndex, no, text); }
  const cell = find(d, '표영'); same(new DocOps(d).hit(0, cell.x + 2, cell.y + 4).cell.path.length, 2, '각주, 표 칸');
  d.free();
}

// 쪽을 넘는 문단에 붙은 글상자는 문단이 시작한 쪽에
for (const [wrap, y] of [['front', 0], ['behind', 0], ['front', 57], ['top', 0]]) {
  const box = { t: 'table', box: true, widths: [80], heights: [24], cells: [{ row: 0, col: 0, rs: 1, cs: 1, margin: { l: 2, r: 2, t: 2, b: 2 }, ...side, blocks: [P('상자')] }], float: { x: 200, y, wrap } };
  const d = await make([...Array.from({ length: 36 }, (_, i) => P(`줄 ${i + 1}`)), box, P('쪽을 넘는 긴 문단이에요. 글상자는 이 문단에 붙어 있어요. '.repeat(13)), P('다음 문단')]);
  const host = runs(d, 1).find((r) => r.text.includes('문단')); ok(host, '문단이 쪽을 넘는다');
  ok(find(d, '상자', 0) && !find(d, '상자', 1), `${wrap} ${y}: 상자는 첫 쪽에 하나`);
  const top = runs(d, 0).find((r) => r.text.startsWith('쪽을 넘는')); ok(Math.abs(find(d, '상자', 0).y - top.y - y / 0.75) < 24, `${wrap} ${y}: 문단 위끝에서 잰 자리`);
  d.free();
}
console.log(`엔진 0047: ${pass}개 통과`);
