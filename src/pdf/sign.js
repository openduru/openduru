// 서명·도장 그림 고르기: 손으로 그리기, 그림 파일, 이름 적기. 기억하라고 한 것만 이 PC에 남긴다.
import { dialog } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';
import { smooth, thin } from './marks.js';

const KEY = 'openduru.signs', MAX = 6;
const saved = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((s) => typeof s === 'string' && s.startsWith('data:image/png;base64,')).slice(0, MAX); } catch { return []; } };
const store = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, MAX))); return true; } catch { return false; } };

/** 그림이 있는 데만 남긴 캔버스. 비었으면 null */
export function trimmed(c) {
  const g = c.getContext('2d'), { data } = g.getImageData(0, 0, c.width, c.height); let x1 = c.width, y1 = c.height, x2 = -1, y2 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (data[(y * c.width + x) * 4 + 3] > 8) { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }
  if (x2 < 0) return null;
  const o = document.createElement('canvas'); o.width = x2 - x1 + 1; o.height = y2 - y1 + 1; o.getContext('2d').drawImage(c, -x1, -y1); return o;
}
/** 종이처럼 흰 바탕을 투명하게 */
export function clearPaper(c) {
  const g = c.getContext('2d'), im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) { const lo = Math.min(d[i], d[i + 1], d[i + 2]), k = Math.max(0, Math.min(1, (232 - lo) / 60)); d[i + 3] *= k; }
  g.putImageData(im, 0, 0); return c;
}
const png = async (c) => ({ bytes: new Uint8Array(await (await new Promise((r) => { c.toBlob(r, 'image/png'); })).arrayBuffer()), w: c.width, h: c.height });
export async function fileCanvas(file, max = 1200) { const b = await createImageBitmap(file), k = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return c; }

export function signDialog({ notify }) {
  return new Promise((done) => {
    const list = saved();
    const d = dialog('서명·도장 넣기', `<p class="odt-hint">법적 효력이 있는 전자 서명이 아닙니다.</p>
      <div class="sign-saved" ${list.length ? '' : 'hidden'}></div>
      <div class="sign-ways" role="radiogroup" aria-label="만드는 방법"><label><input type="radio" name="way" value="draw" checked /> 그리기</label><label><input type="radio" name="way" value="file" /> 그림 파일</label><label><input type="radio" name="way" value="name" /> 이름 적기</label></div>
      <div data-w="draw"><canvas class="sign-pad" aria-label="서명을 그리는 자리"></canvas><button data-a="clear" data-icon="eraser">지우고 다시</button></div>
      <div data-w="file" hidden><input type="file" accept="image/*" aria-label="서명이나 도장 그림" /> <label><input type="checkbox" class="paper" checked /> 흰 바탕을 투명하게</label><div class="pdf-prev"></div></div>
      <div data-w="name" hidden><input type="text" class="name" maxlength="40" aria-label="이름" placeholder="자람" /></div>
      <p><label><input type="checkbox" class="keep" /> 이 PC에 기억해 두기</label></p>
      <footer><button data-act="close">취소</button><button class="primary" data-act="go" data-icon="sign">문서에 놓기</button></footer>`); applyIcons(d.box);
    let out = null, pic = null; const $ = d.$, pad = $('.sign-pad'), g = pad.getContext('2d'), k = 3, lines = []; let line = null;
    const size = () => { pad.width = pad.clientWidth * k; pad.height = pad.clientHeight * k; draw(); };
    const draw = () => { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, pad.width, pad.height); g.scale(k, k); g.lineWidth = 2.6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#111827'; for (const p of line ? [...lines, line] : lines) { const s = smooth(p); g.beginPath(); g.moveTo(...s.move); for (const c of s.curves) g.bezierCurveTo(...c); g.stroke(); } };
    const at = (e) => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    pad.onpointerdown = (e) => { pad.setPointerCapture(e.pointerId); line = at(e); draw(); };
    pad.onpointermove = (e) => { if (line) { for (const x of e.getCoalescedEvents?.() || [e]) line.push(...at(x)); draw(); } };
    pad.onpointerup = pad.onpointercancel = () => { if (line) { lines.push(thin(line, 0.4)); line = null; draw(); } };
    $('[data-a=clear]').onclick = () => { lines.length = 0; draw(); };
    const way = () => $('[name=way]:checked').value;
    d.box.querySelectorAll('[name=way]').forEach((r) => { r.onchange = () => { d.box.querySelectorAll('[data-w]').forEach((x) => { x.hidden = x.dataset.w !== way(); }); if (way() === 'name') $('.name').focus(); }; });
    const load = async () => { const f = $('[type=file]').files[0]; if (!f) return; try { pic = await fileCanvas(f); if ($('.paper').checked) clearPaper(pic); $('.pdf-prev').replaceChildren(pic); } catch { pic = null; notify('그림을 읽지 못했습니다.'); } };
    $('[type=file]').onchange = load; $('.paper').onchange = load;
    const show = () => { const box = $('.sign-saved'); box.hidden = !list.length; box.innerHTML = ''; list.forEach((s, i) => { const w = document.createElement('span'); w.innerHTML = `<button class="pic" aria-label="기억해 둔 서명 ${i + 1} 쓰기"><img alt="" /></button><button class="no" aria-label="기억해 둔 서명 ${i + 1} 지우기">✕</button>`; w.querySelector('img').src = s; w.querySelector('.pic').onclick = async () => { out = await png(await fileCanvas(await (await fetch(s)).blob())); d.close(); }; w.querySelector('.no').onclick = () => { list.splice(i, 1); store(list); show(); }; box.append(w); }); };
    show();
    $('[data-act=go]').onclick = async () => {
      let c = null;
      if (way() === 'draw') c = trimmed(pad); else if (way() === 'file') c = pic && trimmed(pic);
      else { const s = $('.name').value.trim(); if (s) { c = document.createElement('canvas'); const x = c.getContext('2d'); x.font = '600 120px "Pretendard Variable"'; c.width = Math.ceil(x.measureText(s).width) + 40; c.height = 180; x.font = '600 120px "Pretendard Variable"'; x.fillStyle = '#111827'; x.fillText(s, 20, 130); c = trimmed(c); } }
      if (!c) { notify({ draw: '서명을 그리십시오.', file: '그림 파일을 고르십시오.', name: '이름을 적으십시오.' }[way()]); return; }
      if ($('.keep').checked && !store([c.toDataURL('image/png'), ...list])) notify('서명을 기억하지 못했습니다.');
      out = await png(c); d.close();
    };
    d.onclose = () => done(out);
    requestAnimationFrame(size);
  });
}
