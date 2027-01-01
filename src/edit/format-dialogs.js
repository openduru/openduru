// '서식'·찾아가기·통계 창. 값을 묻기만 하고 문서는 고치지 않는다
import { styleLabel } from '../i18n/index.js';
import { group, num, mm, select, check, radio, picks, field, actions, color, fromMm } from './hwp-dialog.js';
import { PARTS } from './html-pick.js';
import { numberBox } from '../ui/number-box.js';
import { BULLETS, NUMBERINGS, NUMBER_GLYPHS, numberingSample } from './format-ops.js';
import { LINE_TYPES, LINE_WIDTHS, lineType, lineWidth } from '../ui/line-pick.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const cards = (name, list, value, cls) => `<div class="hd-cards ${cls}" role="radiogroup" aria-label="${name === 'bullet' ? '글머리표' : '번호 모양'}">${list.map(([v, t, html]) => `<label title="${esc(t)}"><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? 'checked' : ''}/><span>${html}</span></label>`).join('')}</div>`;

/** 번호 모양 직접 만들기. now: { f: 수준마다 서식, n: 수준마다 번호 글자 } → 같은 꼴 | null */
export async function numberShapeDialog(dialog, now) {
  const row = (i) => `<b>${i + 1}수준</b><input type="text" name="f${i}" value="${esc(now.f[i] || '')}" maxlength="40" autocomplete="off" spellcheck="false" aria-label="${i + 1}수준 번호 서식"/><select name="n${i}" aria-label="${i + 1}수준 번호 모양">${(NUMBER_GLYPHS.some(([v]) => v === now.n[i]) ? NUMBER_GLYPHS : [[now.n[i], '지금 모양 그대로'], ...NUMBER_GLYPHS]).map(([v, t]) => `<option value="${v}" ${v === now.n[i] ? 'selected' : ''}>${t}</option>`).join('')}</select><output data-see="${i}"></output>`;
  const read = (get) => ({ f: Array.from({ length: 7 }, (_, i) => String(get(`f${i}`) || '')), n: Array.from({ length: 7 }, (_, i) => Number(get(`n${i}`))) });
  const fd = await dialog('번호 모양 사용자 정의', `
    ${group('수준마다 정하기', `<div class="hd-levels"><span></span><span>번호 서식</span><span>번호 모양</span><span>미리 보기</span>${Array.from({ length: 7 }, (_, i) => row(i)).join('')}</div>`)}
    <p class="hint">예: ^1.^2. → 1.1.</p>
    <p class="hint" data-bad role="alert" hidden></p>`, { width: 560, onOpen: (form) => {
    const show = () => {
      const k = read((n) => form.elements[n].value), s = numberingSample(k, 7);
      form.querySelectorAll('[data-see]').forEach((o, i) => { o.textContent = s[i] || '(번호 없음)'; });
      const bad = k.f.findIndex((f, i) => [...f.matchAll(/\^(\d)/g)].some((m) => !(m[1] >= 1 && m[1] <= i + 1))), note = form.querySelector('[data-bad]');
      note.hidden = bad < 0; note.textContent = bad < 0 ? '' : `${bad + 1}수준에는 ^1부터 ^${bad + 1}까지만 쓸 수 있습니다.`;
      form.querySelector('.hd-ok').disabled = bad >= 0;
    };
    form.addEventListener('input', show); form.addEventListener('change', show); show();
  } });
  return fd && read((n) => fd.get(n));
}

