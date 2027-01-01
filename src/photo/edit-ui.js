// 사진 가리기·꾸미기: 얼굴과 이름을 찾아 가리고, 자르고, 글과 화살표를 넣는다. 여러 장을 한 창에서 넘겨 가며 본다.
import { either } from '../i18n/index.js';
import './photo.css';
import { isApp, isMobileApp } from '../platform.js';
import { fitScale, fitted, pinch, settle as keepIn, toggle, zoomTo } from '../media/zoom.js';
import { dialog, esc } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';
import { askChoice } from '../convert/convert-panel.js';
import { base, patch, canvasOf, drawMarks, finish, textBox } from './draw.js';
import { findFaces } from './faces.js';
import { extOfMime, folderOf, openPhoto, outFolder, pickPhotos, fromPaths, fromFiles, readPhoto, sameMime, stampOf, toBytes } from './files.js';
import { bare, covered, dice, findNames, frame, fresh, gapFinder, hides, rectOf, roomy, rotate, savedNames, touched, unsaved, mergeSpots, pieces } from './model.js';

const TOOLS = [['move', either('이동', 'Move'), 'panview'], ['text', '글상자', 'textbox'], ['arrow', '화살표', 'arrowmark'], ['box', '네모', 'boxmark'], ['hide', '가리기', 'facehide'], ['crop', '자르기', 'crop']];
const HOWS = [['mosaic', '모자이크'], ['color', '색으로 덮기'], ['smile', '웃는 얼굴']];
const COLORS = [['#111827', '검정'], ['#ffffff', '하양'], ['#dc2626', '빨강'], ['#2563eb', '파랑'], ['#facc15', '노랑']];
const SIZES = [[0.6, '가늘게'], [1, '보통'], [1.7, either('굵게', 'Thick')]];

