// 여러 쪽에 한꺼번에 하는 일: 쪽 번호, 워터마크, 여백 자르기, 스캔 글자 읽기.
import { dialog } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';
import { numberBox } from '../ui/number-box.js';
import { LINE } from './marks.js';
import { textWidth } from '../pdf-doc.js';

const PT = 72 / 25.4;
const RANGE = (a, viewer) => `<label>쪽</label><div><select class="which" aria-label="어느 쪽"><option value="all">모든 쪽</option><option value="now">지금 쪽 (${viewer.current + 1}쪽)</option><option value="some">골라 적기</option></select> <input type="text" class="some" style="width:9em" placeholder="1-3, 7" aria-label="쪽 번호" hidden /></div>`;
/** '1-3, 7' → [0,1,2,6]. 틀리면 null */
export function parsePages(s, n) {
  const out = new Set();
  for (const part of s.split(',').map((x) => x.trim()).filter(Boolean)) { const m = /^(\d+)(?:\s*[-~]\s*(\d+))?$/.exec(part); if (!m) return null; const a = Number(m[1]), b = Number(m[2] || m[1]); if (a < 1 || b > n || a > b) return null; for (let i = a; i <= b; i++) out.add(i - 1); }
  return out.size ? [...out].sort((a, b) => a - b) : null;
}
function ranged(d, a, viewer) {
  const w = d.$('.which'), s = d.$('.some'); w.addEventListener('change', () => { s.hidden = w.value !== 'some'; if (!s.hidden) s.focus(); });
  return () => (w.value === 'all' ? Array.from({ length: a.pageCount() }, (_, i) => i) : w.value === 'now' ? [viewer.current] : parsePages(s.value, a.pageCount()));
}
const badRange = (a) => `쪽 번호가 올바르지 않습니다. (예: 1-3, 7. 1부터 ${a.pageCount()}까지)`;
/** 보이는 쪽의 px(100%) 자리 → 쪽 좌표 */
const pt = (a, i, x, y) => a.view(i).vp.convertToPdfPoint(x, y);

// ---------------- 쪽 번호 ----------------
export const NUMBER = { n: (n) => `${n}`, dash: (n) => `- ${n} -`, of: (n, all) => `${n} / ${all}`, ko: (n) => `${n}쪽` };
export function numberMark(a, i, { text, pos, size, color, margin }) {
  const s = a.pageSize(i), k = 96 / 72, w = textWidth(text, size) * k, h = size * LINE * k, m = margin * PT * k, [v, side] = pos;
  const x = side === 'l' ? m : side === 'r' ? s.width - m - w : (s.width - w) / 2, y = v === 't' ? m : s.height - m - h, p = pt(a, i, x, y);
  return { type: 'text', bake: true, from: 'number', text, size, color, x: p[0], y: p[1], rot: a.view(i).rot };
}
export function pageNumbers({ adapter: a, viewer, notify, status, afterMark }) {
  const had = a.entries.some((e) => e.marks?.some((m) => m.from === 'number'));
  const d = dialog('쪽 번호 넣기', `<div class="pdf-dlg-grid">${RANGE(a, viewer)}
    <label for="pn-pos">자리</label><select id="pn-pos"><option value="bc">아래 가운데</option><option value="br">아래 오른쪽</option><option value="bl">아래 왼쪽</option><option value="tc">위 가운데</option><option value="tr">위 오른쪽</option><option value="tl">위 왼쪽</option></select>
    <label for="pn-form">모양</label><select id="pn-form"><option value="n">1</option><option value="dash">- 1 -</option><option value="of">1 / 전체</option><option value="ko">1쪽</option></select>
    <label for="pn-start">시작 번호</label>${numberBox({ id: 'pn-start', min: 0, max: 99999, value: 1 })}
    <label for="pn-size">글자 크기</label>${numberBox({ id: 'pn-size', min: 5, max: 72, value: 10 }, { unit: 'pt' })}
    <label for="pn-margin">종이 끝에서</label>${numberBox({ id: 'pn-margin', min: 0, max: 80, value: 10 }, { unit: 'mm' })}</div>
    <footer>${had ? '<button data-a="off">넣은 번호 지우기</button>' : ''}<button data-act="close">취소</button><button class="primary" data-act="go" data-icon="pagenum">넣기</button></footer>`); applyIcons(d.box);
  const which = ranged(d, a, viewer), strip = (e) => (e.marks || []).filter((m) => m.from !== 'number');
  const off = d.$('[data-a=off]'); if (off) off.onclick = () => { a.patch(new Map(a.entries.map((e, i) => [i, { marks: strip(e) }]))); d.close(); afterMark(null); status('쪽 번호를 지웠습니다'); };
  d.$('[data-act=go]').onclick = () => {
    const list = which(), val = (id, lo, hi) => { const v = Number(d.$(id).value); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; }; if (!list) { notify(badRange(a)); return; }
    const start = Math.round(val('#pn-start', 0, 99999)), form = NUMBER[d.$('#pn-form').value], opt = { pos: d.$('#pn-pos').value, size: val('#pn-size', 5, 72), margin: val('#pn-margin', 0, 80), color: '#111827' };
    a.patch(new Map(list.map((i, n) => [i, { marks: [...strip(a.entries[i]), numberMark(a, i, { ...opt, text: form(start + n, start + list.length - 1) })] }]))); d.close(); afterMark(null); status(`쪽 번호를 ${list.length}쪽에 넣었습니다`);
  };
}

