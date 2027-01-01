// 보호와 검토: 문서 암호, 쓰기 암호, 개인 정보 가리기, 문서 비교
import { either } from '../i18n/index.js';
import { group, radio, check } from './hwp-dialog.js';
import { DocOps } from './doc-ops.js';
import { paragraphs, compareParagraphs, countDiff, markLooks } from './compare-ops.js';
import { partsOf, markParts } from './compare-parts.js';
import { badPassword, unlock, passwordError } from '../doc-password.js';
import { pickFiles, askPassword } from '../tools/tools-panel.js';
import { makeLock, opens } from '../write-lock.js';
import { privacy } from './privacy-ui.js';
import { saveBytes } from '../platform.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pwField = (name, label) => `<label class="hd-f"><span>${label}</span><input type="password" name="${name}" maxlength="255" autocomplete="new-password"/></label>`;

/** 한글 파일을 연다. 암호가 걸려 있으면 묻는다. 묻는 창을 닫으면 null */
export async function openLocked(HwpDocument, { name, bytes }) {
  for (let pw = null, wrong = false; ;) {
    try { return unlock(HwpDocument, bytes, pw); } catch (e) {
      if (!e.needPassword) throw e;
      pw = await askPassword(name, wrong); wrong = true;
      if (pw == null) return null;
    }
  }
}

/** 암호를 정하거나 바꾸거나 없앤다 → 새 암호(없애면 null), 취소하면 undefined */
export async function passwordDialog(dialog, now = null, { name = '문서 암호', kind = '열기 암호', more = '암호를 잊으면 문서를 열 수 없습니다.' } = {}) {
  const locked = now != null;
  const fd = await dialog(locked ? `${name} 변경/해제` : `${name} 설정`, `
    ${locked ? group('할 일', `<div class="hd-stack">${radio('what', 'change', '암호 변경', true)}${radio('what', 'remove', '암호 해제')}</div>${pwField('old', '현재 암호')}`) : ''}
    ${group(kind, `${pwField('pw', locked ? '새 암호' : '암호')}${pwField('again', '암호 확인')}`)}
    <p class="hint">${more}</p>
    <p class="hd-bad" role="alert" data-bad hidden></p>`, { width: 400, onOpen: (form) => {
    const el = form.elements, bad = form.querySelector('[data-bad]'), removing = () => el.what?.value === 'remove';
    form.addEventListener('input', () => { bad.hidden = true; el.pw.disabled = el.again.disabled = !!removing(); });
    form.addEventListener('submit', (e) => {
      const why = locked && el.old.value !== now ? '현재 암호가 맞지 않습니다.' : removing() ? '' : badPassword(el.pw.value) || (el.pw.value !== el.again.value ? '두 암호가 다릅니다.' : '');
      if (!why) return;
      e.preventDefault(); e.stopImmediatePropagation(); bad.textContent = why; bad.hidden = false;
      (locked && el.old.value !== now ? el.old : el.pw).select();
    }, true);
    (el.old || el.pw).focus();
  } });
  if (!fd) return undefined;
  return fd.get('what') === 'remove' ? null : fd.get('pw');
}