export function openEditor(ctx) {
  const d = dialog('사진 가리기·꾸미기', `<div class="ope">
    <div class="ope-main"><div class="ope-stage" tabindex="0" aria-label="사진"><canvas></canvas><div class="ope-empty"><button class="primary" data-do="add">사진 고르기</button><span>또는 여기에 끌어다 놓기</span></div><button class="ope-del" data-do="del" data-icon="del" hidden>고른 것 지우기</button><div class="ope-zoom" role="group" aria-label="화면 배율" hidden><button data-zoom="out" title="축소 (-)" aria-label="축소">−</button><button data-zoom="fit" title="화면에 맞추기 (0)">100%</button><button data-zoom="in" title="확대 (+)" aria-label="확대">+</button></div></div>
      <div class="ope-strip" hidden></div></div>
    <div class="ope-side">
      <div class="ope-tools" role="radiogroup" aria-label="도구">${TOOLS.map(([k, t, art]) => `<button role="radio" data-tool2="${k}" data-icon="${art}" aria-checked="${k === 'hide'}"${k === 'move' ? '' : ' aria-haspopup="dialog"'} title="${t}"><span>${t}</span>${k === 'move' ? '' : '<i class="ope-tri" aria-hidden="true"></i>'}</button>`).join('')}</div>
      <div class="ope-find"><button data-do="faces" data-icon="facehide">얼굴 찾아 가리기</button><button data-do="ask-names" data-icon="find" aria-expanded="false">글자 찾아 가리기</button><button data-do="faces-all" data-icon="photos" hidden>모든 사진에서 얼굴 찾기</button></div>
      <div class="ope-names" hidden><input type="text" class="e-names" placeholder="자람, 도담" aria-label="가릴 이름"><button class="primary" data-do="names">찾기</button></div>
      <label class="ope-file" hidden>저장할 이름 <select class="e-file"><option value="number">번호 (사진_가림_01)</option><option value="keep">원래 이름</option></select></label>
      <p class="odt-hint ope-hint" aria-live="polite"></p>
    </div></div>
    <footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="close">닫기</button><button data-do="add" data-icon="picture">사진 추가</button><button class="primary" data-do="save" data-icon="save"><span>새 파일로 저장</span></button></footer>`, { wide: true });
  d.$('header h2').insertAdjacentHTML('afterend', `<div class="ope-head">${[['undo', 'undo', '되돌리기'], ['left', 'rotl', '왼쪽으로 돌리기'], ['right', 'rotr', '오른쪽으로 돌리기']].map(([a, art, t]) => `<button data-do="${a}" data-icon="${art}" title="${t}" aria-label="${t}" disabled></button>`).join('')}</div>`);
  d.box.classList.add('ope-dialog'); applyIcons(d.box);
  const opt = { how: 'mosaic', cover: '#111827', color: '#dc2626', size: 1 }; // cover: 덮는 색, color: 글상자·화살표·네모의 색
  const stage = d.$('.ope-stage'), canvas = d.$('.ope-stage canvas'), hint = d.$('.ope-hint'), strip = d.$('.ope-strip');
  let list = [], cur = null, bmp = null, back = null, view = { k: 1, x: 0, y: 0 }, zoom = null, part = { w: 1, h: 1 }, tool = 'hide', pick = -1, drag = null, turn = 0, lost = []; // zoom: 넓혀 보는 자리(없으면 창에 맞춤), part: 보이는 사진의 크기, lost: 열지 못해 목록에서 뺀 사진
  const say = (t) => { hint.textContent = t || ''; };
  const crop = () => (tool === 'crop' ? null : cur.st.crop);

  // ---------------- 그리기
  const room = () => ({ w: Math.max(1, stage.clientWidth - 16), h: Math.max(1, stage.clientHeight - 16) });
  const seen = () => zoom || fitted(part, room(), 0, 4);
  /** 넓히고 옮긴 자리를 보인다. 창에 맞춘 것보다 작아지지는 않는다 */
  function look(v) { if (!bmp) return; zoom = v.fit || v.k <= fitScale(part, room(), 0, 4) * 1.001 ? null : v; draw(); }
  const zoomBy = (n, x = 0, y = 0) => { if (bmp && !drag) look(zoomTo(seen(), seen().k * n, x, y, part, room(), 4)); };
  function layout() { // 창에 맞춘 배율. 자르는 중에는 온 사진을 보인다
    const [fw, fh] = frame(cur.st, bmp.width, bmp.height), c = crop() || { x: 0, y: 0, w: fw, h: fh }, W = stage.clientWidth, H = stage.clientHeight;
    if (part.w !== c.w || part.h !== c.h) zoom = null; part = { w: c.w, h: c.h }; if (zoom) zoom = keepIn(zoom, part, room());
    // 넓혀 볼 때는 칸에 들어오는 만큼만 그린다
    const { k, x: zx, y: zy } = zoom || fitted(part, room(), 0, 4), l = W / 2 + zx - c.w * k / 2, t = H / 2 + zy - c.h * k / 2, l1 = Math.max(0, l), t1 = Math.max(0, t), r1 = Math.min(W, l + c.w * k), b1 = Math.min(H, t + c.h * k);
    view = { k, x: c.x + (l1 - l) / k, y: c.y + (t1 - t) / k, w: Math.max(1 / k, (r1 - l1) / k), h: Math.max(1 / k, (b1 - t1) / k) };
    canvas.style.translate = `${(l1 + r1 - W) / 2}px ${(t1 + b1 - H) / 2}px`; d.$('[data-zoom=fit]').textContent = `${Math.round(k * (window.devicePixelRatio || 1) * 100)}%`;
    const px = Math.min(2, window.devicePixelRatio || 1) * k, bk = zoom ? Math.min(1, Math.sqrt(24e6 / (fw * fh))) : Math.min(1, px);
    if (!back || back.turn !== cur.st.turn || Math.abs(back.k - bk) > 0.001) { if (back) back.c.width = 0; back = { c: base(bmp, cur.st, bk), k: bk, turn: cur.st.turn }; }
    canvas.width = Math.max(1, Math.round(view.w * px)); canvas.height = Math.max(1, Math.round(view.h * px)); canvas.style.width = `${view.w * k}px`; canvas.style.height = `${view.h * k}px`; view.px = px;
  }
  function draw(ghost = null) {
    d.$('.ope-empty').hidden = !!cur; canvas.hidden = d.$('.ope-zoom').hidden = !cur || !bmp; stage.dataset.tool = tool;
    for (const b of d.box.querySelectorAll('.ope-side button, .ope-side input, .ope-side select, .ope-head button, [data-do=save]')) b.disabled = !bmp;
    d.$('[data-do=undo]').disabled = !cur?.old.length; d.$('.ope-del').hidden = !bmp || pick < 0; d.$('[data-do=faces-all]').hidden = list.length < 2; d.$('.ope-file').hidden = !list.some(hides); d.$('[data-do=save] span').textContent = list.length > 1 ? `${list.length}장 새 파일로 저장` : '새 파일로 저장';
    for (const b of d.box.querySelectorAll('[data-tool2]')) b.setAttribute('aria-checked', String(b.dataset.tool2 === tool));
    if (!bmp) return;
    layout();
    const g = canvas.getContext('2d'); g.save(); g.scale(view.px, view.px); g.translate(-view.x, -view.y);
    const [fw, fh] = frame(cur.st, bmp.width, bmp.height); g.drawImage(back.c, 0, 0, fw, fh);
    drawMarks(g, cur.st.marks, back.c); if (ghost && ghost.kind !== 'crop') drawMarks(g, [ghost], back.c);
    const line = 1.5 / view.k, c = ghost?.kind === 'crop' ? ghost : tool === 'crop' ? cur.st.crop : null;
    if (c) { g.fillStyle = 'rgba(27, 38, 33,.55)'; g.beginPath(); g.rect(0, 0, fw, fh); g.rect(c.x, c.y, c.w, c.h); g.fill('evenodd'); g.strokeStyle = '#fff'; g.lineWidth = line; g.strokeRect(c.x, c.y, c.w, c.h); }
    const m = cur.st.marks[pick];
    if (m) { const b = outline(m); g.strokeStyle = '#1f6a52'; g.lineWidth = line * 1.3; g.setLineDash([6 / view.k, 4 / view.k]); g.strokeRect(b.x, b.y, b.w, b.h); g.setLineDash([]); g.fillStyle = '#fff'; for (const [x, y] of grips(m)) { g.beginPath(); g.arc(x, y, 5 / view.k, 0, 7); g.fill(); g.stroke(); } }
    g.restore();
  }
  const outline = (m) => (m.kind === 'text' ? textBox(canvas.getContext('2d'), m) : m.kind === 'arrow' ? { x: Math.min(m.x, m.x2), y: Math.min(m.y, m.y2), w: Math.abs(m.x2 - m.x), h: Math.abs(m.y2 - m.y) } : m);
  const grips = (m) => (m.kind === 'arrow' ? [[m.x, m.y], [m.x2, m.y2]] : m.kind === 'text' ? [[outline(m).x + outline(m).w, outline(m).y + outline(m).h]] : [[m.x, m.y], [m.x + m.w, m.y], [m.x, m.y + m.h], [m.x + m.w, m.y + m.h]]);
  const drawStrip = () => { strip.hidden = list.length < 2; strip.innerHTML = list.map((f, i) => `<button data-go="${i}" aria-current="${f === cur}" title="${esc(f.name)}">${f.thumb ? `<img src="${f.thumb}" alt="">` : ''}<span>${i + 1}</span>${hides(f) ? '<i title="가린 곳 있음">●</i>' : ''}</button>`).join(''); strip.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); };
  const thumb = () => { if (!cur || !bmp) return; const c = base(bmp, cur.st, Math.min(1, 90 / Math.max(bmp.width, bmp.height))), k = c.width / frame(cur.st, bmp.width, bmp.height)[0], g = c.getContext('2d'); g.scale(k, k); drawMarks(g, cur.st.marks, c); cur.thumb = c.toDataURL('image/jpeg', 0.7); c.width = 0; };

  // ---------------- 고치기
  function change(next) { cur.old.push(cur.st); if (cur.old.length > 100) cur.old.shift(); cur.st = next; }
  const put = (marks) => change({ ...cur.st, marks });
  const settle = () => { draw(); thumb(); drawStrip(); };
  const hideMark = (r, oval, seed = dice()) => ({ kind: 'hide', oval, seed, how: opt.how, color: opt.cover, ...r });
  const unit = () => { const [fw, fh] = frame(cur.st, bmp.width, bmp.height), c = cur.st.crop; return Math.max(c ? Math.max(c.w, c.h) : Math.max(fw, fh), 1) / 100 * opt.size; };
  async function show(f) {
    if (cur && cur !== f) thumb();
    const my = ++turn; cur = f; pick = -1; zoom = null; bmp?.close?.(); bmp = null; back = null; drawStrip(); draw(); if (!f) return true;
    say('사진 여는 중');
    try {
      const bytes = await readPhoto(f), stamp = await stampOf(bytes), r = await openPhoto(f, bytes); if (my !== turn) { r.bmp.close?.(); return false; }
      bmp = r.bmp; f.info = r.info; f.px = [bmp.width, bmp.height]; say();
      // 그 사이 원본이 바뀌었으면 가린 자리가 맞지 않는다. 고친 것을 거두고 다시 보게 한다
      if (f.stamp && f.stamp !== stamp) { if (touched(f.st)) { change(fresh()); ctx.notify(`${f.name}: 원본 사진이 바뀌어 고친 내용을 취소했습니다.`); } delete f.faces; delete f.names; }
      f.stamp = stamp; settle(); return true;
    } catch (e) { if (my === turn) { list = list.filter((x) => x !== f); lost.push(f.name); cur = null; ctx.notify(`${f.name}: ${e.message || e}`); await show(list[0] || null); say(); } return false; }
  }
  async function add(files) {
    const fresh0 = files.slice(0, Math.max(0, 200 - list.length)).map((f) => { const st = fresh(); return { ...f, st, kept: st, old: [] }; }); if (!fresh0.length) { ctx.notify('사진 파일(JPG·PNG·HEIC·WEBP 등)을 고르십시오.'); return; }
    if (files.length > fresh0.length) ctx.notify('한 번에 200장까지 넣을 수 있습니다.');
    list.push(...fresh0); await show(fresh0[0]);
  }
  async function faces(job) { // 지금 사진에서 찾아 가린다 → 새로 가린 수
    const f = cur, src = base(bmp, f.st); let found;
    try { found = await findFaces(src); } catch (e) { job.check(); f.faces = 'fail'; throw e; } finally { src.width = 0; }
    job.check(); const [fw, fh] = frame(f.st, bmp.width, bmp.height), more = found.filter(([x, y, w, h]) => !covered(f.st.marks, rectOf(x, y, x + w, y + h, fw, fh), { oval: true })).map((q) => roomy(q, fw, fh)).filter((r) => r.w > 1 && r.h > 1).map((r) => hideMark(r, true));
    f.faces = found.length; if (more.length) put([...f.st.marks, ...more]);
    settle(); return more.length;
  }
  async function facesAll(job) {
    const all = [...list], none = [], bad = []; let n = 0; // 열지 못한 사진은 show가 목록에서 빼므로, 처음 목록을 따로 들고 돈다
    for (const [i, f] of all.entries()) {
      job.progress(i / all.length, `${i + 1} / ${all.length} 찾는 중`);
      if (await show(f)) try { n += await faces(job); if (!f.faces) none.push(f); } catch (e) { job.check(); console.error(e); bad.push(f); }
    }
    d.progress(0, ''); await show(list[0] || null);
    const which = (l) => `${l.length}장(${l.slice(0, 10).map((f) => list.indexOf(f) + 1).join(', ')}번${l.length > 10 ? ' 등' : ''})`, gone = all.filter((f) => !list.includes(f));
    say([`얼굴 ${n}곳을 가렸습니다.`, none.length ? `얼굴을 찾지 못한 사진 ${which(none)}.` : '', bad.length ? `얼굴 찾기에 실패한 사진 ${which(bad)}.` : '', gone.length ? `열지 못해 뺀 사진 ${gone.length}장.` : '', CHECK].filter(Boolean).join(' '));
  }
  const CHECK = '찾지 못한 얼굴이 있을 수 있습니다.';
  async function names(job) {
    const want = d.$('.e-names').value.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean);
    if (!want.length) { ctx.notify('가릴 글자를 적으십시오.'); d.$('.e-names').focus(); return; }
    const { readCanvas } = await import('../pdf/ocr.js');
    // 먼저 사진 전체를 줄여 큰 글자를 찾고, 큰 사진이면 겹치게 나눈 조각을 본디 크기로 다시 읽어 작은 글자를 찾는다
    const [fw, fh] = frame(cur.st, bmp.width, bmp.height), side = isMobileApp() ? 960 : 1280, long = Math.max(fw, fh), k = Math.min(Math.max(1, 1280 / long), 2400 / long), spots = [], cuts = pieces(fw, fh, side);
    const look = async (c, x0, y0, by) => { const g = c.getContext('2d'), lines = await job.wait(readCanvas(c, { side })); for (const [x, y, w, h] of findNames(lines, want, gapFinder(g.getImageData(0, 0, c.width, c.height)))) spots.push([x0 + x / by, y0 + y / by, w / by, h / by]); c.width = 0; };
    const c = canvasOf(fw * k, fh * k), b = base(bmp, cur.st, Math.min(1, k)); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.width = 0; await look(c, 0, 0, k);
    for (const [i, r] of cuts.entries()) { job.progress((i + 1) / (cuts.length + 1), `${i + 1} / ${cuts.length} 읽는 중`); await look(patch(bmp, cur.st, r), r.x, r.y, 1); }
    if (cuts.length) job.progress(0, '');
    const found = mergeSpots(spots), more = found.map(([x, y, w, h]) => rectOf(x, y, x + w, y + h, fw, fh)).filter((r) => !covered(cur.st.marks, r)).map((r) => ({ ...hideMark(r, false), ...(opt.how === 'smile' ? { how: 'mosaic' } : {}) })); // 글줄은 둥근 얼굴로 덮이지 않는다
    cur.names = found.length; if (more.length) put([...cur.st.marks, ...more]);
    settle(); say(more.length ? `글자가 있는 곳 ${more.length}곳을 가렸습니다. 비슷한 글자도 함께 가렸으니 확인하십시오.` : '글자를 찾지 못했습니다.');
  }
  const run = async (text, job) => { say(text); try { await d.work(job); } catch (e) { console.error(e); ctx.notify(`${e?.message || e}`); say(); } finally { if (d.back.isConnected) draw(); } };

  async function save() {
    const none = list.filter((f) => !touched(f.st)).length, left = bare(list), gone = lost.length ? `열지 못한 사진 ${lost.length}장은 저장되지 않습니다.` : ''; let some = list;
    if (left.length && list.length === 1) {
      const why = left[0].why, a = await askChoice({ title: '새 파일로 저장', text: `${{ '얼굴 찾기 실패': '얼굴 찾기에 실패한 사진입니다.', '가린 곳이 잘려 나감': '가린 곳이 모두 잘려 나간 사진입니다.' }[why] || '가린 곳이 없는 사진입니다.'} 저장하시겠습니까?${gone ? `\n\n${gone}` : ''}`, buttons: [{ a: 'cancel', label: '취소', primary: true }, { a: 'go', label: '저장' }] });
      if (a !== 'go') return;
    } else if (left.length) { // 가리기를 쓴 묶음: 가리지 못한 사진이 섞여 나가지 않게 먼저 알린다
      const hid = list.filter((f) => !left.some((x) => x.f === f)), names = left.slice(0, 8).map((x) => `${list.indexOf(x.f) + 1}번 ${x.f.name}: ${x.why}`);
      const a = await askChoice({ title: '새 파일로 저장', text: `${left.some((x) => x.f.faces === 'fail') ? '가린 곳이 없거나 얼굴 찾기에 실패한' : '가린 곳이 없는'} 사진이 ${left.length}장 있습니다. 저장할 사진을 고르십시오.\n\n${names.join('\n')}${left.length > 8 ? `\n외 ${left.length - 8}장` : ''}${gone ? `\n\n${gone}` : ''}`, focus: hid.length ? 'hid' : 'cancel', buttons: [...(hid.length ? [{ a: 'hid', label: `가린 사진 ${hid.length}장만 저장`, primary: true }] : []), { a: 'all', label: '모두 저장' }, { a: 'cancel', label: '취소' }] });
      if (a !== 'hid' && a !== 'all') return; if (a === 'hid') some = hid;
    } else if (none && none < list.length) { const a = await askChoice({ title: '새 파일로 저장', text: `${list.length}장 가운데 ${none}장은 고치지 않았습니다. 저장할 사진을 고르십시오.${gone ? `\n\n${gone}` : ''}`, focus: 'edited', buttons: [{ a: 'edited', label: '고친 것만 저장', primary: true }, { a: 'all', label: '모두 저장' }, { a: 'cancel', label: '취소' }] }); if (a !== 'edited' && a !== 'all') return; if (a === 'edited') some = list.filter((f) => touched(f.st)); } else if (gone) {
      const a = await askChoice({ title: '새 파일로 저장', text: `${gone} 저장하시겠습니까?\n\n${lost.slice(0, 8).join('\n')}`, buttons: [{ a: 'go', label: '저장' }, { a: 'cancel', label: '취소', primary: true }] }); if (a !== 'go') return;
    }
    await d.work(async (job) => {
      const out = await outFolder('사진.zip', folderOf(some[0])); if (!out) return; job.check();
      lost = []; const bad = [], done = [], mimes = some.map((f) => sameMime(f.name)), names = savedNames(some, mimes.map((m) => extOfMime[m]), d.$('.e-file').value === 'keep');
      for (const [i, f] of some.entries()) {
        job.progress(i / some.length, `${i + 1} / ${some.length} 저장하는 중`);
        try {
          let b = bmp;
          if (f !== cur) { // 보고 있는 사진은 화면에서 본 그대로, 나머지는 다시 읽되 가릴 때 본 사진과 같을 때만
            const from = await readPhoto(f); if (f.stamp && f.stamp !== (await stampOf(from))) throw new Error('원본 사진이 바뀌었습니다. 다시 확인하십시오.');
            b = (await openPhoto(f, from)).bmp;
          }
          const c = finish(b, f.st); if (b !== bmp) b.close?.(); const bytes = await toBytes(c, mimes[i], 0.92); c.width = 0; job.check(); await out.put(names[i], bytes); done.push([f, f.st]);
        } catch (e) { job.check(); bad.push(`· ${f.name}: ${e.message || e}`); }
      }
      job.check(); const ok = some.length - bad.length, where = ok ? await out.done() : null; job.progress(where ? 1 : 0, where ? `${ok}장을 저장했습니다` : '');
      if (where) { for (const [f, st] of done) f.kept = st; ctx.status(`사진 ${ok}장을 ${where}에 저장했습니다`); }
      if (bad.length) ctx.notify(`${bad.length}장은 저장하지 못했습니다.\n${bad.slice(0, 5).join('\n')}`);
    }, (e) => ctx.notify(`저장하지 못했습니다.\n${e?.message || e}`));
    if (d.back.isConnected) draw();
  }

  // ---------------- 마우스와 글쇠
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / view.k + view.x, (e.clientY - r.top) / view.k + view.y]; };
  // 두 손가락(어느 도구에서나), '이동' 도구, 가운데 단추, 스페이스를 누른 채 끌기는 보는 자리만 옮긴다
  const downs = new Map(); let from = null, held = false;
  const spot = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  const grab = () => { from = downs.size ? { v: seen(), at: [...downs.values()].slice(0, 2) } : null; stage.classList.toggle('pan', !!from); };
  const hold = (on) => { held = on; stage.classList.toggle('held', on); };
  stage.addEventListener('pointerdown', (e) => {
    if (!bmp || d.busy || e.button > 1 || e.target.closest('button, textarea')) return;
    if (downs.size >= 2) return; downs.set(e.pointerId, spot(e)); try { stage.setPointerCapture(e.pointerId); } catch { /* 이미 뗀 손가락 */ }
    if (from || downs.size === 2 || tool === 'move' || held || e.button === 1) { if (e.button === 1) e.preventDefault(); stage.focus({ preventScroll: true }); drag = null; draw(); grab(); return; }
    if (e.target !== canvas) return;
    const [x, y] = at(e), near = (e.pointerType === 'mouse' ? 9 : 16) / view.k; stage.focus({ preventScroll: true });
    if (tool !== 'crop') {
      const m = cur.st.marks[pick], g = m ? grips(m).findIndex(([a, b]) => Math.hypot(a - x, b - y) < near) : -1;
      if (g >= 0) { drag = { how: 'grip', g, m, x, y }; return; }
      let hit = -1; cur.st.marks.forEach((q, i) => { const b = outline(q), p = q.kind === 'arrow' ? near : 0; if (x > b.x - p && x < b.x + b.w + p && y > b.y - p && y < b.y + b.h + p && (q.kind !== 'box' || Math.min(x - b.x, b.x + b.w - x, y - b.y, b.y + b.h - y) < near)) hit = i; });
      if (hit >= 0) { pick = hit; drag = { how: 'move', m: cur.st.marks[hit], x, y }; draw(); return; }
    }
    pick = -1; drag = { how: 'new', x, y, seed: dice() }; draw();
  });
  const moved = (x, y) => {
    const [fw, fh] = frame(cur.st, bmp.width, bmp.height), { m, how, g } = drag, dx = x - drag.x, dy = y - drag.y;
    if (how === 'move') return { ...m, x: m.x + dx, y: m.y + dy, ...(m.kind === 'arrow' ? { x2: m.x2 + dx, y2: m.y2 + dy } : {}) };
    if (how === 'grip') {
      if (m.kind === 'arrow') return g ? { ...m, x2: x, y2: y } : { ...m, x, y };
      if (m.kind === 'text') return { ...m, size: Math.max(8, m.size * Math.max(0.1, (y - m.y) / outline(m).h)) };
      const ox = g % 2 ? m.x : m.x + m.w, oy = g > 1 ? m.y : m.y + m.h; return { ...m, ...rectOf(ox, oy, x, y, fw, fh) };
    }
    if (tool === 'arrow') return { kind: 'arrow', x: drag.x, y: drag.y, x2: x, y2: y, color: opt.color, line: unit() * 0.7 };
    const r = rectOf(drag.x, drag.y, x, y, fw, fh);
    return tool === 'hide' ? hideMark(r, false, drag.seed) : tool === 'crop' ? { kind: 'crop', ...r } : { kind: 'box', color: opt.color, line: unit() * 0.6, ...r };
  };
  stage.addEventListener('pointermove', (e) => {
    if (from) {
      if (!downs.has(e.pointerId)) return; downs.set(e.pointerId, spot(e)); const now = [...downs.values()];
      if (now.length > 1) look(pinch(from.v, from.at, now, part, room(), 4)); else if (zoom) look(keepIn({ ...from.v, x: from.v.x + now[0][0] - from.at[0][0], y: from.v.y + now[0][1] - from.at[0][1] }, part, room()));
      return;
    }
    if (!drag) return; const [x, y] = at(e), m = moved(x, y);
    if (drag.how === 'new') { if (tool !== 'text') draw(m); return; }
    const st = cur.st; cur.st = { ...st, marks: st.marks.map((q, i) => (i === pick ? m : q)) }; draw(); cur.st = st;
  });
  const drop = (e) => {
    downs.delete(e.pointerId); if (from) { grab(); return; }
    if (!drag) return; const [x, y] = at(e), far = Math.hypot(x - drag.x, y - drag.y) * view.k > 5, m = far ? moved(x, y) : null, how = drag.how; drag = null;
    if (how !== 'new') { if (far) put(cur.st.marks.map((q, i) => (i === pick ? m : q))); settle(); return; }
    if (tool === 'text' && !far) { typing(x, y); return; }
    if (m && tool !== 'text' && (m.kind === 'arrow' || (m.w > 2 && m.h > 2))) { if (tool === 'crop') { const { kind, ...c } = m; change({ ...cur.st, crop: c }); } else { put([...cur.st.marks, m]); pick = cur.st.marks.length - 1; } settle(); return; }
    draw();
  };
  stage.addEventListener('pointerup', drop); stage.addEventListener('pointercancel', (e) => { downs.delete(e.pointerId); if (from) { grab(); return; } drag = null; draw(); });
  stage.addEventListener('wheel', (e) => { if (!bmp || d.busy || stage.querySelector('.ope-type')) return; e.preventDefault(); zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaMode ? e.deltaY * 20 : e.deltaY)) / 300), ...spot(e)); }, { passive: false });
  stage.addEventListener('keyup', (e) => { if (e.key === ' ') hold(false); }); stage.addEventListener('blur', () => hold(false));
  stage.addEventListener('dblclick', (e) => { if (e.target.closest('button')) return; if (tool === 'move' && bmp) { look(toggle({ ...seen(), fit: !zoom }, ...spot(e), part, room(), window.devicePixelRatio || 1, 4)); return; } const m = cur?.st.marks[pick]; if (m?.kind === 'text') typing(m.x, m.y, pick); e.preventDefault(); });
  function typing(x, y, old = -1) {
    const m = cur.st.marks[old] || { kind: 'text', x, y: y - unit() * 2.6, size: unit() * 4, color: opt.color, text: '' }, t = document.createElement('textarea'), r = canvas.getBoundingClientRect(), s = stage.getBoundingClientRect();
    t.className = 'ope-type'; t.value = m.text; t.rows = 1; t.placeholder = '글'; t.setAttribute('aria-label', '사진에 넣을 글');
    t.style.cssText = `left:${r.left - s.left + (m.x - view.x) * view.k}px;top:${r.top - s.top + (m.y - view.y) * view.k}px;font-size:${Math.max(12, m.size * view.k)}px;color:${m.color}`;
    let over = false; const end = (ok) => { if (over) return; over = true; const text = t.value.replace(/\s+$/, ''); t.remove(); if (ok && text !== m.text) { if (!text) { if (old >= 0) { put(cur.st.marks.filter((_, i) => i !== old)); pick = -1; } } else if (old >= 0) put(cur.st.marks.map((q, i) => (i === old ? { ...q, text } : q))); else { put([...cur.st.marks, { ...m, text }]); pick = cur.st.marks.length - 1; } } settle(); stage.focus({ preventScroll: true }); };
    t.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') end(false); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) end(true); }); t.addEventListener('blur', () => end(true)); t.addEventListener('pointerdown', (e) => e.stopPropagation());
    stage.append(t); setTimeout(() => t.focus());
  }
  d.box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('.e-names') && !e.isComposing) { e.preventDefault(); act('names'); return; }
    if (e.target.matches('input, textarea, select') || !cur || d.busy) return;
    if (e.key === ' ' && e.target === stage) { hold(true); e.preventDefault(); return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && ['+', '=', '-', '0'].includes(e.key)) { zoomed({ '-': 'out', 0: 'fit' }[e.key] || 'in'); e.preventDefault(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && pick >= 0) { act('del'); e.preventDefault(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { act('undo'); e.preventDefault(); }
    if ((e.key === 'PageDown' || e.key === 'PageUp') && list.length > 1) { show(list[(list.indexOf(cur) + (e.key === 'PageDown' ? 1 : list.length - 1)) % list.length]); e.preventDefault(); }
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (mv && pick >= 0 && e.target === stage) { const m = cur.st.marks[pick], s = (e.shiftKey ? 10 : 1) / view.k; drag = { how: 'move', m, x: 0, y: 0 }; const next = moved(mv[0] * s, mv[1] * s); drag = null; put(cur.st.marks.map((q, i) => (i === pick ? next : q))); settle(); e.preventDefault(); }
  });
  const zoomed = (z) => (z === 'fit' ? look(fitted(part, room(), 0, 4)) : zoomBy(z === 'in' ? 1.25 : 0.8));
  async function act(a) {
    if (a === 'add') { const got = await pickPhotos(); if (got.length) await add(got); return; }
    if (!bmp) return;
    if (a === 'faces') await run('얼굴 찾는 중', async (job) => { const n = await faces(job); say(n ? `얼굴 ${n}곳을 가렸습니다. ${CHECK}` : `새로 찾은 얼굴이 없습니다. ${CHECK}`); });
    if (a === 'faces-all') await run('얼굴 찾는 중', facesAll);
    if (a === 'ask-names') { // 적는 칸은 누를 때만 나온다
      const box = d.$('.ope-names'), on = box.hidden;
      box.hidden = !on; d.$('[data-do=ask-names]').setAttribute('aria-expanded', String(on)); if (on) d.$('.e-names').focus();
    }
    if (a === 'names') await run('글자 찾는 중', names);
    if (a === 'left' || a === 'right') { const g = canvas.getContext('2d'), sized = cur.st.marks.map((m) => { if (m.kind !== 'text') return m; const t = textBox(g, m); return { ...m, tw: t.w, th: t.h }; }); change(rotate({ ...cur.st, marks: sized }, a === 'right' ? 1 : -1, bmp.width, bmp.height)); pick = -1; settle(); }
    if (a === 'undo' && cur.old.length) { cur.st = cur.old.pop(); pick = -1; settle(); }
    if (a === 'del' && pick >= 0) { put(cur.st.marks.filter((_, i) => i !== pick)); pick = -1; settle(); }
    if (a === 'uncrop') { change({ ...cur.st, crop: null }); settle(); }
    if (a === 'save') await save();
  }
  d.box.addEventListener('click', (e) => {
    if (d.busy) return;
    const a = e.target.closest('[data-do]')?.dataset.do, t = e.target.closest('[data-tool2]')?.dataset.tool2, go = e.target.closest('[data-go]')?.dataset.go;
    const z = e.target.closest('[data-zoom]')?.dataset.zoom; if (z) zoomed(z);
    if (a) act(a); if (go) show(list[Number(go)]);
    if (t) { const b = e.target.closest('[data-tool2]'), more = t === tool || !!e.target.closest('.ope-tri'); if (t !== tool) { shut(); tool = t; pick = -1; draw(); say(); } if (more && tool !== 'move') options(b); }
  });
  // ---------------- 도구의 옵션: 단추의 세모나, 이미 고른 도구를 한 번 더 누르면 나온다
  let pop = null; const shut = () => { if (!pop) return; pop.remove(); pop = null; document.removeEventListener('pointerdown', away, true); }, away = (e) => { if (!pop.contains(e.target) && !e.target.closest?.('[data-tool2]')) shut(); };
  function options(button) {
    const again = pop?.dataset.of === tool; shut(); if (again) return;
    const one = (k, list, now) => list.map(([v, t]) => `<button type="button" role="radio" data-set="${k}" data-v="${v}" aria-checked="${String(v) === String(now)}">${t}</button>`).join(''), color = (k, now) => `<div class="ope-colors" role="radiogroup" aria-label="색">${COLORS.map(([v, t]) => `<button type="button" role="radio" data-set="${k}" data-v="${v}" style="--c:${v}" title="${t}" aria-label="${t}" aria-checked="${v === now}"></button>`).join('')}</div>`;
    pop = document.createElement('div'); pop.className = 'ope-pop'; pop.dataset.of = tool; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', `${TOOLS.find(([k]) => k === tool)[1]} 옵션`);
    pop.innerHTML = tool === 'hide' ? `<div class="ope-list" role="radiogroup" aria-label="가리는 모양">${one('how', HOWS, opt.how)}</div>${opt.how === 'color' ? color('cover', opt.cover) : ''}` : tool === 'crop' ? `<div class="ope-list"><button type="button" data-do="uncrop"${cur?.st.crop ? '' : ' disabled'}>자르기 되돌리기</button></div>` : `${color('color', opt.color)}<div class="ope-sizes" role="radiogroup" aria-label="굵기">${one('size', SIZES, opt.size)}</div>`;
    document.body.append(pop); const b = button.getBoundingClientRect(), r = pop.getBoundingClientRect(), side = innerWidth > 760; // 컴퓨터는 단추 옆에, 휴대폰은 단추 위에
    pop.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, side ? b.right + 6 : b.left + b.width / 2 - r.width / 2))}px`; pop.style.top = `${Math.max(8, Math.min(innerHeight - r.height - 8, side ? b.top : b.top - r.height - 8))}px`;
    (pop.querySelector('[aria-checked=true]') || pop.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); shut(); button.focus(); } });
    pop.addEventListener('click', (e) => { const x = e.target.closest('button'); if (!x) return; if (x.dataset.do) { shut(); act(x.dataset.do); return; } choose(x.dataset.set, x.dataset.v); const stay = x.dataset.set === 'how' && x.dataset.v === 'color'; shut(); if (stay) options(button); });
    document.addEventListener('pointerdown', away, true);
  }
  function choose(k, v) {
    opt[k] = k === 'size' ? Number(v) : v; const m = cur?.st.marks[pick]; // 고른 것이 있으면 그것도 바꾼다
    const next = !m || d.busy ? null : k === 'how' ? m.kind === 'hide' && { how: v, color: opt.cover } : k === 'cover' ? m.kind === 'hide' && { color: v } : k === 'color' ? m.kind !== 'hide' && { color: v } : m.kind === 'text' ? { size: unit() * 4 } : m.line && { line: unit() * (m.kind === 'box' ? 0.6 : 0.7) };
    if (next) { put(cur.st.marks.map((q, i) => (i === pick ? { ...q, ...next } : q))); settle(); } else draw();
  }
  d.dropPaths = async (paths) => { if (!d.busy) add(await fromPaths(paths)); };
  d.back.addEventListener('dragover', (e) => e.preventDefault());
  d.back.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!isApp() && !d.busy) add(fromFiles(e.dataTransfer?.files || [])); });
  const size = new ResizeObserver(() => { if (bmp && !drag) draw(); }); size.observe(stage);
  const close = d.close; // 저장하지 않은 것이 있으면 닫기 전에 묻는다
  d.close = async () => {
    if (list.some(unsaved)) { const a = await askChoice({ title: '사진 가리기·꾸미기', text: '저장하지 않은 사진이 있습니다. 창을 닫으시겠습니까?', buttons: [{ a: 'cancel', label: '계속 고치기', primary: true }, { a: 'go', label: '저장 안 함', danger: true }] }); if (a !== 'go') return; }
    shut(); size.disconnect(); bmp?.close?.(); close();
  };
  draw(); say('');
  if (TOOLS.some(([k]) => k === ctx.start)) { tool = ctx.start; draw(); }
  // 보기에서 '사진 고치기'로 넘어온 것. start가 '찾아 가리기'면 사진을 연 뒤 바로 시작한다
  if (ctx.files?.length) add(ctx.files).then(() => { if (bmp && ctx.start === 'faces') act('faces'); if (bmp && ctx.start === 'names') d.$('[data-do="ask-names"]').click(); });
  return Object.assign(d, { add });
}
