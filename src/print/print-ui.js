// 인쇄 창: 왼쪽에서 배치를 고르고 오른쪽에서 찍힐 종이를 그대로 본다. [인쇄]를 누르면 같은 그림을 운영체제의 인쇄 창으로 보낸다.
import './print.css';
import { printWithDialog, PX_TO_MM } from '../convert/print-layout.js';
import { PAPERS, NUPS, DEFAULTS, HOLES, pagesOf, makeSheets, fillCodes, tiles, holesOf } from './sheets.js';
import { numberBox } from '../ui/number-box.js';
import { icon } from '../ui/icons.js';

const KEY = 'openduru.print', esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const load = () => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}'), range: 'all', pages: '', reverse: false, side: 'all', mark: 'none' }; } catch { return { ...DEFAULTS }; } };
const HEADS = ['', '^f', '^d', '^t', '^p', '^P쪽 중 ^p쪽'], HEAD_NAMES = { '': '(내용 없음)', '^f': '파일 이름', '^d': '경로까지 쓴 파일 이름', '^t': '날짜', '^p': '쪽 번호', '^P쪽 중 ^p쪽': '모두 몇 쪽 중 몇 쪽' };

/** 종이 한 장을 el(크기가 정해진 상자)에 그린다. 길이는 mm로 적어 화면과 인쇄가 같다 */
async function drawSheet(src, sheet, o, el, info) {
  for (const c of sheet.cells) {
    const box = document.createElement('div'); box.className = 'pr-cell';
    box.style.cssText = `left:${c.x}mm;top:${c.y}mm;width:${c.w}mm;height:${c.h}mm;`;
    if (o.frame && sheet.cells.length > 1) box.classList.add('framed');
    el.appendChild(box);
    await src.renderPage(c.page, box);
    if (o.noPicture && src.drops) src.drops(box);
    if (o.gray) box.classList.add('gray');
    if (o.mark !== 'none') box.insertAdjacentHTML('beforeend', watermark(o, c));
  }
  const holes = holesOf(sheet, o.holes);
  if (holes.length) el.insertAdjacentHTML('beforeend', `<svg class="pr-holes" viewBox="0 0 ${sheet.w} ${sheet.h}" xmlns="http://www.w3.org/2000/svg" style="position:absolute;left:0;top:0;width:${sheet.w}mm;height:${sheet.h}mm" fill="none" stroke="#8a8a8a" stroke-width=".2">${holes.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="3"/><path d="M${p.x - 1} ${p.y}h2M${p.x} ${p.y - 1}v2"/>`).join('')}</svg>`);
  const pages = sheet.cells.map((c) => c.page);
  for (const [k, texts] of [['head', o.head], ['foot', o.foot]]) {
    if (!texts.some(Boolean)) continue;
    const row = document.createElement('div'); row.className = `pr-line ${k}`;
    for (const t of texts) { const s = document.createElement('span'); s.textContent = fillCodes(t, { ...info, pages }); row.appendChild(s); }
    el.appendChild(row);
  }
}
function watermark(o, c) {
  const cx = c.w / 2, cy = c.h / 2, k = Math.min(1, c.w / 210), open = `<svg class="pr-mark" viewBox="0 0 ${c.w} ${c.h}" xmlns="http://www.w3.org/2000/svg" opacity="${(100 - o.markClear) / 100}">`;
  const all = (w, h, one) => `${open}<g transform="rotate(${-o.markTurn} ${cx} ${cy})">${(o.markTile ? tiles(c, w * 1.4, h * 1.8) : [[cx, cy]]).map(([x, y]) => one(x, y)).join('')}</g></svg>`;
  if (o.mark === 'image') { if (!o.image) return ''; const w = (c.w * o.markWide) / 100, h = w * o.image.ratio; return all(w, h, (x, y) => `<image href="${o.image.url}" x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}"/>`); }
  const size = (o.markSize * k * 25.4) / 72, wide = [...o.markText].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e80 ? 1 : 0.6), 0) * size;
  return all(wide, size * 1.6, (x, y) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="700" fill="${o.markColor}" text-anchor="middle" dominant-baseline="central" font-family="'Malgun Gothic','Noto Sans KR',sans-serif">${esc(o.markText)}</text>`);
}

/**
 * source: { pageCount(), pageSize(i) px, renderPage(i, el), dispose?() }
 * at: { page, section, picked }, info: { name, path }, busy(켬, 글)
 */
export function openPrint(source, { at = {}, info = {}, busy, notify, note = null }) {
  return new Promise((resolve) => {
    const count = source.pageCount(), sizes = Array.from({ length: count }, (_, i) => { const s = source.pageSize(i); return { w: s.width * PX_TO_MM, h: s.height * PX_TO_MM }; });
    const o = load(); o.image = null; if (at.picked) o.range = 'picked'; else if (at.sectionName) o.range = 'section';
    const back = document.createElement('div'), before = document.activeElement;
    back.className = 'pr'; back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', '인쇄');
    const opt = (list, v) => list.map(([a, b]) => `<option value="${a}" ${String(a) === String(v) ? 'selected' : ''}>${b}</option>`).join('');
    const line = (k, title) => `<div class="pr-three" role="group" aria-label="${title}"><b>${title}</b>${['왼쪽', '가운데', '오른쪽'].map((t, i) => `<label>${t}<input type="text" name="${k}${i}" list="pr-codes" value="${esc(o[k][i])}" autocomplete="off" spellcheck="false"/></label>`).join('')}</div>`;
    back.innerHTML = `<form class="pr-side" novalidate>
      <header><h2>인쇄</h2><button type="button" class="odc-x" data-a="close" aria-label="닫기">✕</button></header>
      <div class="pr-opts">
        <fieldset><legend>인쇄 범위</legend>
          <label class="pr-f"><span>범위</span><select name="range">${opt([['all', '모두'], ['now', `현재 쪽 (${(at.page ?? 0) + 1}쪽)`], ['upto', '현재까지'], ['from', '현재부터'], ...(at.section ? [['section', at.sectionName || '현재 구역']] : []), ...(at.picked ? [['picked', '선택한 쪽만']] : []), ['some', '일부분']], o.range)}</select></label>
          <label class="pr-f" data-when="some"><span>쪽</span><input type="text" name="pages" placeholder="1,3,5-7" autocomplete="off"/></label>
          <label class="pr-f"><span>홀짝</span><select name="side">${opt([['all', '모든 쪽'], ['odd', '홀수 쪽'], ['even', '짝수 쪽']], o.side)}</select></label>
          <label class="pr-c"><input type="checkbox" name="reverse"/>끝 쪽부터 (역순)</label></fieldset>
        <fieldset><legend>인쇄 방식</legend>
          <label class="pr-f"><span>방식</span><select name="method">${opt([['normal', '그대로'], ['fit', '공급 용지에 맞추어'], ...NUPS.map((n) => [`n${n}`, `${n}쪽씩 모아 찍기`]), ['booklet', '소책자 모양으로 찍기'], ['split', '나눠 찍기']], o.method)}</select></label>
          <label class="pr-f" data-when="paper"><span>공급 용지</span><select name="paper">${opt(PAPERS, o.paper)}</select></label>
          <div class="pr-f" data-when="scale"><span>확대·축소</span>${numberBox({ name: 'scale', value: o.scale, min: 10, max: 500, 'aria-label': '확대·축소' }, { unit: '%', by: 5 })}</div>
          <div class="pr-f" data-when="split"><span>겹침</span>${numberBox({ name: 'overlap', value: o.overlap, min: 0, max: 50, 'aria-label': '겹침' }, { unit: 'mm' })}</div>
          <label class="pr-c" data-when="nup"><input type="checkbox" name="frame" ${o.frame ? 'checked' : ''}/>쪽마다 테두리 그리기</label>
          <label class="pr-f"><span>바인더 구멍</span><select name="holes">${opt(HOLES, o.holes)}</select></label>
          <p class="hint" data-when="booklet">인쇄 창에서 양면 인쇄와 '짧은 쪽으로 넘기기'를 고르십시오.</p></fieldset>
        <fieldset><legend>내용</legend>
          ${source.drops ? `<label class="pr-c"><input type="checkbox" name="noPicture" ${o.noPicture ? 'checked' : ''}/>그림은 빼고 찍기</label>` : ''}
          <label class="pr-c"><input type="checkbox" name="gray" ${o.gray ? 'checked' : ''}/>색 없이 흑백으로 찍기</label></fieldset>
        <fieldset><legend>인쇄용 머리말·꼬리말</legend>${line('head', '머리말')}${line('foot', '꼬리말')}<datalist id="pr-codes">${HEADS.filter(Boolean).map((c) => `<option value="${c}">${HEAD_NAMES[c]}</option>`).join('')}</datalist></fieldset>
        <fieldset><legend>워터마크</legend>
          <label class="pr-f"><span>종류</span><select name="mark">${opt([['none', '없음'], ['text', '글자'], ['image', '그림']], o.mark)}</select></label>
          <label class="pr-f" data-when="mtext"><span>글</span><input type="text" name="markText" value="${esc(o.markText)}" autocomplete="off"/></label>
          <div class="pr-f" data-when="mtext"><span>크기</span>${numberBox({ name: 'markSize', value: o.markSize, min: 8, max: 300, 'aria-label': '글자 크기' }, { unit: 'pt', by: 4 })}</div>
          <label class="pr-f" data-when="mtext"><span>색</span><input type="color" name="markColor" value="${o.markColor}"/></label>
          <div class="pr-f" data-when="mimage"><span>그림</span><button type="button" data-a="image">파일 고르기…</button></div>
          <div class="pr-f" data-when="mimage"><span>너비</span>${numberBox({ name: 'markWide', value: o.markWide, min: 5, max: 100, 'aria-label': '그림 너비' }, { unit: '%', by: 5 })}</div>
          <div class="pr-f" data-when="many"><span>기울기</span>${numberBox({ name: 'markTurn', value: o.markTurn, min: -90, max: 90, 'aria-label': '기울기' }, { unit: '도', by: 5 })}</div>
          <label class="pr-c" data-when="many"><input type="checkbox" name="markTile" ${o.markTile ? 'checked' : ''}/>바둑판 배열</label>
          <div class="pr-f" data-when="many"><span>투명도</span>${numberBox({ name: 'markClear', value: o.markClear, min: 0, max: 95, 'aria-label': '투명도' }, { unit: '%', by: 5 })}</div></fieldset>
      </div>
      <footer><button type="submit" class="pr-go">인쇄…</button><button type="button" data-a="close">닫기</button></footer></form>
      <section class="pr-view" aria-label="미리 보기"><div class="pr-bar"><button type="button" data-a="prev" title="앞 장 (PageUp)" aria-label="앞 장">${icon('prev')}</button><output aria-live="polite"></output><button type="button" data-a="next" title="다음 장 (PageDown)" aria-label="다음 장">${icon('next')}</button>
        <select name="zoom" aria-label="미리 보기 크기"><option value="page">쪽 맞춤</option><option value="width">폭 맞춤</option><option value="1">100%</option><option value="1.5">150%</option></select></div>
        <div class="pr-paper" tabindex="0"><div class="pr-hold"><div class="pr-sheet"></div></div><p class="hint" hidden></p></div></section>`;
    if (note) back.querySelector('.pr-side header').after(note);
    const form = back.querySelector('form'), f = form.elements, stage = back.querySelector('.pr-paper'), hold = back.querySelector('.pr-hold'), paper = back.querySelector('.pr-sheet'), out = back.querySelector('output'), zoom = back.querySelector('[name=zoom]'), none = stage.querySelector('.hint');
    let sheets = [], now = 0, turn = 0;
    const read = () => {
      const num = (k) => { const v = Number(f[k].value), { min, max } = f[k]; return Number.isFinite(v) && f[k].value !== '' ? Math.min(+max, Math.max(+min, v)) : o[k]; };
      for (const k of ['range', 'pages', 'side', 'method', 'paper', 'mark', 'markText', 'markColor', 'holes']) o[k] = f[k].value;
      for (const k of ['scale', 'overlap', 'markSize', 'markWide', 'markTurn', 'markClear']) o[k] = num(k);
      o.reverse = f.reverse.checked; o.frame = f.frame.checked; o.noPicture = !!f.noPicture?.checked; o.gray = f.gray.checked; o.markTile = f.markTile.checked; o.head = [0, 1, 2].map((i) => f[`head${i}`].value); o.foot = [0, 1, 2].map((i) => f[`foot${i}`].value);
      const nup = /^n\d/.test(o.method), on = { some: o.range === 'some', paper: o.method !== 'normal', scale: o.method === 'normal' || o.method === 'split', split: o.method === 'split', nup, booklet: o.method === 'booklet', mtext: o.mark === 'text', mimage: o.mark === 'image', many: o.mark !== 'none' };
      for (const el of form.querySelectorAll('[data-when]')) el.hidden = !on[el.dataset.when];
      f.reverse.disabled = o.method === 'booklet';
    };
    const place = () => {
      const s = sheets[now]; if (!s) return;
      const W = s.w / PX_TO_MM, H = s.h / PX_TO_MM, pad = 48, z = zoom.value === 'page' ? Math.min((stage.clientWidth - pad) / W, (stage.clientHeight - pad) / H) : zoom.value === 'width' ? (stage.clientWidth - pad) / W : Number(zoom.value), k = Math.max(0.05, z);
      hold.style.width = `${W * k}px`; hold.style.height = `${H * k}px`; paper.style.cssText = `width:${s.w}mm;height:${s.h}mm;transform:scale(${k})`;
    };
    const show = async () => {
      const mine = ++turn; now = Math.max(0, Math.min(now, sheets.length - 1));
      out.textContent = sheets.length ? `${now + 1} / ${sheets.length}장` : '0장';
      none.hidden = !!sheets.length; none.textContent = '인쇄할 쪽이 없습니다.'; hold.hidden = !sheets.length;
      back.querySelector('[data-a=prev]').disabled = now <= 0; back.querySelector('[data-a=next]').disabled = now >= sheets.length - 1; back.querySelector('.pr-go').disabled = !sheets.length;
      if (!sheets.length) return;
      place();
      const el = document.createElement('div'); el.className = 'pr-in';
      try { await drawSheet(source, sheets[now], o, el, { ...info, count }); } catch (e) { console.error(e); }
      if (mine === turn) paper.replaceChildren(el);
    };
    const redo = () => { read(); sheets = makeSheets(pagesOf(o, count, at), sizes, o); show(); };
    let wait = 0; const soon = () => { clearTimeout(wait); wait = setTimeout(redo, 120); };
    const go = (d) => { const n = now + d; if (n < 0 || n >= sheets.length) return; now = n; stage.scrollTop = 0; show(); };
    const size = new ResizeObserver(place); size.observe(stage);
    const keep = () => { try { const { image, range, pages, ...rest } = o; localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* 저장 못 해도 된다 */ } };
    const close = () => { clearTimeout(wait); turn++; keep(); size.disconnect(); document.removeEventListener('keydown', onKey, true); back.remove(); source.dispose?.(); before?.focus?.({ preventScroll: true }); resolve(); };
    const print = async () => {
      clearTimeout(wait); redo(); if (!sheets.length) return;
      busy(true, '인쇄 준비 중');
      try {
        if (window.duruPrint) { // 안드로이드: 놓은 그대로 PDF로 만들어 기기의 인쇄 창에 건넨다
          const { sheetsPdf } = await import('./sheets-pdf.js'), title = (info.name || '문서').replace(/\.[^.]+$/, '');
          const bytes = await sheetsPdf(sheets, (i, el) => drawSheet(source, sheets[i], o, el, { ...info, count }), { title, svg: source.printed && ((i) => source.printed(i, o.noPicture)), onPage: (i, n) => busy(true, `인쇄 준비 중 ${i} / ${n}장`) });
          await window.duruPrint(bytes, title, sheets[0].w, sheets[0].h); return;
        }
        await printWithDialog({ pageCount: () => sheets.length, pageSize: (i) => ({ width: sheets[i].w / PX_TO_MM, height: sheets[i].h / PX_TO_MM }), renderPage: (i, el) => { if (sheets.length > 10) busy(true, `인쇄 준비 중 ${i + 1} / ${sheets.length}장`); return drawSheet(source, sheets[i], o, el, { ...info, count }); } });
      } catch (e) { console.error(e); notify(`인쇄하지 못했습니다.\n${String(e?.message || e).slice(0, 200)}`); } finally { busy(false); }
    };
    const image = () => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.png,.jpg,.jpeg,.gif,.bmp,.webp';
      inp.onchange = async () => {
        const file = inp.files?.[0]; if (!file) return;
        const url = await new Promise((r) => { const x = new FileReader(); x.onload = () => r(x.result); x.readAsDataURL(file); }), img = new Image(); img.src = url;
        try { await img.decode(); o.image = { url, ratio: img.naturalHeight / img.naturalWidth }; back.querySelector('[data-a=image]').textContent = file.name; redo(); } catch { notify('그림 파일을 읽지 못했습니다.'); }
      };
      inp.click();
    };
    const onKey = (e) => {
      if (document.querySelector('.odc-backdrop')) return; // 위에 뜬 알림
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); e.stopPropagation(); go(e.key === 'PageDown' ? 1 : -1); }
      else if (e.key === 'Tab') { const all = [...back.querySelectorAll('button, input, select, [tabindex="0"]')].filter((x) => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length), i = all.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0]?.focus(); } e.stopPropagation(); }
      else if (!back.contains(document.activeElement)) stage.focus();
      if (!e.ctrlKey && !e.altKey) return;
      if (/^[pP]$/.test(e.key)) { e.preventDefault(); print(); } e.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    back.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a === 'close') close(); else if (a === 'prev') go(-1); else if (a === 'next') go(1); else if (a === 'image') image(); });
    form.addEventListener('submit', (e) => { e.preventDefault(); print(); });
    form.addEventListener('input', soon); form.addEventListener('change', soon);
    zoom.addEventListener('change', place);
    document.body.appendChild(back); redo(); back.querySelector('.pr-go').focus();
  });
}
