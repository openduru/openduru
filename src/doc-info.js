// 문서 정보 창. 탭은 한글과 같은 차례(일반 / 문서 요약 / 문서 통계 / 글꼴 정보 / 그림 정보 / 저작권 / 사용자 지정)다.
// 한글 문서가 아니면(PDF·워드) '일반'만 보인다. 문서 요약은 여기서 고칠 수 있다.
import { LANG, either } from './i18n/index.js';
import { openDialog, group, field, select, check } from './edit/hwp-dialog.js';
import { licenseOf, setLicense, docMeta, setDocMeta, tagList, propValue, FORMATS } from './edit/license-ops.js';
import { stats } from './edit/find-ops.js';
import { allLinks } from './edit/insert-ops.js';
import { fontUse, replaceFont } from './edit/font-ops.js';
import { DocOps } from './edit/doc-ops.js';
import { LANGS } from './edit/char-dialog.js';
import { hwpFlags } from './convert/hwp-flags.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const parse = (s) => (typeof s === 'string' ? JSON.parse(s) : s);
/** 파일에는 한국어 그대로 적히는 값의 화면 글 */
const EN = ['텍스트+숫자', 'Text', '날짜', 'Date', '숫자', 'Number', '예 또는 아니오', 'Yes or no', '예', 'Yes', '아니오', 'No'];
const formatName = (v) => { const i = LANG === 'en' ? EN.indexOf(v) : -1; return i < 0 ? v : EN[i + 1]; };
const DAY = { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', hour: 'numeric', minute: '2-digit', second: '2-digit' };
/** 한글이 문서 요약에 적는 꼴: 2026년 1월 2일 금요일 오후 3:04:05 */
export const dateText = (v) => { const d = new Date(v); return v && !Number.isNaN(d.getTime()) ? d.toLocaleString(LANG === 'en' ? 'en-US' : 'ko-KR', DAY) : ''; };
const sizeText = (n) => `${n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`} (${n.toLocaleString()}바이트)`;
const dl = (rows) => `<dl class="hd-dl">${rows.filter(([, v]) => v).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v.html ?? esc(v)}</dd>`).join('')}</dl>`;
const KEYS = ['title', 'subject', 'author', 'date', 'keywords', 'comments'];

function statsTable(all, sel) {
  const v = (s, k) => (s?.[k] == null ? '' : s[k].toLocaleString()), rows = [['글자(공백 포함)', 'chars'], ['글자(공백 제외)', 'letters'], ['글자에 포함된 한자 수', 'hanja'], ['낱말', 'words'], ['줄', 'lines'], ['문단', 'paras'], ['쪽', 'pages'], ['원고지(200자 기준)', 'manuscript']];
  const none = sel ? '' : '<td></td>', cell = (k) => (sel ? `<td>${['lines', 'pages', 'manuscript'].includes(k) ? '' : v(sel, k)}</td>` : none);
  return `<table class="hd-stats"><thead><tr><th>통계 이름</th><th>문서 전체</th><th>현재 선택 영역</th></tr></thead><tbody>${rows.map(([t, k]) => `<tr><th>${t}</th><td>${v(all, k)}</td>${cell(k)}</tr>`).join('')}
    <tr><th>표, 그림, 글상자</th><td>${['tables', 'pictures', 'boxes'].map((k) => v(all, k)).join(', ')}</td><td></td></tr></tbody></table>`;
}

/**
 * doc: { adapter, name, path, bytes, kind }, editor: 편집기, tab: 처음 보일 탭
 * fonts: { label(이름), names(), prepare(이름) }
 */