/** now: { type, char, index, kind }. index: NUMBERINGS의 번호나 { f, n } → { type: 'None' | 'Bullet' | 'Number', char, index, mode, start } | null */
export async function headDialog(dialog, now, tab = null, pickPicture = null) {
  let picture = null;
  const at = tab || (now.type === 'Bullet' ? 'bullet' : 'number');
  const chars = now.char && !BULLETS.includes(now.char) ? [now.char, ...BULLETS] : BULLETS;
  const ownNow = now.kind && typeof now.kind === 'object' ? now.kind : null, sample = (k) => numberingSample(k).map((t, n) => `<i style="padding-left:${n * 7}px">${esc(t)}</i>`).join('');
  const fd = await dialog('글머리표 및 문단 번호', [
    { id: 'bullet', label: '글머리표', html: `
      ${group('글머리표 모양', cards('bullet', [['none', '글머리표 없음', '<i>없음</i>'], ...chars.map((c, i) => [i, esc(c), esc(c)])], now.type === 'Bullet' ? chars.indexOf(now.char) : now.type === 'None' ? 0 : -1, 'buls'))}
      ${field('own', '직접 넣기', '', 'maxlength="2" placeholder="한 글자" style="max-width:90px"')}` },
    { id: 'number', label: '문단 번호', html: `
      ${group('시작 번호 방식', `<div class="hd-line">${radio('mode', '0', '앞 번호 목록에 이어', true)}${radio('mode', '1', '이전 번호 목록에 이어', false, now.lists < 2)}</div><div class="hd-line">${radio('mode', '2', '새 번호 목록 시작')}${num('start', '1수준 시작 번호', 1, { min: 1, max: 9999 })}</div>`)}
      ${group('번호 모양', cards('number', [['none', '번호 없음', '<i>없음</i>'], ...(ownNow ? [['own', '지금 모양(직접 만든 것)', sample(ownNow)]] : []), ...NUMBERINGS.map((k, i) => [i, k.name, sample(k)])], now.type === 'Number' ? (ownNow ? 'own' : now.index) : now.type === 'None' ? 0 : -1, 'nums'))}` },
    { id: 'image', label: '그림 글머리표', html: `${group('그림', '<div class="hd-line"><button type="button" data-pic>그림 고르기…</button><output data-picname class="hint">고른 그림 없음</output></div><img class="hd-bulpic" alt="" hidden/>')}` },
  ], { width: 580, tab: at, side: actions([['own', '사용자 정의…']]), onOpen: (form) => {
    for (const el of form.querySelectorAll('.hd-cards span')) el.addEventListener('dblclick', () => form.requestSubmit());
    form.addEventListener('input', (e) => { if (e.target.name === 'start') form.querySelector('[name=mode][value="2"]').checked = true; });
    form.addEventListener('submit', () => { form.elements.tab.value = form.querySelector('[data-tab][aria-selected=true]').dataset.tab; }, true);
    form.insertAdjacentHTML('beforeend', '<input type="hidden" name="tab"/>');
    form.querySelector('[data-pic]').addEventListener('click', async () => {
      const f = await pickPicture?.();
      if (!f) return;
      picture = f; form.querySelector('[data-picname]').textContent = f.name;
      const img = form.querySelector('.hd-bulpic'); URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(new Blob([f.bytes])); img.hidden = false;
    });
  } });
  if (!fd) return null;
  if (fd.get('act') === 'own') {
    const k = fd.get('number'), index = await numberShapeDialog(dialog, k === 'own' ? ownNow : NUMBERINGS[k] || ownNow || NUMBERINGS[0]);
    return index && { type: 'Number', index, mode: Number(fd.get('mode')), start: Math.max(1, parseInt(fd.get('start'), 10) || 1) };
  }
  if (fd.get('tab') === 'image') return picture && { type: 'Bullet', picture };
  if (fd.get('tab') === 'bullet') {
    const own = [...String(fd.get('own') || '').trim()][0], v = fd.get('bullet');
    if (own) return { type: 'Bullet', char: own };
    return v == null ? null : v === 'none' ? { type: 'None' } : { type: 'Bullet', char: chars[v] };
  }
  const v = fd.get('number') ?? (now.type === 'Number' && !ownNow ? now.index : null);
  if (v == null) return null;
  return v === 'none' ? { type: 'None' } : { type: 'Number', index: v === 'own' ? ownNow : Number(v), mode: Number(fd.get('mode')), start: Math.max(1, parseInt(fd.get('start'), 10) || 1) };
}