const bits = (list) => list.map(([t, on]) => (on ? `<mark>${esc(t)}</mark>` : esc(t))).join('');
/** 견준 결과를 줄로. 같은 문단은 앞뒤 하나씩만 남기고 접는다 */
function rowsHtml(rows, all) {
  const near = rows.map((r, i) => all || r.kind !== 'same' || [rows[i - 1], rows[i + 1]].some((x) => x && x.kind !== 'same' && !x.blank)), out = [];
  const say = { edit: '고침', del: '지움', add: '더함', look: either('모양', 'Formatting'), same: '' };
  for (let i = 0, skip = 0; i <= rows.length; i++) {
    const r = rows[i];
    if (r && (r.blank || !near[i])) { skip += r.blank ? 0 : 1; continue; }
    if (skip) { out.push(`<tr class="skip"><td colspan="3">같은 문단 ${skip.toLocaleString()}개</td></tr>`); skip = 0; }
    if (!r) break;
    const side = (p, d) => (p ? `${p.where === '본문' ? '' : `<small>${p.where}</small> `}${d ? bits(d) : r.kind === 'same' || r.kind === 'look' ? esc(p.text) : `<mark>${esc(p.text) || '&nbsp;'}</mark>`}` : '');
    out.push(`<tr class="${r.kind}"${r.kind === 'same' ? '' : ` data-row="${i}" tabindex="0"`}><th scope="row">${say[r.kind]}</th><td>${side(r.a, r.da)}</td><td>${side(r.b, r.db)}${r.what ? `<div class="cmp-look">${r.what.map(esc).join('<br>')}</div>` : ''}</td></tr>`);
  }
  return out.join('');
}
/** 견준 결과를 한글 문서로: 지운 글은 빨간 취소선, 더한 글은 파란 밑줄 */
export function buildReport(HwpDocument, blank, rows, names) {
  const d = new HwpDocument(blank);
  try {
    const ops = new DocOps(d); let p = { sec: 0, para: 0, off: 0, cell: null };
    const put = (t, props) => { if (!t) return; const e = ops.insert(p, t.replace(/\n/g, ' ')); ops.applyChar(p, e, { textColor: '#000000', strikethrough: false, underline: false, bold: false, fontSize: 1000, ...props }); p = e; };
    const OLD = { textColor: '#c00000', strikethrough: true }, NEW = { textColor: '#0044cc', underline: true, underlineType: 'Bottom' };
    d.beginBatch?.();
    put('문서 비교', { bold: true, fontSize: 1600 }); p = ops.split(p); put(`원본: ${names[0]}`); p = ops.split(p); put(`수정한 문서: ${names[1]}`); p = ops.split(p); put('지운 글', OLD); put('  '); put('더한 글', NEW); p = ops.split(p);
    for (const r of rows) {
      if (r.blank) continue;
      p = ops.split(p);
      if (r.kind === 'same' || r.kind === 'look') put(r.b.text); else if (r.kind === 'del') put(r.a.text, OLD); else if (r.kind === 'add') put(r.b.text, NEW);
      else { r.da.forEach(([t, on]) => on && put(t, OLD)); r.db.forEach(([t, on]) => put(t, on ? NEW : {})); }
      if (r.what) put(`  [${r.what.join(', ')}]`, { textColor: '#7a5a00', fontSize: 900 });
    }
    d.endBatch?.();
    return d.exportHwpx();
  } finally { d.free(); }
}

/**
 * tabs(): 열려 있는 한글 문서 [{ name, doc, current }], password: { get(), set(암호 또는 null) } — 지금 문서의 암호
 */