export async function showDocInfo({ doc, editor, tab = 'general', fonts, notify }) {
  const a = doc.adapter, hwp = doc.kind === 'hwp', size = (doc.kind !== 'pdf' ? doc.bytes?.length : a.sources.reduce((n, s) => n + s.bytes.length, 0));
  const flags = hwp ? hwpFlags(doc.bytes) : null, d = hwp ? a.editState?.ops?.doc || a.doc : null;
  let file = null;
  if (doc.path) try { file = await window.__TAURI__?.fs?.stat(doc.path); } catch { /* 다른 곳으로 옮긴 파일 */ }
  const info = d ? parse(d.getDocumentInfo()) : null;
  const general = dl([
    ['이름', doc.name],
    ['종류', !hwp ? (doc.kind === 'word' ? `워드 문서(DOCX${a.readOnlyReason ? ', 보기만' : ''})` : 'PDF 문서') : /\.hwpx$/i.test(doc.name) ? '한글 표준 문서(HWPX)' : '한글 문서(HWP)'],
    ['위치', doc.path?.replace(/[\\/][^\\/]*$/, '')], ['크기', size && sizeText(size)], ['문서 버전', info?.version],
    ['만든 날짜', dateText(file?.birthtime)], ['수정한 날짜', dateText(file?.mtime)], ['사용한 날짜', dateText(file?.atime)], ['속성', file?.readonly && '읽기 전용'],
    ['쪽 수', `${a.pageCount()}쪽`], ['붙인 파일', doc.kind === 'pdf' && a.sources.length > 1 && a.sources.map((s) => s.name).join(', ')],
    ['보호', flags?.distributed ? '배포용 문서' : flags?.encrypted ? '암호 문서' : !hwp && a.locked], ['변경 추적', flags?.trackChanges && '켜짐'],
    ['상태', a.dirty && '저장 안 함'],
  ]);
  if (!d) { await openDialog({ focus() {} }, '문서 정보', group('일반', general), { okLabel: '확인', width: 520, cancel: false }); return; }

  const ops = a.editState?.ops && editor.enabled ? editor.ops : null, can = !!ops && !flags?.encrypted && !a.readOnlyReason, sum = parse(d.getDocumentSummary()) || {}, ro = can ? '' : 'readonly';
  const sel = ops && editor.selection(), subbed = new Set(a.missingFonts?.() || []), pics = parse(d.getBinDataList()) || [];
  const mark = licenseOf(d), meta = docMeta(d); let props = meta.props.map((x) => ({ ...x }));
  const listOf = (name, label) => `<div class="hd-fontlist"><span>${label}</span><select name="${name}" size="6" aria-label="${label}"></select><button type="button" data-swap="${name}" disabled>글꼴 바꾸기…</button></div>`;
  let swaps = [];
  const links = (() => { try { return allLinks(ops || new DocOps(d)); } catch (e) { console.warn('링크 목록', e); return []; } })();
  const kindOf = (l) => (l.bookmark ? '이 문서의 책갈피' : /^mailto:/i.test(l.uri) ? '전자 우편' : /^https?:/i.test(l.uri) ? '웹 주소' : '다른 문서');
  const fd = await openDialog(editor, '문서 정보', [
    { id: 'general', label: '일반', html: general },
    { id: 'summary', label: '문서 요약', html: `${field('title', '제목', sum.title || '', ro)}${field('subject', '주제', sum.subject || '', ro)}${field('author', '지은이', sum.author || '', ro)}
      <div class="hd-with">${field('date', either('날짜', 'Date'), sum.date || '', ro)}<button type="button" data-today ${can ? '' : 'disabled'}>오늘 날짜</button></div><hr/>
      ${field('tags', '태그', meta.tags, `${ro} placeholder="#태그 #태그"`)}
      <label class="hd-f top"><span>키워드</span><textarea name="keywords" rows="4" ${ro}>${esc(sum.keywords)}</textarea></label><label class="hd-f top"><span>설명</span><textarea name="comments" rows="4" ${ro}>${esc(sum.comments)}</textarea></label>` },
    { id: 'stats', label: '문서 통계', html: `${dl([['내용 작성 날짜', dateText(sum.createdAt) || '-'], ['마지막 저장한 날짜', dateText(sum.lastSavedAt) || '-'], ['마지막 저장한 사람', sum.lastSavedBy || '-']])}<div data-stats></div>` },
    { id: 'fonts', label: '글꼴 정보', html: `${select('fontLang', '언어', [[-1, '모두'], ...LANGS.map((t, i) => [i, t])], -1)}${listOf('used', '사용된 글꼴')}${listOf('subbed', '대체된 글꼴')}
      <div class="hd-line hd-swap" hidden><label class="hd-f"><span>적용할 글꼴</span><input type="text" name="swapTo" list="hd-swap-names" autocomplete="off" spellcheck="false"/></label><datalist id="hd-swap-names">${fonts.names().map((n) => `<option value="${esc(n)}">`).join('')}</datalist><button type="button" data-do>바꾸기</button></div>
      <p class="hint" data-swaps></p>` },
    { id: 'pics', label: '그림 정보', html: pics.length ? `<div class="hd-scroll"><table class="hd-stats"><thead><tr><th>이름</th><th>종류</th><th>쪽</th><th>경로</th></tr></thead><tbody>${pics.map((x) => `<tr><th>그림 ${x.id}${x.extension ? `.${esc(x.extension.toLowerCase())}` : ''}</th><td>${x.kind === 'link' ? '연결' : '삽입'}</td><td>${x.firstPage || ''}</td><td>${esc(x.path)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">그림 없음</p>' },
    ...(links.length ? [{ id: 'links', label: '연결 정보', html: `<div class="hd-scroll"><table class="hd-stats"><thead><tr><th>종류</th><th>연결된 곳</th><th>글</th><th>쓴 곳</th></tr></thead><tbody>${links.sort((x, y) => kindOf(x).localeCompare(kindOf(y), 'ko')).map((l) => `<tr><th>${kindOf(l)}</th><td class="hd-long">${esc(l.uri || l.bookmark)}</td><td class="hd-long">${esc(l.text)}</td><td>${l.n}</td></tr>`).join('')}</tbody></table></div>` }] : []),
    ...(mark ? [{ id: 'license', label: '저작권', html: dl([['종류', mark.type === 'CCL' ? 'CCL(크리에이티브 커먼즈)' : '공공누리(KOGL)'], ['이용 조건', mark.name], ['영리 목적 이용', mark.sell ? '허용' : '허용하지 않음'], ['변경·2차 저작', { yes: '허용', same: '같은 조건을 적용할 때만 허용', no: '허용하지 않음' }[mark.change]], ['주소', mark.url]]) + (can ? check('unmark', '저작권 정보 지우기 (넣은 글과 그림은 남음)') : '') }] : []),
    { id: 'custom', label: '사용자 지정', html: `${can ? `<div class="hd-prop">${field('cName', '이름')}${select('cType', '형식', FORMATS.map((f) => [f, formatName(f)]), FORMATS[0])}<label class="hd-f"><span>값</span><span data-value></span></label><button type="button" data-prop="add">추가</button></div>` : ''}
      <div class="hd-scroll"><table class="hd-stats"><thead><tr><th>이름</th><th>형식</th><th>값</th><th></th></tr></thead><tbody data-props></tbody></table></div><p class="hint" data-prophint>${/\.hwpx$/i.test(doc.name) ? '' : 'HWP로 저장하면 태그와 사용자 지정 속성이 사라집니다.'}</p>` },
  ], { okLabel: '확인', width: 620, tab, onOpen: (form) => {
    const f = form.elements, box = form.querySelector('[data-stats]'), hint = form.querySelector('[data-swaps]'), pane = form.querySelector('.hd-swap');
    // 글자 세기는 큰 문서에서 오래 걸려 창을 먼저 보이고 센다
    box.innerHTML = '<p class="hint">세는 중</p>';
    let use = new Map();
    const fill = () => {
      const k = Number(f.fontLang.value), names = [...use].filter(([, set]) => k < 0 || set.has(k)).map(([n]) => n).sort((x, y) => x.localeCompare(y, 'ko'));
      for (const [key, list] of [['used', names.filter((n) => !subbed.has(n))], ['subbed', names.filter((n) => subbed.has(n))]]) {
        f[key].innerHTML = list.map((n) => `<option value="${esc(n)}">${esc(fonts.label(n))}</option>`).join('');
        form.querySelector(`[data-swap=${key}]`).disabled = !can || !list.length;
      }
    };
    f.fontLang.addEventListener('change', fill);
    setTimeout(() => { if (!box.isConnected) return; use = fontUse(ops || new DocOps(d)); fill(); box.innerHTML = statsTable(stats(ops || new DocOps(d)), sel && stats(ops, sel)); }, 30);
    form.querySelector('[data-today]').addEventListener('click', () => { f.date.value = dateText(Date.now()); });
    let from = null;
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-swap]');
      if (b) { const s = f[b.dataset.swap]; from = s.value || s.options[0]?.value; s.value = from; pane.hidden = false; f.swapTo.value = ''; hint.textContent = `'${from}'을(를) 바꿀 글꼴`; f.swapTo.focus(); }
      else if (e.target.closest('[data-do]')) { const to = f.swapTo.value.trim(); if (!to || !from) return; swaps = [...swaps.filter(([x]) => x !== from), [from, to]]; pane.hidden = true; hint.textContent = `${swaps.map(([x, y]) => `${x} → ${y}`).join(', ')} `; }
    });
    // 사용자 지정 속성
    const rows = form.querySelector('[data-props]'), slot = form.querySelector('[data-value]'), tell = form.querySelector('[data-prophint]'), note = tell.textContent;
    const list = () => { rows.innerHTML = props.length ? props.map((x, i) => `<tr><th>${esc(x.name)}</th><td>${esc(formatName(x.format))}</td><td>${esc(formatName(x.value))}</td><td>${can ? `<button type="button" data-prop="edit" data-i="${i}">고치기</button> <button type="button" data-prop="remove" data-i="${i}">지우기</button>` : ''}</td></tr>`).join('') : '<tr><td colspan="4" class="hint">없음</td></tr>'; };
    const box2 = (v = '') => { if (slot) slot.innerHTML = f.cType.value === '예 또는 아니오' ? `<select name="cValue"><option value="예">${formatName('예')}</option><option value="아니오" ${v === '아니오' ? 'selected' : ''}>${formatName('아니오')}</option></select>` : `<input name="cValue" type="${f.cType.value === '날짜' ? 'date' : 'text'}" value="${esc(v)}" autocomplete="off"/>`; };
    const add = () => {
      const name = f.cName.value.trim(), format = f.cType.value, value = propValue(format, f.cValue.value), i = props.findIndex((x) => x.name === name);
      if (!name || value == null) { tell.textContent = !name ? '이름을 적으십시오.' : format === '숫자' ? '숫자만 적을 수 있습니다.' : '값을 적으십시오.'; f[name ? 'cValue' : 'cName'].focus(); return; }
      if (i < 0) props.push({ name, format, value }); else props[i] = { name, format, value };
      tell.textContent = note; f.cName.value = ''; box2(); list(); f.cName.focus();
    };
    list(); box2();
    f.cType?.addEventListener('change', () => box2());
    form.querySelector('.hd-prop')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); add(); } });
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-prop]'), x = props[b?.dataset.i];
      if (!b) return;
      if (b.dataset.prop === 'add') add();
      else if (b.dataset.prop === 'remove') { props.splice(b.dataset.i, 1); list(); }
      else { f.cName.value = x.name; if (![...f.cType.options].some((o) => o.value === x.format)) f.cType.add(new Option(x.format, x.format)); f.cType.value = x.format; box2(x.value); f.cValue.focus(); }
    });
    f.swapTo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); form.querySelector('[data-do]').click(); } });
  } });
  if (!fd || !can) return;
  const patch = Object.fromEntries(KEYS.filter((k) => fd.get(k) !== (sum[k] || '') && fd.changed(k)).map((k) => [k, fd.get(k)]));
  const tagged = tagList(fd.get('tags')).join() !== tagList(meta.tags).join() || JSON.stringify(props) !== JSON.stringify(meta.props), unmark = !!fd.get('unmark');
  if (!Object.keys(patch).length && !swaps.length && !tagged && !unmark) return;
  for (const [, to] of swaps) await fonts.prepare(to);
  let n = 0;
  const ok = editor.edit((c) => {
    if (Object.keys(patch).length) d.setDocumentSummary(JSON.stringify(patch));
    if (tagged) setDocMeta(d, { raw: meta.raw, tags: fd.get('tags'), props });
    if (unmark) setLicense(d, null);
    for (const [x, y] of swaps) n += replaceFont(ops, x, y);
    return c;
  }, { table: true, batch: true });
  if (ok !== false && swaps.length) notify(n ? `글꼴을 ${n}곳에서 바꿨습니다.` : '바꿀 글꼴이 없습니다.');
}
