// 소리 자르기·잇기 창: 앞뒤 자르기, 나누기, 여러 개 잇기, 점점 크게·작게, 크기 고르게, MP3·WAV로 바꾸기.
import './sound.css';
import { isApp, readPath, saveBytes, sizeText } from '../platform.js';
import { dialog, esc } from '../tools/tools-panel.js';
import { askChoice } from '../convert/convert-panel.js';
import { applyIcons, icon } from '../ui/icons.js';
import { folderOf, outFolder } from '../photo/files.js';
import { soundEngine } from './engine.js';
import { canSound, clock, columns, hurtText, job, lossOf, loudPart, outNames, seconds, SOUND_EXTS, split, total, trim, WAV_MOST, wavSize } from './model.js';

const MOST = 500 * 1048576, LONGEST = 3 * 3600;
const secs = [0, 1, 2, 3, 5, 10], pick = (list, now, word) => list.map((s) => `<option value="${s}" ${s === now ? 'selected' : ''}>${word(s)}</option>`).join('');
let seq = 0;

export function openSound(ctx, first = []) {
  const d = dialog('소리 자르기·잇기', `<div class="osn-pick"><div class="osn-empty odc-list"><div class="odc-empty"><div class="odc-pick"><button class="odc-pickbtn" data-pick="files" data-icon="sound"><b>소리 고르기</b></button></div><span class="odc-empty-hint">또는 여기에 끌어다 놓기</span></div></div>
      <ul class="osn-list" hidden></ul><div class="odc-listbar osn-bar" hidden><button data-pick="files" data-icon="sound">소리 추가</button><button data-pick="clear" data-icon="clear">비우기</button><span class="grow"></span><span class="odc-count"></span></div></div>
    <div class="odc-opts odt-grid">
      <label class="s-many">사이 <select class="s-gap"><option value="0">바로 이어서</option><option value="-2">2초 겹쳐 부드럽게</option><option value="-5">5초 겹쳐 부드럽게</option><option value="1">1초 쉬기</option><option value="2">2초 쉬기</option><option value="3">3초 쉬기</option><option value="5">5초 쉬기</option><option value="10">10초 쉬기</option></select></label>
      <label>형식 <select class="s-type"><option value="mp3">MP3</option><option value="wav">WAV</option></select></label>
      <label class="s-kbps">음질 <select class="s-q"><option value="256">높게</option><option value="192" selected>보통</option><option value="96">낮게</option></select></label>
      <label class="s-many">저장 <select class="s-how"><option value="one">하나로 이어서</option><option value="each">따로따로</option></select></label>
      <label class="chk"><input type="checkbox" class="s-even"> 소리 크기 고르게</label>
    </div>
    <footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="close">닫기</button><button data-act="all" data-icon="play">모두 듣기</button><button class="primary" data-act="go" data-icon="save">저장</button></footer>`, { wide: true });
  d.box.classList.add('osn-dialog'); applyIcons(d.box);
  const eng = soundEngine(), ul = d.$('.osn-list'), tauri = window.__TAURI__;
  let clips = [], on = null, playing = null, turn = 0, loading = false, over = false;
  const byId = (id) => clips.find((c) => c.id === Number(id)), rowOf = (c) => ul.querySelector(`[data-id="${c.id}"]`), good = () => clips.filter((c) => c.src.seconds);
  const gap = () => Number(d.$('.s-gap').value), opts = (more) => ({ even: d.$('.s-even').checked, gap: gap(), ...more });

  // ---- 목록 그리기
  const about = (c) => (c.bad ? esc(c.bad) : !c.src.seconds ? `읽는 중${c.src.at ? ` ${Math.round(c.src.at * 100)}%` : ''}` : `${clock(c.to - c.from)}${c.to - c.from < c.src.seconds - 0.05 ? ` (전체 ${clock(c.src.seconds)})` : ''} · ${c.src.size ? sizeText(c.src.size) : ''}${c.fadeIn ? ' · 점점 크게' : ''}${c.fadeOut ? ' · 점점 작게' : ''}${hurtText(c.src) ? ` · <em>${hurtText(c.src)}</em>` : ''}`);
  const html = (c, i) => { const ok = !!c.src.seconds; return `<li data-id="${c.id}" class="${c.bad ? 'bad' : ''} ${c === on ? 'on' : ''}">
    <div class="osn-top"><button class="osn-play" data-do="play" title="듣기" aria-label="${esc(c.src.name)} 듣기" ${ok ? '' : 'disabled'}>▶</button><span class="osn-name"><b title="${esc(c.src.path || c.src.name)}">${esc(c.src.name)}</b><small>${about(c)}</small></span>
      <span class="odt-row-btns"><button data-do="up" title="위로" aria-label="위로" ${i ? '' : 'disabled'}>↑</button><button data-do="down" title="아래로" aria-label="아래로" ${i < clips.length - 1 ? '' : 'disabled'}>↓</button><button data-do="del" title="빼기" aria-label="빼기">✕</button></span></div>
    ${ok ? `<div class="osn-wave"><canvas></canvas><i class="osn-now" hidden></i><span class="osn-end" data-end="from" role="slider" tabindex="0" aria-label="시작 자리"></span><span class="osn-end" data-end="to" role="slider" tabindex="0" aria-label="끝 자리"></span></div>
    <div class="osn-more" ${c === on ? '' : 'hidden'}><label>시작 <input data-at="from" inputmode="decimal"></label><label>끝 <input data-at="to" inputmode="decimal"></label><button data-do="quiet" >앞뒤 조용한 곳 빼기</button><button data-do="cut" >빨간 줄에서 나누기</button>
      <label>점점 크게 <select data-fade="fadeIn">${pick(secs, c.fadeIn, (s) => (s ? `${s}초` : '없이'))}</select></label><label>점점 작게 <select data-fade="fadeOut">${pick(secs, c.fadeOut, (s) => (s ? `${s}초` : '없이'))}</select></label><label>크기 <select data-fade="gain">${pick([-12, -6, -3, 0, 3, 6, 12], c.gain, (s) => (s ? `${s > 0 ? '크게 +' : '작게 '}${s}` : '그대로'))}</select></label></div>` : ''}</li>`; };
  const place = (c) => { // 자르는 자리와 물결만 다시
    const li = rowOf(c); if (!li || !c.src.seconds) return;
    const L = c.src.seconds, w = li.querySelector('.osn-wave');
    for (const e of w.querySelectorAll('.osn-end')) { const t = c[e.dataset.end]; e.style.left = `${(t / L) * 100}%`; e.setAttribute('aria-valuenow', t.toFixed(1)); e.setAttribute('aria-valuemin', '0'); e.setAttribute('aria-valuemax', L.toFixed(1)); e.setAttribute('aria-valuetext', clock(t)); }
    for (const e of li.querySelectorAll('[data-at]')) if (e !== document.activeElement) e.value = clock(c[e.dataset.at]);
    const now = w.querySelector('.osn-now'); now.hidden = c.now == null; if (c.now != null) now.style.left = `${(c.now / L) * 100}%`;
    li.querySelector('small').innerHTML = about(c); wave(c, w.querySelector('canvas')); sum();
  };
  const wave = (c, cv) => {
    const k = devicePixelRatio || 1, W = Math.round(cv.clientWidth * k), H = Math.round(cv.clientHeight * k); if (!W) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const g = cv.getContext('2d'), css = getComputedStyle(cv), step = Math.max(2, Math.round(2 * k)), n = Math.ceil(W / step), L = c.src.seconds;
    if (c.src.cols?.length !== n) c.src.cols = columns(c.src.peaks, n);
    g.clearRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * L, inside = t >= c.from && t <= c.to; let v = c.src.cols[i];
      if (inside && c.fadeIn && t - c.from < c.fadeIn) v *= (t - c.from) / c.fadeIn; if (inside && c.fadeOut && c.to - t < c.fadeOut) v *= (c.to - t) / c.fadeOut;
      const h = Math.max(k, v * (H - 8 * k)); g.globalAlpha = inside ? 1 : 0.35; g.fillStyle = css.getPropertyValue(inside ? '--accent' : '--muted'); g.fillRect(i * step, (H - h) / 2, step - Math.max(1, k * 0.6), h);
    }
    g.globalAlpha = 1;
  };
  const each0 = () => good().length > 1 && d.$('.s-how').value === 'each'; // 따로따로 저장
  const sum = () => {
    const ok = good(), many = clips.length > 1, each = each0();
    for (const e of d.box.querySelectorAll('.s-many')) e.hidden = !many; if (d.$('.s-gap').closest('label')) d.$('.s-gap').disabled = each;
    d.$('.s-kbps').hidden = d.$('.s-type').value !== 'mp3';
    const wav = d.$('.s-type').value === 'wav' && ok.length ? ` · ${sizeText(each ? ok.reduce((n, c) => n + wavSize([c], 0), 0) : wavSize(ok, gap()))}` : '';
    d.$('.odc-count').textContent = `${clips.length}개 · ${each ? '' : '이으면 '}${clock(total(ok, each ? 0 : gap()), false)}${wav}`;
    if (!d.busy) { d.$('[data-act=go]').disabled = !ok.length || loading; d.$('[data-act=all]').disabled = !ok.length || loading; }
  };
  const draw = () => {
    d.$('.osn-empty').hidden = clips.length > 0; d.$('.osn-bar').hidden = !clips.length; ul.hidden = !clips.length;
    const top = ul.scrollTop; ul.innerHTML = clips.map(html).join(''); ul.scrollTop = top; for (const c of clips) place(c); sum(); mark();
  };
  const mark = () => { for (const b of ul.querySelectorAll('.osn-play')) { const yes = playing && playing.id === Number(b.closest('li').dataset.id); b.classList.toggle('on', !!yes); b.textContent = yes ? '■' : '▶'; } const all = playing?.id === 0; d.$('[data-act=all]').innerHTML = `${icon(all ? 'pause' : 'play', 18)}<span>${all ? '멈추기' : '모두 듣기'}</span>`; };
  const select = (c) => { if (on === c) return; on = c; for (const li of ul.children) { const me = Number(li.dataset.id) === c?.id; li.classList.toggle('on', me); const m = li.querySelector('.osn-more'); if (m) m.hidden = !me; } };

  // ---- 파일 넣기
  async function add(files) {
    const ok = files.filter((f) => canSound(f.name)); if (ok.length < files.length) ctx.notify('소리나 동영상 파일(MP3·M4A·WAV·MP4 등)만 넣을 수 있습니다.');
    for (const f of ok) clips.push({ id: ++seq, src: { name: f.name, path: f.path, size: f.size, file: f }, from: 0, to: 0, fadeIn: 0, fadeOut: 0, gain: 0, now: null });
    draw(); if (loading) return; loading = true; sum();
    for (let c; !over && (c = clips.find((x) => !x.src.seconds && !x.bad));) {
      try {
        const { file, name } = c.src, bytes = file.bytes || (file.file ? (file.file.size > MOST ? null : new Uint8Array(await file.file.arrayBuffer())) : await readPath(file.path, MOST));
        if (!bytes) throw new Error(`파일이 너무 큽니다. ${sizeText(MOST)}까지 넣을 수 있습니다.`);
        const info = await eng.open(bytes, name, (at) => { c.src.at = at; const s = rowOf(c)?.querySelector('small'); if (s) s.textContent = `읽는 중 ${Math.round(at * 100)}%…`; });
        if (info.seconds > LONGEST) { eng.drop(info.key); throw new Error('세 시간까지 넣을 수 있습니다.'); }
        if (!clips.includes(c)) { eng.drop(info.key); continue; }
        Object.assign(c.src, info, { size: bytes.length, file: null }); c.to = info.seconds; on ||= c;
      } catch (e) { c.bad = /\.wma$/i.test(c.src.name) ? 'WMA 파일은 열 수 없습니다.' : e.message || String(e); }
      if (!over) draw();
    }
    loading = false; if (!over) sum();
  }
  async function choose() {
    if (isApp()) { const r = await tauri.dialog.open({ multiple: true, title: '소리 고르기', filters: [{ name: '소리와 동영상', extensions: SOUND_EXTS }] }); return r ? fromPaths([].concat(r)) : []; }
    return new Promise((ok) => { const i = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: SOUND_EXTS.map((e) => `.${e}`).join(',') }); i.onchange = () => ok(fromFiles(i.files)); i.oncancel = () => ok([]); i.click(); });
  }
  const fromPaths = (paths) => paths.map((p) => ({ name: p.split(/[\\/]/).pop(), path: p })), fromFiles = (l) => [...l].map((f) => ({ name: f.name, size: f.size, file: f }));

  // ---- 듣기
  function stop() { turn++; if (!playing) return; playing.h?.stop(); cancelAnimationFrame(playing.frame); playing = null; mark(); }
  async function play(list, id, start) {
    stop(); const me = ++turn, p = { id }; playing = p; mark();
    const J = job(list, opts({ kbps: 1, start })), lens = list.map((c) => c.to - c.from), g = gap();
    const tick = () => { // 지금 들리는 조각에 빨간 줄을 옮긴다
      if (playing !== p) return; let t = start + (p.h?.at() || 0);
      for (let i = 0; i < list.length; i++) { const own = lens[i] + (i < list.length - 1 ? (g < 0 ? -Math.min(-g, lens[i] / 2, lens[i + 1] / 2) : 0) : 0), c = list[i]; if (t < own || i === list.length - 1) { for (const x of list) if (x !== c && x.now != null) { x.now = null; needle(x); } c.now = Math.min(c.to, c.from + t); needle(c); break; } t -= own + Math.max(0, g); if (t < 0) break; }
      p.frame = requestAnimationFrame(tick);
    };
    try { const h = await eng.play(J, (e) => { if (e) ctx.notify(`소리를 재생하지 못했습니다.\n${e.message}`); if (playing === p) { stop(); for (const c of list) { c.now = id ? c.from : null; needle(c); } } }); if (me !== turn || playing !== p) { h.stop(); return; } p.h = h; tick(); } catch (e) { if (playing === p) stop(); ctx.notify(`소리를 재생하지 못했습니다.\n${e.message || e}`); }
  }
  const needle = (c) => { const n = rowOf(c)?.querySelector('.osn-now'); if (!n) return; n.hidden = c.now == null; if (c.now != null) n.style.left = `${(c.now / c.src.seconds) * 100}%`; };
  const playOne = (c) => { if (playing?.id === c.id) { stop(); return; } const at = c.now != null && c.now > c.from && c.now < c.to - 0.1 ? c.now - c.from : 0; play([c], c.id, at); };

  // ---- 누르고 끌기
  d.box.addEventListener('click', async (e) => {
    const p = e.target.closest('[data-pick]')?.dataset.pick; if (!p || (d.busy && p !== 'clear')) return;
    if (p === 'clear') { d.stop(); stop(); for (const k of new Set(clips.map((c) => c.src.key))) if (k) eng.drop(k); clips = []; on = null; draw(); return; }
    try { const got = await choose(); if (got.length) add(got); } catch (x) { ctx.notify(`파일을 읽지 못했습니다.\n${x?.message || x}`); }
  });
  ul.addEventListener('click', (e) => {
    const li = e.target.closest('li'), act = e.target.closest('[data-do]')?.dataset.do, c = li && byId(li.dataset.id); if (!c || (d.busy && act !== 'del')) return; d.stop(); select(c); if (!act) return;
    const i = clips.indexOf(c);
    if (act === 'play') { playOne(c); return; }
    if (act === 'quiet') { const r = loudPart(c.src.peaks, c.from, c.to); if (!r) ctx.notify('소리가 없는 부분입니다.'); else if (r[1] - r[0] > c.to - c.from - 0.05) ctx.status('앞뒤에 조용한 곳이 없습니다'); else { stop(); [c.from, c.to] = r; c.now = null; place(c); } return; }
    stop();
    if (act === 'cut') { const two = c.now == null ? null : split(c, c.now); if (!two) { ctx.notify('물결에서 나눌 곳을 누르십시오.'); return; } clips.splice(i, 1, ...two.map((x) => ({ ...x, id: ++seq, now: null }))); on = clips[i + 1]; draw(); return; }
    if (act === 'del') { clips.splice(i, 1); if (c.src.key && !clips.some((x) => x.src === c.src)) eng.drop(c.src.key); if (on === c) on = good()[Math.min(i, good().length - 1)] || null; }
    if (act === 'up' || act === 'down') { const j = act === 'up' ? i - 1 : i + 1; [clips[i], clips[j]] = [clips[j], clips[i]]; }
    draw(); if (act !== 'del') rowOf(c)?.querySelector(`[data-do="${act}"]`)?.focus();
  });
  ul.addEventListener('pointerdown', (e) => {
    const w = e.target.closest('.osn-wave'), c = w && byId(w.closest('li').dataset.id); if (!c || d.busy || e.button) return; e.preventDefault(); select(c); stop();
    const side = e.target.closest('[data-end]')?.dataset.end, box = w.getBoundingClientRect(), at = (x) => Math.max(0, Math.min(1, (x - box.left) / box.width)) * c.src.seconds;
    const off = side ? c[side] - at(e.clientX) : 0; w.setPointerCapture(e.pointerId); e.target.closest('[data-end]')?.focus();
    const move = (x) => { if (side) trim(c, side, at(x) + off); else c.now = Math.max(c.from, Math.min(c.to, at(x))); if (side && c.now != null) c.now = Math.max(c.from, Math.min(c.to, c.now)); place(c); };
    if (!side) move(e.clientX);
    const go = (v) => move(v.clientX), end = () => { w.removeEventListener('pointermove', go); w.removeEventListener('pointerup', end); w.removeEventListener('pointercancel', end); };
    w.addEventListener('pointermove', go); w.addEventListener('pointerup', end); w.addEventListener('pointercancel', end);
  });
  ul.addEventListener('keydown', (e) => {
    const side = e.target.dataset?.end, c = byId(e.target.closest('li')?.dataset.id); if (!c) return;
    if (side && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); stop(); trim(c, side, c[side] + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1)); place(c); }
    if (e.target.dataset?.at && e.key === 'Enter') e.target.blur();
  });
  ul.addEventListener('focusin', (e) => { const c = byId(e.target.closest('li')?.dataset.id); if (c) select(c); });
  ul.addEventListener('change', (e) => {
    const c = byId(e.target.closest('li')?.dataset.id); if (!c) return; stop();
    if (e.target.dataset.at) { const t = seconds(e.target.value); if (t == null) ctx.notify('시각이 올바르지 않습니다. (예: 1:23.4)'); else trim(c, e.target.dataset.at, t); e.target.value = clock(c[e.target.dataset.at]); }
    if (e.target.dataset.fade) c[e.target.dataset.fade] = Number(e.target.value);
    c.now = null; place(c);
  });
  for (const s of ['.s-gap', '.s-type', '.s-how', '.s-even']) d.$(s).addEventListener('change', () => { stop(); sum(); });
  d.$('[data-act=all]').onclick = () => { if (playing?.id === 0) stop(); else if (good().length) play(good(), 0, 0); };

  // ---- 저장
  d.$('[data-act=go]').onclick = async () => {
    const list = good(), ext = d.$('.s-type').value, kbps = ext === 'mp3' ? Number(d.$('.s-q').value) : 0; if (!list.length) return; stop();
    const big = ext === 'wav' ? Math.max(...(each0() ? list.map((c) => wavSize([c], 0)) : [wavSize(list, gap())])) : 0;
    if (big > WAV_MOST) { ctx.notify(`WAV 파일이 너무 큽니다(${sizeText(big)}). MP3로 저장하십시오.`); return; }
    const loss = lossOf(clips);
    if (loss.length) {
      const a = await askChoice({ title: '소리 저장', text: `읽지 못한 소리가 있습니다. 저장하시겠습니까?\n\n${loss.slice(0, 8).join('\n')}${loss.length > 8 ? `\n외 ${loss.length - 8}개` : ''}`, buttons: [{ a: 'go', label: '저장' }, { a: 'cancel', label: '취소', primary: true }] });
      if (a !== 'go') return;
    }
    const each = each0(), names = outNames(list, ext);
    await d.work(async (work) => {
      const word = (i) => (at) => work.stopped || work.progress((i + at) / (each ? list.length : 1), `${each ? `${i + 1} / ${list.length} ` : ''}만드는 중 ${Math.round(at * 100)}%`);
      if (each) {
        const out = await outFolder('소리.zip', folderOf(list[0].src)); if (!out) return;
        let size = 0; const bad = []; for (let i = 0; i < list.length; i++) try { word(i)(0); const b = await eng.make(job([list[i]], opts({ kbps, gap: 0 })), word(i), work.signal); work.check(); await out.put(names[i], b); size += b.length; } catch (e) { work.check(); console.error(e); bad.push(`· ${names[i]}: ${e?.message || e}`); }
        work.check(); const n = list.length - bad.length, where = n ? await out.done() : null; work.progress(where ? 1 : 0, where ? `${n}개 저장했습니다 (${sizeText(size)})` : ''); if (where) ctx.status(`소리 ${n}개를 저장했습니다: ${where}`);
        if (bad.length) ctx.notify(`${bad.length}개는 저장하지 못했습니다.\n${bad.slice(0, 5).join('\n')}`); return;
      }
      word(0)(0); const b = await eng.make(job(list, opts({ kbps })), word(0), work.signal), stem = names[0].replace(/( 1)?\.[^.]+$/, '');
      work.progress(1, '저장할 곳 고르는 중'); const name = `${stem} ${list.length > 1 ? '이은 소리' : '자른 소리'}.${ext}`;
      const keep = [...new Set(list.map((c) => c.src.path).filter(Boolean))];
      let done; while (done === undefined) try { done = await saveBytes(b, name, { keep }); } catch (e) { if (!e.isSource) throw e; await askChoice({ title: '소리 저장', text: e.message, buttons: [{ a: 'cancel', label: '확인', primary: true }] }); } // 만든 소리는 그대로 두고 자리만 다시 묻는다
      if (done) { ctx.status(`${name}을 저장했습니다`); work.progress(1, `저장했습니다 (${sizeText(b.length)})`); } else work.progress(0, '');
    }, (e) => { console.error(e); ctx.notify(`소리를 만들지 못했습니다.\n${/memory|allocation/i.test(e?.message) ? '소리가 너무 깁니다.' : e?.message || e}`); });
    if (!over) sum();
  };

  // ---- 끌어다 놓기, 닫기
  d.add = add; d.dropPaths = (paths) => { if (!d.busy) add(fromPaths(paths)); };
  d.back.addEventListener('dragover', (e) => e.preventDefault());
  d.back.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!isApp() && !d.busy) add(fromFiles(e.dataTransfer?.files || [])); });
  const size = new ResizeObserver(() => { for (const c of clips) place(c); }); size.observe(ul);
  d.onclose = () => { over = true; stop(); size.disconnect(); eng.end(); };
  sum(); if (first.length) add(first);
  return d;
}
