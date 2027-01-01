// 변경 내용 추적: 켜고 끄기, 기록을 차례로 보며 받아들이거나 되돌리기, 정리한 문서를 새 탭에 열기.
// 고치면서 기록을 다는 일은 track-ops.js가 한다.
import { cmp, sameBox } from './doc-ops.js';
import { actions } from './hwp-dialog.js';
import { reach } from './track-ops.js';
import { isNote } from './side-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const KIND = { insert: '넣음', delete: '지움', charShape: '글자 모양', paraShape: '문단 모양' };
const THINGS = { table: '표', picture: '그림', shape: '도형', equation: '수식', footnote: '각주', endnote: '미주', header: '머리말', footer: '꼬리말' };
/** 기록에 든 개체의 이름: '표', '그림 2' */
export function things(c) { const n = {}; for (const k of c.objects || []) n[THINGS[k]] = (n[THINGS[k]] || 0) + 1; return Object.entries(n).map(([k, v]) => (v > 1 ? `${k} ${v}` : k)).join(', '); }
/** 기록이 놓인 곳. 본문이면 빈 글 */
export const whereOf = (q) => (q?.box ? (q.box.apply >= 16 ? '바탕쪽' : { header: '머리말', footer: '꼬리말', footnote: '각주', endnote: '미주' }[q.box.kind]) : q?.cell ? '표·글상자 안' : '');
export const isText = (c) => c.kind === 'insert' || c.kind === 'delete';