// ---------------- 워터마크 ----------------
export function waterMark(a, i, { text, img, op, angle, scale, color }) {
  const s = a.pageSize(i), c = pt(a, i, s.width / 2, s.height / 2), W = (s.width * 72) / 96, H = (s.height * 72) / 96, r = (angle * Math.PI) / 180, base = { bake: true, from: 'water', op, angle, x: c[0], y: c[1], rot: a.view(i).rot };
  // 돌린 글이 쪽 안에 들어가는 폭
  const room = (ratio) => scale * Math.min(W / (Math.abs(Math.cos(r)) + ratio * Math.abs(Math.sin(r))), H / (Math.abs(Math.sin(r)) + ratio * Math.abs(Math.cos(r))));
  if (img) { const w = room(img.h / img.w); return { type: 'img', color: '#000000', img: img.id, w, h: (w * img.h) / img.w, ...base }; }
  const w1 = Math.max(...text.split('\n').map((l) => textWidth(l, 1)), 0.5), ls = text.split('\n').length * LINE; return { type: 'text', color, text, size: Math.min(300, room(ls / w1) / w1), ...base };
}
export function watermark({ adapter: a, viewer, notify, status, afterMark }) {
  const had = a.entries.some((e) => e.marks?.some((m) => m.from === 'water')); let img = null;
  const d = dialog('워터마크 넣기', `<div class="sign-ways" role="radiogroup" aria-label="종류"><label><input type="radio" name="wk" value="text" checked /> 글</label><label><input type="radio" name="wk" value="img" /> 그림</label></div>
    <div class="pdf-dlg-grid"><label for="wm-text" data-w="text">글</label><input data-w="text" id="wm-text" type="text" maxlength="60" value="대외비" />
    <label for="wm-file" data-w="img" hidden>그림 파일</label><input data-w="img" id="wm-file" type="file" accept="image/*" hidden />${RANGE(a, viewer)}
    <label for="wm-op">진하기</label><span><input id="wm-op" type="range" min="5" max="60" value="15" /> <output>15%</output></span>
    <label for="wm-size">크기</label><span><input id="wm-size" type="range" min="20" max="100" value="80" /> <output>80%</output></span>
    <label for="wm-turn">방향</label><select id="wm-turn"><option value="45">비스듬히</option><option value="0">가로로</option></select></div><div class="pdf-prev"></div>
    <footer>${had ? '<button data-a="off">넣은 워터마크 지우기</button>' : ''}<button data-act="close">취소</button><button class="primary" data-act="go" data-icon="watermark">넣기</button></footer>`); applyIcons(d.box);
  const which = ranged(d, a, viewer), strip = (e) => (e.marks || []).filter((m) => m.from !== 'water'), kind = () => d.$('[name=wk]:checked').value;
  const make = (i) => { const op = Number(d.$('#wm-op').value) / 100, scale = Number(d.$('#wm-size').value) / 100, angle = Number(d.$('#wm-turn').value), text = d.$('#wm-text').value.trim(); return kind() === 'img' ? (img ? waterMark(a, i, { img, op, scale, angle }) : null) : text ? waterMark(a, i, { text, op, scale, angle, color: '#374151' }) : null; };
  let turn = 0; const show = async () => { const my = ++turn, c = document.createElement('canvas'), i = viewer.current, m = make(i); await a.renderThumb(i, c, 360, [...strip(a.entries[i]), ...(m ? [m] : [])]); if (my === turn) d.$('.pdf-prev').replaceChildren(c); };
  d.box.addEventListener('input', (e) => { const o = e.target.parentElement.querySelector('output'); if (o) o.textContent = `${e.target.value}%`; d.box.querySelectorAll('[data-w]').forEach((x) => { x.hidden = x.dataset.w !== kind(); }); show(); });
  d.$('#wm-file').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const { fileCanvas } = await import('./sign.js'), c = await fileCanvas(f), b = new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/png'); })).arrayBuffer()); img = { id: await a.addImage(b), w: c.width, h: c.height }; show(); } catch { notify('그림을 읽지 못했습니다.'); } };
  const off = d.$('[data-a=off]'); if (off) off.onclick = () => { a.patch(new Map(a.entries.map((e, i) => [i, { marks: strip(e) }]))); d.close(); afterMark(null); status('워터마크를 지웠습니다'); };
  d.$('[data-act=go]').onclick = () => { const list = which(); if (!list) { notify(badRange(a)); return; } if (!make(0)) { notify(kind() === 'img' ? '그림 파일을 고르십시오.' : '넣을 글을 적으십시오.'); return; } a.patch(new Map(list.map((i) => [i, { marks: [...strip(a.entries[i]), make(i)] }]))); d.close(); afterMark(null); status(`워터마크를 ${list.length}쪽에 넣었습니다`); };
  show();
}