const PAPER = '<path d="M4 5h16M4 9h16M4 13h16M4 17h11"/>';
const CAPS = [['none', '없음', PAPER], ['2', '2줄', '<path d="M12 5h8M12 9h8M4 13h16M4 17h11"/><path d="M4 9.5 6.5 4 9 9.5" stroke="var(--ic-point,#1f7a5c)" stroke-width="2"/>'], ['3', '3줄', '<path d="M13 5h7M13 9h7M13 13h7M4 17h11"/><path d="M4 13 7.5 4 11 13M5 10h5" stroke="var(--ic-point,#1f7a5c)" stroke-width="2"/>'], ['margin', '여백', '<path d="M12 5h8M12 9h8M12 13h8M12 17h6"/><path d="M2 13 5.5 4 9 13M3 10h5" stroke="var(--ic-point,#1f7a5c)" stroke-width="2"/>']];
/** now: dropCap 결과 | null. → { shape: null | 2 | 3 | 'margin', font, line, fill, gap } | null(취소) */
export async function dropCapDialog(dialog, now, font, fonts) {
  const fd = await dialog('문단 첫 글자 장식', `
    ${group('모양', picks('shape', '모양', CAPS, now ? now.shape : '3', true))}
    ${group('글꼴/테두리', `${field('font', '글꼴', now?.font || font, 'list="hd-cap-fonts"')}<datalist id="hd-cap-fonts">${fonts.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
      <div class="hd-grid">${lineType('line', '선 종류', LINE_TYPES, 0)}${lineWidth('width', '선 굵기', 6)}${color('color', '선 색', '#000000')}
</div>
      <div class="hd-line">${check('paint', '면 색')}${color('fill', '', '#fff2cc')}</div>
      ${mm('gap', '본문과의 간격', 850, { max: 50 })}`)}`, { width: 460 });
  if (!fd) return null;
  const shape = fd.get('shape'), type = Number(fd.get('line'));
  return { shape: shape === 'none' ? null : shape === 'margin' ? shape : Number(shape), font: String(fd.get('font') || '').trim(), gap: fromMm(fd.get('gap')), fill: fd.has('paint') ? fd.get('fill') : '',
    line: type ? { type, width: fromMm(LINE_WIDTHS[Number(fd.get('width'))]), color: fd.get('color') } : null };
}

// ---------------- 스타일 ----------------
const HOW = { justify: '양쪽', left: '왼쪽', center: '가운데', right: '오른쪽', distribute: '배분', split: '나눔' }, pts = (v) => `${Math.round(v || 0) / 100} pt`;
const gap = (p) => (p.lineSpacingType === 'Percent' ? `${Math.round(p.lineSpacing)} %` : pts(p.lineSpacing));
const say = (c, p) => `${c.fontFamily} ${c.fontSize / 100}pt${c.bold ? ' 굵게' : ''}${c.italic ? ' 기울임' : ''} · ${HOW[p.alignment] || ''} 정렬 · 줄 간격 ${gap(p)}`;
/** list: 스타일들, here: 커서 자리 스타일, detail(id). → { act: 'apply' | 'new' | 'edit' | 'delete' | 'para' | 'char', id } | null */
export async function stylesDialog(dialog, list, now, detail, here = now) {
  const info = (rows) => `<dl class="hd-info">${rows.map(([t, v]) => `<dt>${t}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const fd = await dialog('스타일', `<div class="hd-styles"><div class="hd-stack"><b>스타일 목록</b>
      <select name="id" size="14" class="hd-list" aria-label="스타일 목록">${list.map((s, i) => `<option value="${s.id}" ${s.id === now ? 'selected' : ''}>${esc(styleLabel(s.name, s.englishName))}${i < 10 ? `　Ctrl+${(i + 1) % 10}` : ''}</option>`).join('')}</select>
      <div class="hd-line">${actions([['new', '추가하기'], ['edit', '고치기'], ['delete', '지우기']])}</div><div class="hd-line"><button type="button" data-act="up">위로</button><button type="button" data-act="down">아래로</button></div>
      <div class="hd-line"><button type="button" data-act="import">가져오기…</button><button type="button" data-act="export">내보내기…</button><button type="button" data-act="sets">스타일마당…</button></div></div>
    <div class="hd-stack"><div class="hd-psample small" aria-hidden="true"><p>${'이전 문단 '.repeat(9)}</p><p class="me">${'가나다라AaBbCc12345 '.repeat(5)}</p><p>${'이후 문단 '.repeat(9)}</p></div>
      ${group('문단 모양 정보', '<div data-para></div><button type="button" data-act="para">설정…</button>', 'hd-withbtn')}${group('글자 모양 정보', '<div data-char></div><button type="button" data-act="char">설정…</button>', 'hd-withbtn')}${group('글머리표/문단 번호 정보', '<div data-head></div>')}${group('현재 커서 위치 스타일', info([['스타일', list.find((s) => s.id === here)?.name || '']]))}</div></div>`, { width: 680, onOpen: (form) => {
    const sel = form.elements.id, $ = (q) => form.querySelector(q);
    const show = () => {
      const d = detail(Number(sel.value)), s = list.find((x) => x.id === Number(sel.value));
      $('[data-act=delete]').disabled = Number(sel.value) === 0;
      $('[data-act=up]').disabled = sel.selectedIndex < 2; $('[data-act=down]').disabled = sel.selectedIndex < 1 || sel.selectedIndex > sel.length - 2; // 바탕글은 늘 맨 앞
      if (!d) return;
      const c = d.charProps, p = d.paraProps, first = p.indent > 0 ? `들여쓰기 ${pts(p.indent)}` : p.indent < 0 ? `내어쓰기 ${pts(-p.indent)}` : '보통';
      $('[data-para]').innerHTML = info([['왼쪽 여백', pts(p.marginLeft)], ['첫 줄', first], ['오른쪽 여백', pts(p.marginRight)], ['정렬', HOW[p.alignment] || ''], ['줄 간격', gap(p)], ['다음 스타일', list.find((x) => x.id === s?.nextStyleId)?.name || s?.name || '']]);
      $('[data-char]').innerHTML = info([['글꼴', c.fontFamily], ['장평', `${c.ratios?.[0] ?? 100} %`], ['크기', pts(c.fontSize)], ['자간', `${c.spacings?.[0] ?? 0} %`]]);
      $('[data-head]').innerHTML = info([['종류', { Outline: '개요', Number: '문단 번호', Bullet: '글머리표' }[p.headType] || '없음']]);
      $('.me').style.cssText = `text-align:${{ distribute: 'justify', split: 'justify' }[p.alignment] || p.alignment};text-indent:${(p.indent || 0) / 150}px;padding-left:${Math.max(0, (p.marginLeft || 0) + Math.max(0, -(p.indent || 0))) / 150}px;font-weight:${c.bold ? 700 : 400};color:${c.textColor || '#000'};font-family:"${String(c.fontFamily).replace(/["\\]/g, '')}",serif`;
    };
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
    sel.addEventListener('change', show); sel.addEventListener('dblclick', () => form.requestSubmit()); show(); sel.focus();
  } });
  return fd && { act: fd.get('act') || 'apply', id: Number(fd.get('id')) };
}
/** 가져올 스타일 고르기. items: takeStyles 꼴, had: 이미 있는 이름들 → { items, same } | null */
export async function importStylesDialog(dialog, items, had) {
  const fd = await dialog('스타일 가져오기', `<div class="hd-line"><button type="button" data-all>모두 고르기</button></div>
    <div class="hd-checks" role="group" aria-label="가져올 스타일">${items.map((s, i) => check(`s${i}`, `${esc(s.name)}${had.includes(s.name) ? ' <small>(같은 이름 있음)</small>' : ''}`, !had.includes(s.name))).join('')}</div>
    ${group('같은 이름이 있으면', `<div class="hd-line">${radio('same', 'change', '가져온 모양으로 바꾸기', true)}${radio('same', 'keep', '그대로 두기')}</div>`)}
    <p class="hint">글머리표와 문단 번호는 가져오지 않습니다.</p>`, { okLabel: '가져오기', width: 440, onOpen: (form) => {
    const all = [...form.querySelectorAll('.hd-checks input')], say = () => { form.querySelector('.hd-ok').disabled = !all.some((b) => b.checked); };
    form.querySelector('[data-all]').addEventListener('click', () => { const on = !all.every((b) => b.checked); for (const b of all) b.checked = on; say(); }); form.addEventListener('change', say); say();
  } });
  return fd && { items: items.filter((_, i) => fd.has(`s${i}`)), same: fd.get('same') };
}
/** 문단 띠 → { i, part } | null */
export async function bandDialog(dialog, bands) {
  const art = ([, type, w, color, end]) => `<svg viewBox="0 0 150 22" aria-hidden="true"><g stroke="${color}" fill="${color}">${type === 8 ? '<path d="M8 9.500h134M8 12.500h134" stroke-width="1"/>' : `<path d="M8 11h134" stroke-width="${Math.max(1, w / 75)}" ${{ 2: 'stroke-dasharray="8 4"', 3: 'stroke-dasharray="1.500 2.500"', 4: 'stroke-dasharray="8 3 1.500 3"' }[type] || ''}/>`}${end ? [8, 142].map((x) => ({ 4: `<path d="M${x} 7l4 4-4 4-4-4z"/>`, 5: `<circle cx="${x}" cy="11" r="3.500"/>`, 6: `<path d="M${x - 3.5} 7.500h7v7h-7z"/>` })[end]).join('') : ''}</g></svg>`;
  const fd = await dialog('문단 띠', `<div class="hd-sets two" role="radiogroup" aria-label="띠 모양">${bands.map((b, i) => `<label><input type="radio" name="i" value="${i}" ${i ? '' : 'checked'}/><span class="paper band">${art(b)}</span><b>${b[0]}</b></label>`).join('')}</div>
    ${num('part', '너비', 100, { min: 10, max: 100, unit: '%', by: 10 })}`, { okLabel: '넣기', width: 460 });
  return fd && { i: Number(fd.get('i')), part: Math.max(10, Math.min(100, Math.round(Number(fd.get('part'))) || 100)) };
}
/** 스타일마당. sets: SETS → 고른 id | null */
export async function styleSetsDialog(dialog, sets) {
  const look = (s) => ['개요 1', '개요 2', '본문'].map((n) => { const [c, p] = s.of[n]; return `<p style="margin:${Math.min(8, p.spacingBefore / 200)}px 0 ${Math.min(6, p.spacingAfter / 200)}px ${p.marginLeft / 250}px;text-align:${p.alignment === 'center' ? 'center' : 'left'};text-indent:${p.indent / 150}px;font-size:${c.fontSize / 105}px;font-weight:${c.bold ? 700 : 400};color:${c.textColor};line-height:${p.lineSpacing / 125}">${n === '본문' ? '가나다라 마바사 아자차카 타파하 가나다라 마바사' : n === '개요 1' ? '1. 큰 제목' : '가. 작은 제목'}</p>`; }).join('');
  const fd = await dialog('스타일마당', `<div class="hd-sets" role="radiogroup" aria-label="스타일 묶음">${sets.map((s, i) => `<label><input type="radio" name="set" value="${s.id}" ${i === 1 ? 'checked' : ''}/><span class="paper" aria-hidden="true">${look(s)}</span><b>${s.name}</b></label>`).join('')}</div>`, { okLabel: '입히기', width: 640 });
  return fd && fd.get('set');
}
/** s: { name, englishName, next }. → { act: '' | 'char' | 'para', name, englishName, next } | null */
export async function styleDialog(dialog, title, s, list, now, isNew) {
  const fd = await dialog(title, `
    ${group('이름', `${field('name', '스타일 이름', s.name)}${field('english', '영문 이름', s.englishName || '')}`)}
    ${select('next', '다음 문단에 쓸 스타일', [['', '이 스타일 그대로'], ...list.map((x) => [x.id, esc(styleLabel(x.name, x.englishName))])], s.next ?? '')}
    ${group('지금 모양', `<p class="hint hd-say">${esc(say(now.charProps, now.paraProps))}</p>`)}`, { okLabel: isNew ? '추가' : '설정', width: 440, side: actions([['para', '문단 모양…'], ['char', '글자 모양…']]), onOpen: (form) => {
    const ok = form.querySelector('.hd-ok'), check1 = () => { const n = form.elements.name.value.trim(); ok.disabled = !n || list.some((x) => x.name === n && x.id !== s.id); };
    form.elements.name.addEventListener('input', check1); check1(); form.elements.name.focus(); form.elements.name.select();
  } });
  return fd && { act: fd.get('act') || '', name: String(fd.get('name')).trim(), englishName: String(fd.get('english') || '').trim(), next: fd.get('next') === '' ? null : Number(fd.get('next')) };
}

// ---------------- 문자열 ↔ 표 ----------------
export async function toTableDialog(dialog, guess) {
  const fd = await dialog('문자열을 표로', `
    ${group('나누는 방법', `<div class="hd-stack">${radio('by', 'auto', '자동으로 넣기 (탭이나 빈칸 세 칸 이상)', guess !== 'comma')}${radio('by', 'tab', '탭')}${radio('by', 'comma', '쉼표', guess === 'comma')}${radio('by', 'space', '빈칸 세 칸 이상')}
      <div class="hd-line">${radio('by', 'text', '다른 글자')}${field('with', '', '', 'maxlength="20" aria-label="나눌 글자" style="max-width:110px"')}</div></div>`)}
    ${check('keep', '나누는 글자를 남겨 두기')}`, { width: 420, onOpen: (form) => form.elements.with.addEventListener('input', () => { form.querySelector('[value=text]').checked = true; }) });
  return fd && { by: fd.get('by'), with: String(fd.get('with') || ''), keep: fd.has('keep') };
}
export async function toTextDialog(dialog) {
  const fd = await dialog('표를 문자열로', group('칸 사이에 넣을 글자', `<div class="hd-stack">${radio('by', '\t', '탭', true)}${radio('by', ',', '쉼표')}${radio('by', ' ', '빈칸')}
    <div class="hd-line">${radio('by', 'text', '다른 글자')}${field('with', '', '', 'maxlength="20" aria-label="넣을 글자" style="max-width:110px"')}</div></div>`), { width: 380, onOpen: (form) => form.elements.with.addEventListener('input', () => { form.querySelector('[value=text]').checked = true; }) });
  return fd && (fd.get('by') === 'text' ? String(fd.get('with') || '') : fd.get('by'));
}

// ---------------- 찾아가기 ----------------
/** S: { pages, page, sections, sec, lines, line, marks, styles, controls }. → { to: 'page' | …, value } | null */
export async function gotoDialog(dialog, S) {
  const upTo = (n) => Array.from({ length: Math.min(n, 3000) }, (_, i) => [i + 1, String(i + 1)]);
  const kinds = [['page', '쪽', S.page, S.pages, upTo], ['section', '구역', S.sec, S.sections, upTo], ['line', '줄', S.line, S.lines, () => []], ['style', '스타일', 0, 0, () => S.styles.map((s) => [s.id, s.name])], ['control', '조판 부호', 0, 0, () => S.controls.map((c) => [c.id, `${c.name} (${c.count})`])], ['bookmark', '책갈피', 0, 0, () => S.marks.map((b, i) => [i, b.name])]];
  const fd = await dialog('찾아가기', `<div class="hd-goto"><div class="hd-col">${kinds.map(([v, t], i) => radio('to', v, t, !i, (v === 'bookmark' && !S.marks.length) || (v === 'control' && !S.controls.length))).join('')}</div>
    <div class="hd-stack"><div class="hd-line">${numberBox({ name: 'n', min: 1, 'aria-label': '번호' })}<span class="hd-of"></span></div><select name="pick" size="11" class="hd-list" aria-label="목록"></select></div></div>`, { okLabel: '가기', width: 440, onOpen: (form) => {
    const f = form.elements;
    const show = () => {
      const [, , now, max, list] = kinds.find(([v]) => v === f.to.value), rows = list(max);
      f.n.parentElement.hidden = !max; f.n.disabled = !max; f.n.max = max; f.n.value = max ? now : ''; form.querySelector('.hd-of').textContent = `/ ${max.toLocaleString()}`;
      f.pick.innerHTML = rows.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join(''); f.pick.disabled = !rows.length;
      f.pick.value = max ? String(now) : String(rows[0]?.[0] ?? '');
      if (max) { f.n.focus(); f.n.select(); }
    };
    for (const r of f.to) r.addEventListener('change', show);
    f.pick.addEventListener('change', () => { if (!f.n.disabled) f.n.value = f.pick.value; });
    f.n.addEventListener('input', () => { f.pick.value = f.n.value; });
    f.pick.addEventListener('dblclick', () => form.requestSubmit());
    show();
  } });
  if (!fd) return null;
  const to = fd.get('to');
  return { to, value: to === 'control' ? fd.get('pick') : Number(fd.has('n') ? fd.get('n') : fd.get('pick')) };
}

// ---------------- 골라 붙이기 ----------------
/** list: [[값, 이름, 설명]] */
let pasted = null; // 지난번에 고른 서식. 앱을 끌 때까지
/** list: [[값, 이름, 설명]] → { kind, look, want }, 취소면 null. look: 셀 모양을 함께 물을까 */
export async function pasteDialog(dialog, list, { look = false } = {}) {
  const has = list.some(([v]) => v === 'html');
  const fd = await dialog('골라 붙이기', group('데이터 형식', `<div class="hd-stack">${list.map(([v, t, d], i) => `${radio('kind', v, t, !i)}`).join('')}</div>`)
    + (look ? group('셀', check('look', '셀 모양도 함께 (테두리·배경·글자·문단 모양)', true)) : '') + (has ? group('HTML에서 가져올 서식', `<div class="hd-line hd-wrap">${PARTS.map(([k, t]) => check(`h-${k}`, t, !pasted || pasted[k])).join('')}</div>`) : ''), { onOpen: (f) => {
    const show = () => { const v = f.elements.kind.value ?? ''; for (const i of f.querySelectorAll('[name^="h-"]')) i.disabled = v !== 'html'; if (f.elements.look) f.elements.look.disabled = !v.startsWith('cells-'); };
    f.addEventListener('change', show); show();
  }, okLabel: '붙이기', width: 480 });
  if (!fd) return null;
  const kind = fd.get('kind'); let want = null;
  if (kind === 'html') { want = Object.fromEntries(PARTS.map(([k]) => [k, fd.has(`h-${k}`)])); pasted = want; }
  return { kind, look: fd.has('look'), want };
}
