// 그림의 일: 사진 보정, 화면 갈무리, 그림 속 글자 읽기, 내 그림 모음.
import { either } from '../i18n/index.js';
import { PLAIN, TONES, FRAMES, adjust, decorate, isPlain, keyOut, coverScale, levels } from './photo-ops.js';
import { check, color, group, num, picks, select } from './hwp-dialog.js';
import * as S from './repeat-store.js';
import { clipToBytes, insertDocument } from './repeat-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const pngOf = (c, type = 'image/png') => new Promise((ok, no) => { c.toBlob(async (b) => (b ? ok(new Uint8Array(await b.arrayBuffer())) : no(new Error('그림을 만들지 못했습니다'))), type, 0.92); });

/** 화면이나 창 하나를 골라 한 장 찍는다. 그만두면 null */
async function grab() {
  const media = navigator.mediaDevices?.getDisplayMedia;
  if (!media) throw new Error('no-capture');
  let stream = null;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'never' }, audio: false }); } catch (e) { if (e.name === 'NotAllowedError' || e.name === 'AbortError') return null; throw e; }
  try {
    const v = document.createElement('video'); v.muted = true; v.srcObject = stream;
    await v.play();
    await new Promise((r) => { setTimeout(r, 250); }); // 고르는 창이 사라진 뒤의 화면
    const c = canvasOf(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0);
    return c;
  } finally { for (const t of stream.getTracks()) t.stop(); }
}

