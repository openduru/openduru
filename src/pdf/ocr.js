// 스캔 글자 읽기: 앱에 든 엔진(src/ocr)으로 이 기기 안에서만 읽는다. 그 엔진이 돌지 않을 때만 윈도우의 기능을 쓴다(틀리는 글자가 많다). 결과는 text.js의 글 조각과 같은 꼴이다.
import { isApp } from '../platform.js';
import { readText } from '../ocr/read.js';
import { pickTurn, readScore, toPieces, unturn } from './text.js';
import { dialog } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';

const pngOf = async (c) => new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/png'); })).arrayBuffer());
/** 캔버스를 읽는다 → 줄마다 낱말 [[글, x, y, 폭, 높이], …]. 앱의 엔진이 돌지 않으면 윈도우 기능으로 */
export async function readCanvas(c, { side = 1280 } = {}) {
  try { return await readText(c, { side }); } catch (e) { if (!isApp() || (await window.__TAURI_INTERNALS__.invoke('ocr_state').catch(() => 'os')) !== 'ok') throw e; return window.__TAURI_INTERNALS__.invoke('ocr_page', await pngOf(c)); }
}

/** 어댑터의 i번째 쪽을 읽어 { list: 글 조각, turn: 바로 세우려면 시계 방향으로 돌릴 각도 }를 돌려준다. 옆으로 눕거나 뒤집힌 쪽은 돌려 가며 읽는다 */
export async function readPage(adapter, i, dpi = 250) {
  const s = adapter.pageSize(i), k = Math.min(dpi / 96, 9000 / Math.max(s.width, s.height)), c = document.createElement('canvas');
  await adapter.drawPlain(i, c, k);
  const v = adapter.view(i, k * (96 / 72)), W = c.width, H = c.height;
  const read = async (turn) => {
    const t = turn ? turned(c, turn) : c, lines = await readCanvas(t);
    if (turn) t.width = 0;
    return { lines, turn, ...readScore(lines) };
  };
  let best = await read(0);
  if (!best.sure) {
    const all = [best]; for (const t of [90, 270, 180]) { const r = await read(t); all.push(r); if (r.sure) break; }
    best = pickTurn(all);
  }
  c.width = 0;
  return { list: toPieces(best.lines, (x, y) => v.vp.convertToPdfPoint(...unturn(x, y, best.turn, W, H))), turn: best.turn };
}
/** 캔버스에 그린 그림에서 읽은 글. 줄마다 한 줄 */
export async function readLines(c) { return (await readCanvas(c)).map((row) => row.map((w) => w[0]).join(' ')).join('\n'); }
/** 그림을 시계 방향으로 돌린 새 그림 */
function turned(c, turn) {
  const t = document.createElement('canvas'), side = turn !== 180; t.width = side ? c.height : c.width; t.height = side ? c.width : c.height;
  const g = t.getContext('2d'); g.translate(t.width / 2, t.height / 2); g.rotate(turn * Math.PI / 180); g.drawImage(c, -c.width / 2, -c.height / 2);
  return t;
}

/** PDF의 글 없는 쪽을 읽어 보이지 않는 글로 넣은 PDF를 돌려준다(HWP로 변환할 때). 읽을 쪽이 없거나 막힌 PDF면 그대로. pages: 볼 쪽(0부터) */
export async function readScans(bytes, pages, onPage = () => {}) {
  const { PdfAdapter } = await import('../pdf-doc.js'), a = await PdfAdapter.open(bytes.slice(), 'scan.pdf');
  try {
    const empty = [], jobs = new Map(); if (a.locked) return bytes;
    for (const i of pages || a.entries.keys()) if (!(await a.text(i)).some((p) => p.s.trim())) empty.push(i);
    for (let n = 0; n < empty.length; n++) { onPage(n, empty.length); const r = await readPage(a, empty[n]).catch((e) => { console.warn('글자 읽기', e); return null; }); if (r?.list.length) jobs.set(empty[n], { ocr: r.list, rot: (a.entries[empty[n]].rot + r.turn) % 360 }); } // 누운 쪽은 바로 세워 넘긴다
    if (!jobs.size) return bytes;
    a.patch(jobs); return await a.build();
  } finally { a.dispose(); }
}

// ---------------- 스캔 글자 읽기 ----------------
export async function readScan({ adapter: a, viewer, notify, status, afterMark }) {
  const empty = []; for (let i = 0; i < a.pageCount(); i++) if (!(await a.text(i)).some((p) => p.s.trim())) empty.push(i);
  if (!empty.length) { notify('스캔한 쪽이 없습니다.'); return; }
  const now = empty.includes(viewer.current);
  const d = dialog('스캔 글자 읽기', `<p>스캔한 쪽: ${empty.length}개</p>
    ${now && empty.length > 1 ? `<div class="sign-ways"><label><input type="radio" name="oc" value="all" checked /> ${empty.length}쪽 모두</label><label><input type="radio" name="oc" value="now" /> 지금 쪽만</label></div>` : ''}
    <footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="close">취소</button><button class="primary" data-act="go" data-icon="ocr">읽기</button></footer>`);
  applyIcons(d.box);
  d.$('[data-act=go]').onclick = async () => {
    const list = d.$('[name=oc]:checked')?.value === 'now' ? [viewer.current] : empty, src = list.map((i) => a.entries[i]), got = new Map(); let bad = 0, chars = 0;
    await d.work(async (job) => {
      for (let n = 0; n < list.length; n++) {
        job.progress(n / list.length, `${n + 1} / ${list.length}쪽 읽는 중`);
        try { const { list: l } = await readPage(a, list[n]); if (l.length) { got.set(src[n], l); chars += l.reduce((s, p) => s + p.s.trim().length, 0); } } catch (e) { bad++; console.warn('글자 읽기', e); }
      }
    });
    const cut = !d.back.isConnected; // 읽다가 닫으면 읽은 쪽까지는 넣는다
    const jobs = new Map(); a.entries.forEach((e, i) => { if (got.has(e)) jobs.set(i, { ocr: got.get(e) }); });
    if (jobs.size) { a.patch(jobs); afterMark(null, true); }
    d.close();
    status(jobs.size ? `${jobs.size}쪽에서 글자 ${chars.toLocaleString('ko-KR')}개를 읽었습니다${cut ? '(중간에 그만둠)' : ''}` : '읽을 글을 찾지 못했습니다'); if (bad) notify(`${bad}쪽은 읽지 못했습니다.`);
  };
}