export function setupProtect({ editor, notify, dialog, openDoc, busy, tabs, password, writePassword }) {
  async function setPassword() {
    if (writePassword?.state()?.lock) { notify('열기 암호와 쓰기 암호는 함께 걸 수 없습니다. 쓰기 암호를 먼저 푸십시오.'); return; }
    const now = password.get(), pw = await passwordDialog(dialog, now);
    if (pw !== undefined) password.set(pw);
  }

  async function setWritePassword() {
    const s = writePassword?.state();
    if (!s) { notify('한글 문서에서만 쓸 수 있습니다.'); return; }
    if (s.closed) {
      for (let wrong = false; ; wrong = true) { const pw = await askPassword(s.name, wrong, true); if (pw == null) return; if (await opens(s.lock, pw)) { writePassword.set(s.lock, pw); return; } }
    }
    if (!editor.enabled) { notify(editor.adapter?.readOnlyReason || '지금은 고칠 수 없습니다.'); return; }
    if (password.get() != null) { notify('열기 암호와 쓰기 암호는 함께 걸 수 없습니다. 문서 암호를 먼저 푸십시오.'); return; }
    const pw = await passwordDialog(dialog, s.pw, { name: '쓰기 암호', kind: '쓰기 암호', more: '내용은 누구나 볼 수 있습니다. HWPX로 저장할 때만 걸립니다.' });
    if (pw !== undefined) writePassword.set(pw == null ? null : await makeLock(pw), pw);
  }

  /** 배포용 문서: 지금 문서는 그대로 두고 새 HWP로 저장한다 */
  async function distribute() {
    if (!editor.enabled) { notify(editor.adapter?.readOnlyReason || '한글 문서에서만 쓸 수 있습니다.'); return; }
    const fd = await dialog('배포용 문서로 저장', `
      ${group('배포용 암호', `${pwField('pw', '암호')}${pwField('again', '암호 확인')}`)}
      ${group('막을 일', `<div class="hd-stack">${check('noCopy', '글 복사하기', true)}${check('noPrint', '인쇄하기', false)}</div>`)}
      <p class="hint">배포용 문서는 다시 고칠 수 없습니다. 원본을 따로 두십시오.</p>
      <p class="hint">내용은 누구나 볼 수 있습니다.</p>
      <p class="hd-bad" role="alert" data-bad hidden></p>`, { okLabel: '저장', width: 420, onOpen: (form) => {
      const el = form.elements, bad = form.querySelector('[data-bad]');
      form.addEventListener('input', () => { bad.hidden = true; });
      form.addEventListener('submit', (e) => {
        const why = badPassword(el.pw.value) || (el.pw.value.length < 5 ? '암호는 다섯 글자 이상이어야 합니다.' : el.pw.value !== el.again.value ? '두 암호가 다릅니다.' : '');
        if (why) { e.preventDefault(); e.stopImmediatePropagation(); bad.textContent = why; bad.hidden = false; el.pw.select(); }
      }, true);
      el.pw.focus();
    } });
    if (!fd) return;
    const { doc } = editor.adapter, name = (tabs().find((t) => t.current)?.name || '문서').replace(/\.\w+$/, '');
    busy(true, '배포용 문서를 만드는 중');
    let out;
    try {
      const [{ makeDistribution }, { HwpDocument }] = await Promise.all([import('../dist-doc.js'), import('@rhwp/core')]);
      const plain = doc.exportHwp(); out = await makeDistribution(plain, fd.get('pw'), { noCopy: fd.has('noCopy'), noPrint: fd.has('noPrint') });
      const a = new HwpDocument(plain), b = new HwpDocument(out.slice()); try { if (a.pageCount() !== b.pageCount()) throw new Error('저장한 문서의 쪽 수가 다릅니다'); } finally { a.free(); b.free(); } // 쓰기 전에 열어 본다
    } finally { busy(false); }
    if (await saveBytes(out, `${name} (배포용).hwp`)) notify('배포용 문서로 저장했습니다.');
  }

  async function chooseTwo() {
    const list = tabs().map((t) => ({ ...t })), here = Math.max(0, list.findIndex((t) => t.current)), other = list.findIndex((t, i) => i !== here);
    const opts = (on) => `<option value="-1" ${on < 0 ? 'selected' : ''}>선택</option>${list.map((t, i) => `<option value="${i}" ${i === on ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}`;
    const line = (name, label, on) => `<div class="hd-f"><span>${label}</span><span class="hd-withfile"><select name="${name}" aria-label="${label}">${opts(on)}</select><button type="button" data-file="${name}">파일에서…</button></span></div>`;
    const fd = await dialog('문서 비교', `${group('비교할 문서', `${line('a', '원본 문서', other)}${line('b', '수정한 문서', here)}<button type="button" data-swap>서로 바꾸기</button>`)}
      ${check('looks', '글자·문단 모양과 표 크기도 비교하기', true)}`, { okLabel: '비교', width: 520, onOpen: (form) => {
      const { a, b } = form.elements, ok = form.querySelector('.hd-ok'), see = () => { ok.disabled = a.value < 0 || b.value < 0 || a.value === b.value; };
      form.addEventListener('change', see); see();
      form.addEventListener('click', async (e) => {
        if (e.target.closest('[data-swap]')) { [a.value, b.value] = [b.value, a.value]; see(); }
        const which = e.target.closest('[data-file]')?.dataset.file;
        if (!which) return;
        const [f] = await pickFiles({ exts: ['hwp', 'hwpx'], multiple: false, title: '비교할 문서 고르기', label: '한글 문서' });
        if (!f) return;
        list.push(f); for (const s of [a, b]) s.add(new Option(f.name, String(list.length - 1)));
        form.elements[which].value = String(list.length - 1); see();
      });
    } });
    return fd && { two: [list[+fd.get('a')], list[+fd.get('b')]], looks: fd.has('looks') };
  }

  async function compare() {
    const chosen = await chooseTwo();
    if (!chosen) return;
    const { two, looks } = chosen;
    const [{ HwpDocument }, { initHwp }] = await Promise.all([import('@rhwp/core'), import('../hwp-doc.js')]); await initHwp();
    const mine = [], paras = [], parts = [];
    try {
      for (const t of two) { let d = t.doc; if (!d) { try { d = await openLocked(HwpDocument, t); } catch (e) { notify(`${t.name}을(를) 열지 못했습니다. ${passwordError(e).message}`); return; } if (!d) return; mine.push(d); } const o = new DocOps(d); paras.push(paragraphs(o, looks)); if (looks) parts.push(partsOf(o)); }
    } finally { for (const d of mine) d.free(); }
    busy(true, '두 문서를 견주는 중'); await new Promise((r) => setTimeout(r, 30));
    let rows; try { rows = compareParagraphs(...paras); if (looks) markParts(markLooks(rows), ...parts); } finally { busy(false); }
    const n = countDiff(rows), names = two.map((t) => t.name);
    if (!n.all) { notify(looks ? '두 문서의 글과 모양이 같습니다.' : '두 문서의 글이 같습니다.'); return; }
    const jump = two[1].current, fd = await dialog('문서 비교', `
      <div class="cmp-top"><b>다른 곳 ${n.all.toLocaleString()}</b><span>고침 ${n.edit} · 지움 ${n.del} · 더함 ${n.add}${looks ? ` · 모양 ${n.look}` : ''}</span>${check('all', '같은 문단도 모두 보기')}</div>
      <div class="cmp-wrap" tabindex="0"><table class="cmp"><thead><tr><th></th><th>원본: ${esc(names[0])}</th><th>수정: ${esc(names[1])}</th></tr></thead><tbody>${rowsHtml(rows, false)}</tbody></table></div>`, { okLabel: '닫기', cancel: false, width: 1060, side: '<input type="hidden" name="act" value=""/><button type="button" data-step="-1">이전</button><button type="button" data-step="1">다음</button><button type="button" data-act="report">새 문서로</button>', onOpen: (form) => {
      const body = form.querySelector('tbody'), pick = (tr) => { body.querySelector('.on')?.classList.remove('on'); if (tr) { tr.classList.add('on'); tr.scrollIntoView({ block: 'center' }); } };
      const go = (tr) => { const r = rows[tr?.dataset.row]; if (jump && r?.b) { form.elements.act.value = `go${tr.dataset.row}`; form.requestSubmit(); } };
      form.elements.all.onchange = (e) => { body.innerHTML = rowsHtml(rows, e.target.checked); };
      form.addEventListener('click', (e) => {
        const step = Number(e.target.closest('[data-step]')?.dataset.step), tr = e.target.closest('tr[data-row]');
        if (step) { const list = [...body.querySelectorAll('tr[data-row]')], i = list.indexOf(body.querySelector('.on')); pick(list[i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length]); } else if (tr) pick(tr);
      });
      body.addEventListener('dblclick', (e) => go(e.target.closest('tr[data-row]')));
      body.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(e.target.closest('tr[data-row]')); } });
    } });
    const act = String(fd?.get('act') || '');
    if (act.startsWith('go')) { const { p } = rows[act.slice(2)].b; editor.go({ ...p, off: 0 }); }
    if (act === 'report') { const { makeBlank } = await import('../sample.js'); busy(true, '비교 결과를 만드는 중'); try { await openDoc(buildReport(HwpDocument, await makeBlank('hwpx'), rows, names), '문서 비교 결과.hwpx'); } finally { busy(false); } }
  }
  const RUN = { password: setPassword, 'write-password': setWritePassword, distribute, privacy: () => privacy({ editor, notify, dialog }), compare };
  return { command: async (cmd) => {
    if (!Object.hasOwn(RUN, cmd)) return false;
    try { await RUN[cmd](); } catch (e) { console.error(e); busy(false); notify(`실행하지 못했습니다. ${String(e?.message || e).slice(0, 200)}`); }
    return true;
  } };
}