/** 기록 때 '2026-12-26T14:24' → 보일 글. utc: HWPX 파일에서 바로 읽은 세계 표준시 */
export function when(date, utc) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(date || ''); if (!m || m[1] === '0000') return '';
  const d = utc ? new Date(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5])) : new Date(m[1], m[2] - 1, m[3], m[4], m[5]), two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. ${two(d.getHours())}:${two(d.getMinutes())}`;
}

const NAME = 'openduru-author'; // 메모의 작성자와 같은 이름
const savedName = () => { try { return String(JSON.parse(localStorage.getItem(NAME)) || ''); } catch { return ''; } };
const saveName = (v) => { try { localStorage.setItem(NAME, JSON.stringify(v)); } catch { /* 이번에만 쓴다 */ } };
const short = (t, n = 30) => (t.length > n ? `${t.slice(0, n)}…` : t);
/** 커서(또는 고른 글)에 걸친 변경들. 닿기만 해도 친다 */
export function touching(list, a, b, sameBox, cmp) { return list.filter((c) => c.a && sameBox(c.a, a) && cmp(c.a, b) <= 0 && cmp(c.b, a) >= 0); }
/** 문서 차례에서 자리 p의 앞(-1)이나 뒤(1) 변경. 끝까지 가면 처음부터 */
export function beside(list, p, dir, sameBox, cmp) {
  const own = list.filter((c) => c.a); if (!own.length) return null;
  const key = (q) => (q.box ? [q.sec, isNote(q.box) ? q.box.host : -1, 2, isNote(q.box) ? q.box.ctrl : (q.box.kind === 'header' ? 0 : 1) + q.box.apply * 2, q.para, q.off] : [q.sec, q.cell ? q.cell.ppi : q.para, q.cell ? 1 : 0, ...(q.cell ? q.cell.path.flatMap((s) => [s.controlIndex, s.cellIndex, s.cellParaIndex]) : []), q.off]);
  const order = (x, y) => { if (sameBox(x, y)) return cmp(x, y); const m = key(x), n = key(y); for (let i = 0; i < Math.max(m.length, n.length); i++) if ((m[i] ?? -1) !== (n[i] ?? -1)) return (m[i] ?? -1) - (n[i] ?? -1); return 0; };
  return dir > 0 ? own.find((c) => order(c.a, p) > 0) || own[0] : own.findLast((c) => order(c.b, p) < 0) || own.at(-1);
}

export function setupTrack({ editor, notify, status = () => {}, dialog, openDoc, busy, tabs }) {
  let name = savedName();
  editor.author = () => name;
  const ops = () => editor.ops;

  /** 단추가 지금 상태를 보이게 한다 */
  function show() { const b = document.querySelector('[data-ed="track-record"]'); if (b) b.setAttribute('aria-pressed', String(!!(editor.enabled && ops()?.recording))); }

  async function record() {
    if (ops().recording) { ops().setRecording(false); editor.adapter.dirty = true; show(); notify('변경 내용 추적을 껐습니다.'); return; }
    const fd = await dialog('변경 내용 추적', `<label class="hd-f"><span>기록에 남길 이름</span><input type="text" name="name" value="${esc(name)}" maxlength="40" autocomplete="off" spellcheck="false"/></label>
      <p class="hint">모양과 표의 줄·칸을 바꾼 것은 기록되지 않습니다.</p>`, { okLabel: '켜기', width: 460, onOpen: (form) => {
      const say = () => { form.querySelector('.hd-ok').disabled = !form.elements.name.value.trim(); };
      form.addEventListener('input', say); say(); setTimeout(() => form.elements.name.focus(), 0);
    } });
    if (!fd) return;
    name = String(fd.get('name')).trim(); saveName(name);
    ops().setRecording(true); editor.adapter.dirty = true; editor.adapter.untraced = false; show(); status('변경 내용 추적을 켰습니다');
  }

  const settle = (list, accept) => { let n = 0; editor.edit((c) => { n = ops().resolve(list, accept); return n ? c : false; }, { batch: true, table: true }); return n; };
  const find = () => { const s = editor.selection(), c = editor.caret; return touching(ops().changes(), s ? s[0] : c, s ? s[1] : c, sameBox, cmp); };
  function go(c) {
    const a = reach(ops(), c.a); if (!a) { notify('쪽에 보이지 않는 변경입니다. 변경 내용 목록에서 정리하십시오.'); return; }
    editor.select(a, { ...c.b, box: a.box }); status(`${KIND[c.kind]} · ${c.author}${when(c.date) ? ` · ${when(c.date)}` : ''}`); }
  function step(dir) {
    const s = editor.selection(), from = s ? s[dir > 0 ? 0 : 1] : editor.caret, c = beside(ops().changes(), from, dir, sameBox, cmp);
    if (c) go(c); else notify(NONE);
  }
  function one(accept) {
    const list = find(); if (!list.length) { notify(ops().tracked ? '커서 자리에 변경 기록이 없습니다.' : NONE); return; }
    const at = list[0].a; settle(list, accept);
    const next = beside(ops().changes(), at, 1, sameBox, cmp); if (next) go(next); else status('변경 기록을 모두 정리했습니다');
  }
  const NONE = '변경 기록이 없습니다.';
  /** 기록 목록: 하나씩 고르거나 한꺼번에 정리한다 */
  async function list() {
    const all = ops().changes(); if (!all.length) { notify(NONE); return; }
    const far = all.filter((c) => !c.a).length, LOOK = 500;
    const row = (c, i) => `<tr class="${c.kind === 'insert' ? 'add' : 'del'}"><th scope="row">${KIND[c.kind]}</th><td>${c.a ? `<button type="button" class="tc-go" data-act="${i}" ><mark>${esc(short(c.text.replaceAll('\uFFFC', ''), 200)) || (things(c) ? '' : '(보이지 않는 개체)')}</mark>${things(c) ? ` <b class="tc-obj">${things(c)}</b>` : ''}</button>${whereOf(c.a) ? `<div class="cmp-look">${whereOf(c.a)}</div>` : ''}` : `<mark>${esc(short(c.text, 200))}</mark><div class="cmp-look">각주 안의 표</div>`}</td><td>${esc(c.author)}<div class="cmp-look">${when(c.date)}</div></td><td>${c.a
      ? `<select name="c${i}" aria-label="${esc(`${KIND[c.kind]}: ${short(c.text)}`)}"><option value="">그대로 두기</option><option value="1">받아들이기</option><option value="0">되돌리기</option></select>` : ''}</td></tr>`;
    const fd = await dialog('변경 내용 목록', `
      <div class="cmp-top"><b>변경 ${all.length.toLocaleString()}</b><span>넣음 ${all.filter((c) => c.kind === 'insert').length} · 지움 ${all.filter((c) => c.kind === 'delete').length}</span></div>
      <div class="cmp-wrap tc-wrap" tabindex="0"><table class="cmp tc"><thead><tr><th>종류</th><th>내용</th><th>만든 사람</th><th>정리</th></tr></thead><tbody>${all.slice(0, LOOK).map(row).join('')}</tbody></table></div>
      <p class="hint">${all.length > LOOK ? `앞의 ${LOOK}개 표시. ` : ''}${far ? `각주 안의 표에 있는 변경 ${far}개는 '정리한 새 문서'에서 정리하십시오.` : ''}</p>`, {
      okLabel: '정리', width: 860, side: actions([['yes', '모두 받기'], ['no', '모두 되돌리기']]),
    });
    if (!fd) return;
    const act = fd.get('act');
    if (act !== null && act !== '' && act !== 'yes' && act !== 'no') { go(all[Number(act)]); return; }
    const pick = (v) => (act ? ((act === 'yes') === (v === '1') ? all : []) : all.filter((_, i) => fd.get(`c${i}`) === v)), yes = new Set(pick('1')), no = new Set(pick('0'));
    if (!yes.size && !no.size) return;
    // 뒤에서부터 하나씩: 앞 자리가 밀리지 않는다
    let n = 0; editor.edit((c) => { n = ops().resolveEach([...all].map((x) => [x, yes.has(x) ? true : no.has(x) ? false : null]).filter(([x, v]) => x.a && v !== null)); return n ? c : false; }, { batch: true, table: true });
    if (n) notify(`변경 ${n.toLocaleString()}개를 정리했습니다${far && act ? ` . 각주 안의 표에 있는 변경 ${far}개는 남았습니다` : ''}`);
  }

  async function changes() {
    const t = tabs().find((x) => x.current);
    if (!t) { notify('한글 문서에서만 쓸 수 있습니다.'); return; }
    const { HwpDocument } = await import('@rhwp/core'), source = editor.ops.doc.exportHwpx(); // 고친 것까지 든 지금 문서
    busy(true, '변경 기록을 읽는 중');
    let list; try { list = JSON.parse(HwpDocument.trackedChanges(source)); } finally { busy(false); }
    list = list.filter((c) => c.places || !isText(c));
    const text = list.filter(isText), utc = true, hwpx = /\.hwpx$/i.test(t.name);
    if (!list.length) { notify(NONE); return; }
    const row = (c) => `<tr class="${c.kind === 'insert' ? 'add' : c.kind === 'delete' ? 'del' : 'look'}"><th scope="row">${KIND[c.kind]}</th><td>${isText(c) ? `<mark>${esc(c.text) || '(그림·표 같은 개체)'}</mark>` : '<small>모양을 바꾼 기록</small>'}</td><td>${esc(c.author)}<div class="cmp-look">${when(c.date, utc)}</div></td><td>${isText(c)
      ? `<select name="c${c.id}" aria-label="${esc(`${KIND[c.kind]}: ${c.text.slice(0, 30)}`)}"><option value="1">받아들이기</option><option value="0">되돌리기</option></select>` : '<small>지금 모양대로</small>'}</td></tr>`;
    const fd = await dialog('정리한 새 문서', `
      <div class="cmp-top"><b>변경 기록 ${list.length.toLocaleString()}</b><span>넣음 ${text.filter((c) => c.kind === 'insert').length} · 지움 ${text.filter((c) => c.kind === 'delete').length} · 모양 ${list.length - text.length}</span></div>
      <div class="cmp-wrap tc-wrap" tabindex="0"><table class="cmp tc"><thead><tr><th>종류</th><th>내용</th><th>만든 사람</th><th>정리</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div>
      <p class="hint">새 문서에는 변경 기록이 남지 않습니다.</p>`, {
      okLabel: '정리', width: 860, side: text.length ? '<button type="button" data-all="1">모두 받기</button><button type="button" data-all="0">모두 되돌리기</button>' : '',
      onOpen: (form) => form.addEventListener('click', (e) => { const v = e.target.closest('[data-all]')?.dataset.all; if (v) for (const s of form.querySelectorAll('.tc select')) s.value = v; }),
    });
    if (!fd) return;
    const accept = text.filter((c) => fd.get(`c${c.id}`) === '1').map((c) => c.id);
    busy(true, '문서를 정리하는 중');
    try {
      const d = HwpDocument.openTrackedChoice(source, undefined, JSON.stringify(accept));
      let out; try { out = hwpx ? d.exportHwpx() : d.exportHwp(); } finally { d.free(); }
      await openDoc(out, t.name.replace(/(\.\w+)?$/, (x) => ` (정리)${x || (hwpx ? '.hwpx' : '.hwp')}`));
    } finally { busy(false); }
    notify(`변경 내용을 정리했습니다. 받아들임 ${accept.length}, 되돌림 ${text.length - accept.length}`);
  }
  const RUN = { 'track-record': record, 'track-list': list, 'track-prev': () => step(-1), 'track-next': () => step(1), 'track-accept': () => one(true), 'track-reject': () => one(false), 'track-changes': changes };
  return { show, command: async (cmd) => {
    if (!RUN[cmd]) return false;
    try { await RUN[cmd](); } catch (e) { console.error(e); busy(false); notify(`실행하지 못했습니다. ${String(e?.message || e).slice(0, 200)}`); }
    return true;
  } };
}