export function setupPicture({ editor, notify, dialog, engine }) {
  const args = (o) => [o.sec, o.para, o.path ? JSON.stringify(o.path) : '', o.ctrl];
  /** 고른 그림의 원본 { canvas, bytes, mime } */
  async function original() {
    const o = editor.objects.sel;
    if (o?.kind !== 'image') { notify('그림을 고르십시오.'); return null; }
    try {
      const bytes = editor.ops.doc.getControlImageData(...args(o)), mime = editor.ops.doc.getControlImageMime(...args(o));
      const bmp = await createImageBitmap(new Blob([bytes], { type: mime })), c = canvasOf(bmp.width, bmp.height);
      c.getContext('2d').drawImage(bmp, 0, 0); bmp.close?.();
      return { o, canvas: c, bytes, mime };
    } catch (e) { console.warn('그림', e); notify('고칠 수 없는 그림 형식입니다.'); return null; }
  }

  // ---------------- 사진 보정 ----------------
  async function photo() {
    const src = await original();
    if (!src) return;
    const k = Math.min(1, 460 / src.canvas.width, 300 / src.canvas.height), small = canvasOf(src.canvas.width * k, src.canvas.height * k);
    small.getContext('2d').drawImage(src.canvas, 0, 0, small.width, small.height);
    const slide = (name, label) => num(name, label, 0, { min: -100, max: 100, by: 5 });
    const read = (f) => ({ bright: Number(f.bright.value) || 0, contrast: Number(f.contrast.value) || 0, gamma: Number(f.gamma.value) || 0, warm: Number(f.warm.value) || 0, vivid: Number(f.vivid.value) || 0, sharp: Number(f.sharp.value) || 0, tone: f.tone.value, auto: f.auto.checked });
    const extra = (f) => ({ tilt: Math.max(-45, Math.min(45, Number(f.tilt.value) || 0)), key: f.key.checked && rgb(f.keyc.value), near: Math.max(0, Math.min(100, Number(f.near.value) || 0)) });
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const paint = (c, o, range) => { const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height); adjust(d.data, c.width, c.height, o, range); g.putImageData(d, 0, 0); return c; };
    let range = null;
    const all = () => { if (!range) { const g = src.canvas.getContext('2d'); range = levels(g.getImageData(0, 0, src.canvas.width, src.canvas.height).data); } return range; };
    const made = (from, o, frame, size, tint, x) => {
      const c = canvasOf(from.width, from.height), g = c.getContext('2d');
      if (x.tilt) { const k = coverScale(c.width, c.height, x.tilt); g.translate(c.width / 2, c.height / 2); g.rotate((x.tilt * Math.PI) / 180); g.scale(k, k); g.drawImage(from, -c.width / 2, -c.height / 2); g.setTransform(1, 0, 0, 1, 0, 0); } else g.drawImage(from, 0, 0);
      if (x.key) { const d = g.getImageData(0, 0, c.width, c.height); keyOut(d.data, x.key, x.near); g.putImageData(d, 0, 0); }
      if (!isPlain(o)) paint(c, o, o.auto ? all() : null);
      return decorate(c, frame, size, tint);
    };
    const fd = await dialog('사진 보정', `<div class="pt-see" role="img" aria-label="보정한 모습"></div>
      ${group('빛과 색', `<div class="hd-grid">${slide('bright', '밝기')}${slide('contrast', '대비')}${slide('gamma', '어두운 곳 밝게')}${slide('warm', '따뜻하게')}${slide('vivid', '색 진하게')}${slide('sharp', '또렷하게')}</div>
        <div class="hd-line">${select('tone', '색조', TONES, 'none')}${check('auto', '밝기 자동 맞추기')}</div>`)}
      ${group('꾸미기', `<div class="hd-line">${select('frame', '모양', FRAMES, 'none')}${num('size', '크기', 10, { min: 1, max: 30, unit: '%' })}${color('tint', '네온 색', '#0d9488')}</div>`)}
      ${group('기울기와 투명', `<div class="hd-line">${num('tilt', '기울기 바로잡기', 0, { min: -45, max: 45, step: 0.5, unit: '°' })}</div>
        <div class="hd-line">${check('key', '한 색을 투명하게')}${color('keyc', '색', '#ffffff')}${num('near', '비슷한 색까지', 15, { min: 0, max: 100, by: 5, unit: '%' })}</div>`)}`, { width: 520, okLabel: either('바꾸기', 'Apply'), onOpen: (f) => {
      const box = f.querySelector('.pt-see');
      let late = 0;
      const show = () => { cancelAnimationFrame(late); late = requestAnimationFrame(() => box.replaceChildren(made(small, read(f), f.frame.value, Number(f.size.value) || 0, f.tint.value, extra(f)))); };
      box.addEventListener('click', (e) => { // 처음 그림에서 누른 자리의 색을 읽는다
        const c = box.firstElementChild, r = c.getBoundingClientRect(), x = Math.floor(((e.clientX - r.left) / r.width) * small.width), y = Math.floor(((e.clientY - r.top) / r.height) * small.height);
        if (f.frame.value !== 'none' || x < 0 || y < 0 || x >= small.width || y >= small.height) return;
        const p = made(small, { ...PLAIN }, 'none', 0, '', { tilt: extra(f).tilt }).getContext('2d').getImageData(x, y, 1, 1).data, hex = `#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`, b = f.keyc.closest('button');
        f.keyc.value = hex; b.querySelector('i').style.setProperty('--c', hex); b.querySelector('span').textContent = b.title = hex; f.key.checked = true; show();
      });
      f.addEventListener('input', show); f.addEventListener('change', show); show();
    } });
    if (!fd) return;
    const f = Object.fromEntries(fd), o = { ...PLAIN, ...Object.fromEntries(['bright', 'contrast', 'gamma', 'warm', 'vivid', 'sharp'].map((n) => [n, Math.max(-100, Math.min(100, Number(f[n]) || 0))])), tone: f.tone, auto: fd.has('auto') };
    const x = { tilt: Math.max(-45, Math.min(45, Number(f.tilt) || 0)), key: fd.has('key') && rgb(f.keyc), near: Math.max(0, Math.min(100, Number(f.near) || 0)) };
    if (isPlain(o) && f.frame === 'none' && !x.tilt && !x.key) return;
    const c = made(src.canvas, o, f.frame, Number(f.size) || 0, f.tint, x), jpeg = src.mime === 'image/jpeg' && f.frame === 'none' && !x.key;
    await swap(src, c, jpeg ? 'image/jpeg' : 'image/png');
  }
  /** 고른 그림의 내용을 캔버스로 바꾼다. 캔버스가 커졌으면 문서의 크기도 그만큼 키워 그림 자체의 크기를 지킨다 */
  async function swap(src, c, type) {
    const bytes = await pngOf(c, type), { o } = src;
    const P = editor.objects.props(), kw = c.width / src.canvas.width, kh = c.height / src.canvas.height;
    const cut = { cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0 }, grown = kw !== 1 || kh !== 1;
    editor.edit((at) => {
      editor.ops.doc.assignPictureImage(...args(o), bytes, c.width, c.height, type === 'image/jpeg' ? 'jpg' : 'png');
      const v = { width: P.width, height: P.height };
      if (grown) { // 자른 그림을 꾸미면 자른 자리가 어긋나므로 온 그림으로 되돌려 키운다
        const x = (P.cropLeft + P.cropRight) / Math.max(1, P.originalWidth), y = (P.cropTop + P.cropBottom) / Math.max(1, P.originalHeight);
        Object.assign(v, cut, { width: Math.round((P.width / (1 - x)) * kw), height: Math.round((P.height / (1 - y)) * kh) });
      } else for (const s of Object.keys(cut)) v[s] = P[s] || 0;
      editor.objects.write(v, o);
      return at;
    }, { table: true, keepObject: true });
    editor.objects.refresh();
  }

  // ---------------- 화면 갈무리 ----------------
  async function capture() {
    if (!editor.onlyBody('그림을 넣을')) return;
    let shot = null;
    try { shot = await grab(); } catch (e) { console.warn('갈무리', e); notify('화면을 갈무리하지 못했습니다. Win+Shift+S로 갈무리한 뒤 붙이십시오.'); return; }
    if (!shot) return;
    const cut = { x: 0, y: 0, w: 1, h: 1 };
    const fd = await dialog('화면 갈무리', `<div class="pt-cut"><i hidden></i></div>`, { width: 780, okLabel: '넣기', onOpen: (f) => {
      const box = f.querySelector('.pt-cut'), mark = box.querySelector('i');
      box.prepend(shot);
      let from = null;
      const at = (e) => { const r = shot.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
      box.addEventListener('pointerdown', (e) => { from = at(e); box.setPointerCapture(e.pointerId); e.preventDefault(); });
      box.addEventListener('pointermove', (e) => {
        if (!from) return;
        const p = at(e), v = { x: Math.min(p.x, from.x), y: Math.min(p.y, from.y), w: Math.abs(p.x - from.x), h: Math.abs(p.y - from.y) }, on = v.w > 0.01 && v.h > 0.01;
        Object.assign(cut, on ? v : { x: 0, y: 0, w: 1, h: 1 }); mark.hidden = !on;
        Object.assign(mark.style, { left: `${v.x * 100}%`, top: `${v.y * 100}%`, width: `${v.w * 100}%`, height: `${v.h * 100}%` });
      });
      for (const ev of ['pointerup', 'pointercancel']) box.addEventListener(ev, () => { from = null; });
    } });
    if (!fd) return;
    const c = canvasOf(shot.width * cut.w, shot.height * cut.h);
    c.getContext('2d').drawImage(shot, -shot.width * cut.x, -shot.height * cut.y);
    await editor.insertPicture(await pngOf(c), '화면 갈무리.png');
  }

  // ---------------- 그림 속 글자 ----------------
  async function read() {
    const { readLines } = await import('../pdf/ocr.js');
    const src = await original();
    if (!src) return;
    const k = Math.min(4, Math.max(1, 1600 / src.canvas.width)), c = canvasOf(Math.min(9000, src.canvas.width * k), Math.min(9000, src.canvas.height * k)), g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(src.canvas, 0, 0, c.width, c.height);
    let text = '';
    try { text = await readLines(c); } catch (e) { console.warn('글자 읽기', e); notify('그림에서 글자를 읽지 못했습니다.'); return; }
    if (!text.trim()) { notify('그림에서 글자를 찾지 못했습니다.'); return; }
    const fd = await dialog('그림에서 읽은 글자', `<label class="hd-f pt-text"><span>읽은 글자</span><textarea name="text" rows="12">${esc(text)}</textarea></label>${picks('to', '넣을 곳', [['under', '그림 뒤에 넣기', '그림 뒤에'], ['clip', '클립보드로 복사', '클립보드에']], 'under')}`, { width: 460, okLabel: '넣기' });
    if (!fd) return;
    const t = fd.get('text').replace(/\r/g, '');
    if (fd.get('to') === 'clip') { await navigator.clipboard.writeText(t); notify('읽은 글자를 복사했습니다.'); return; }
    const a = editor.objects.anchor(src.o), p = { ...a, off: Math.min(editor.ops.len(a), a.off + 1) };
    editor.objects.leave(false); editor.go(p); editor.typeText(`\n${t}`);
  }

  // ---------------- 내 그림 모음 ----------------
  const shelf = {
    list: () => S.items('drawing'),
    async add() {
      const { objects, cells, ops } = editor, o = objects.sel;
      if (!o && !cells.block?.object) { notify('담을 그림이나 도형, 표를 고르십시오.'); return false; }
      if (objects.more.length) { notify('여러 개체는 하나로 묶은 뒤 담으십시오.'); return false; }
      const box = o || null;
      objects.copy();
      const { HwpDocument, blank } = await engine();
      let bytes = null, thumb = '';
      try { bytes = clipToBytes(HwpDocument, ops, blank); } catch (e) { console.warn('그림 모음', e); } finally { editor.lastCopy = null; editor.lastObject = null; }
      if (!bytes) { notify('담을 수 없는 개체입니다.'); return false; }
      const d = new HwpDocument(bytes);
      try {
        const c = JSON.parse(d.getPageControlLayout(0)).controls?.[0];
        if (c) { const p = Math.max(6, Math.max(c.w, c.h) * 0.06); thumb = d.renderPageSvg(0).replace(/<svg([^>]*?)>/, (m, a) => `<svg${a.replace(/\s(width|height|viewBox)="[^"]*"/g, '')} viewBox="${c.x - p} ${c.y - p} ${c.w + p * 2} ${c.h + p * 2}">`); }
      } catch { /* 작은 그림 없이 */ } finally { d.free(); }
      const list = await S.items('drawing'), same = { image: '그림', line: '선', group: either('묶음', 'Group') }[box?.kind] || (box ? '도형' : '표');
      await S.put({ id: S.newId(), type: 'drawing', order: (list.at(-1)?.order ?? 0) + 1, name: `${same} ${list.length + 1}`, bytes, thumb: thumb.length < 400000 ? thumb : '' });
      return true;
    },
    async use(id) {
      const x = (await S.items('drawing')).find((v) => v.id === id);
      if (!x || !editor.onlyBody('그림을 넣을')) return;
      const { HwpDocument } = await engine(), d = new HwpDocument(x.bytes);
      try { editor.edit((c) => insertDocument(editor.ops, c, d)); } catch (e) { console.warn('그림 모음', e); notify('넣을 수 없는 자리입니다.'); } finally { d.free(); }
      editor.focus();
    },
    async rename(id, name) { const x = (await S.items('drawing')).find((v) => v.id === id); if (x) await S.put({ ...x, name }); },
    drop: (id) => S.remove(id),
  };
  return { shelf, async command(cmd) { const f = { 'photo-fix': photo, capture, 'picture-text': read, shelf: () => shelf.open?.(), 'shelf-add': async () => { if (await shelf.add()) { notify('그림 모음에 담았습니다.'); shelf.changed?.(); } } }[cmd]; if (!f) return false; await f(); return true; } };
}