// ---------------- 여백 자르기 ----------------
/** 그림에서 바탕색이 아닌 데의 네모 { l, t, r, b }(0~1). 비었으면 null */
export function inkBox({ data, width: w, height: h }) {
  const at = (x, y) => (y * w + x) * 4, bg = [0, 1, 2].map((k) => data[at(1, 1) + k]), ink = (x, y) => { const o = at(x, y); return Math.abs(data[o] - bg[0]) + Math.abs(data[o + 1] - bg[1]) + Math.abs(data[o + 2] - bg[2]) > 60; };
  const row = (y) => { for (let x = 0; x < w; x++) if (ink(x, y)) return true; return false; }, col = (x) => { for (let y = 0; y < h; y++) if (ink(x, y)) return true; return false; };
  let t = 0, b = h - 1, l = 0, r = w - 1; while (t < h && !row(t)) t++; if (t === h) return null; while (!row(b)) b--; while (!col(l)) l++; while (!col(r)) r--;
  return { l: l / w, t: t / h, r: (r + 1) / w, b: (b + 1) / h };
}
export function crop({ adapter: a, viewer, notify, status, afterMark, busy }) {
  const had = a.entries.some((e) => e.crop), side = [['t', '위'], ['b', '아래'], ['l', '왼쪽'], ['r', '오른쪽']];
  const d = dialog('여백 자르기', `<div class="pdf-dlg-grid">${RANGE(a, viewer)}${side.map(([k, n]) => `<label for="cr-${k}">${n}</label>${numberBox({ id: `cr-${k}`, min: 0, max: 500, value: 0 }, { unit: 'mm' })}`).join('')}</div>
    <p><button data-a="auto" data-icon="fitpage">글과 그림에 맞추기</button></p><div class="pdf-prev"></div><p class="odt-hint">잘라 낸 내용은 파일에 남습니다.</p>
    <footer>${had ? '<button data-a="off">원래대로</button>' : ''}<button data-act="close">취소</button><button class="primary" data-act="go" data-icon="crop">자르기</button></footer>`); applyIcons(d.box);
  const which = ranged(d, a, viewer), read = () => Object.fromEntries(side.map(([k]) => [k, Math.max(0, Number(d.$(`#cr-${k}`).value) || 0)])); let pic = null;
  const show = () => { if (!pic) return; const i = viewer.current, s = a.pageSize(i), v = read(), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = pic.width; c.height = pic.height; g.drawImage(pic, 0, 0); const k = (pic.width / s.width) * (96 / 25.4), x = v.l * k, y = v.t * k, w = c.width - x - v.r * k, h = c.height - y - v.b * k; g.fillStyle = 'rgba(30,41,59,.55)'; g.beginPath(); g.rect(0, 0, c.width, c.height); if (w > 0 && h > 0) g.rect(x, y, w, h); g.fill('evenodd'); d.$('.pdf-prev').replaceChildren(c); };
  (async () => { const c = document.createElement('canvas'); await a.renderThumb(viewer.current, c, 360); pic = c; show(); })();
  d.box.addEventListener('input', show);
  d.$('[data-a=auto]').onclick = () => d.work(async (job) => {
    const list = which(); if (!list) { notify(badRange(a)); return; } const least = { t: 1e9, b: 1e9, l: 1e9, r: 1e9 };
    for (const i of list) { const c = document.createElement('canvas'); await job.wait(a.renderThumb(i, c, 300)); const b = inkBox(c.getContext('2d').getImageData(0, 0, c.width, c.height)), s = a.pageSize(i), mm = 25.4 / 96; if (!b) continue; const v = { l: b.l * s.width * mm, r: (1 - b.r) * s.width * mm, t: b.t * s.height * mm, b: (1 - b.b) * s.height * mm }; for (const k of Object.keys(least)) least[k] = Math.min(least[k], v[k]); }
    if (least.t > 1e8) { notify('맞출 내용이 없습니다.'); return; } for (const [k] of side) d.$(`#cr-${k}`).value = Math.max(0, Math.floor(least[k] - 4)); show();
  }, (e) => notify(`여백을 찾지 못했습니다.\n${e.message || e}`));
  const off = d.$('[data-a=off]'); if (off) off.onclick = () => { a.patch(new Map(a.entries.map((e, i) => [i, { crop: null }]))); d.close(); afterMark(null, true); status('자르기 전 크기로 돌렸습니다'); };
  d.$('[data-act=go]').onclick = () => {
    const list = which(), v = read(), k = 96 / 25.4; if (!list) { notify(badRange(a)); return; } if (!v.l && !v.r && !v.t && !v.b) { notify('자를 길이를 적으십시오.'); return; }
    const jobs = new Map(); for (const i of list) { const s = a.pageSize(i), x1 = v.l * k, y1 = v.t * k, x2 = s.width - v.r * k, y2 = s.height - v.b * k; if (x2 - x1 < 38 || y2 - y1 < 38) { notify(`${i + 1}쪽에 남는 자리가 없습니다.`); return; } const p = pt(a, i, x1, y1), q = pt(a, i, x2, y2); jobs.set(i, { crop: [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])].map((n) => Math.round(n * 100) / 100) }); }
    a.patch(jobs); d.close(); afterMark(null, true); status(`${list.length}쪽의 여백을 잘랐습니다`);
  };
  void busy;
}
