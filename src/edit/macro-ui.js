// 매크로: 글쇠와 도구 누르기를 적어 두었다가 다시 한다. 마우스로 문서를 누르거나 끄는 일은 적지 않는다(자리가 문서마다 다르다).
// 문서에 든 매크로는 돌리지 않는다. 여기 매크로는 이 컴퓨터에만 있고, 스스로 켜지지 않는다.
import { add, fillForm, flow, formValues, keyName, keyOf, read, write } from './macro.js';
import { field, num } from './hwp-dialog.js';

const KEY = 'openduru-macros', MAX = 10;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return (Array.isArray(v) ? v : []).filter((m) => typeof m?.name === 'string' && typeof m.text === 'string').slice(0, MAX); } catch { return []; } };
const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => s.replace(/^✓/, '').replace(/\([A-Z]\)/, '').replace(/…$/, '').trim();
const top = (q) => [...document.querySelectorAll(q)].pop();
const sheet = () => top('.od-dlg-back .od-dlg');
/** 매크로 스스로를 적거나, 돌다가 파일을 고르게 하는 도구 */
const NOT = /^(?:macro|picture$|insert-file|undo$|redo$|write-password|dist|privacy)/;

/** roots: 적을 단추와 칸이 있는 도구 모음들. onRecord(걸음 수, 적지 않을 때 -1) */
export function setupMacro({ editor, dialog, notify, roots, status = () => {}, onRecord = () => {} }) {
  let rec = null, playing = null, keyAt = 0;
  const put = (s) => { if (rec && !playing) { add(rec, s); see(); } };
  const see = () => { onRecord(rec ? rec.length : -1); };

  // ---------------- 적기 ----------------
  editor.onType = (text) => put({ t: 'text', v: text });
  // 글쇠: 편집기가 받기 전에 적는다. 글을 치는 글쇠는 위에서 글로 적힌다
  window.addEventListener('keydown', (e) => {
    if (playing) { if (e.isTrusted) { e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Escape') playing.stop = true; } return; }
    if (!rec || e.target !== editor.ta || !e.isTrusted || e.isComposing) return;
    const mod = e.ctrlKey || e.metaKey || e.altKey, name = keyName(e);
    if (!name || (!mod && (/^(?:Shift\+)?[A-Z0-9[\]]$/.test(name) || /Space$|^Num/.test(name)) && !(editor.chord || editor.cells.block || editor.objects.sel || Date.now() - keyAt < 2500 && rec.at(-1)?.t === 'key' && /^Ctrl\+[NKMGQ]$/.test(rec.at(-1).v)))) return;
    if (/^Alt\+Shift\+[HLX]$/.test(name)) return;
    keyAt = Date.now(); put({ t: 'key', v: name });
  }, true);
  const onClick = (e) => {
    if (!rec || playing) return;
    const b = e.target.closest?.('button'); if (!b) return;
    const ed = b.closest('[data-ed]')?.dataset.ed;
    if (ed && roots.some((r) => r.contains(b)) && !b.disabled) { if (NOT.test(ed)) { if (!ed.startsWith('macro')) notify('매크로에 기록하지 않는 도구입니다.'); } else put({ t: 'cmd', v: ed }); return; }
    if (b.closest('.od-menu') && b.getAttribute('aria-haspopup') !== 'menu') put({ t: 'pick', v: clean(b.children[1]?.textContent || '') });
    else if (b.closest('.color-pop') && !document.querySelector('.od-dlg-back')) { if (b.dataset.c) put({ t: 'color', v: b.dataset.c }); else if (b.dataset.a === 'none') put({ t: 'color', v: '없음' }); else if (b.dataset.a === 'ok') put({ t: 'color', v: b.closest('.color-pop').querySelector('.cp-hex').value }); }
  };
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', (e) => { // 메뉴를 글쇠로 고른 것
    if (!rec || playing || !e.target.closest?.('.od-menu')) return;
    const menu = e.target.closest('.od-menu'), letter = /^Key([A-Z])$/.exec(e.code || '')?.[1], b = e.key === 'Enter' ? e.target.closest('button') : letter && [...menu.querySelectorAll('button:not(:disabled)')].find((x) => x.textContent.includes(`(${letter})`));
    if (b && b.getAttribute('aria-haspopup') !== 'menu' && e.key !== 'Enter') put({ t: 'pick', v: clean(b.children[1]?.textContent || '') });
  }, true);
  document.addEventListener('change', (e) => { if (rec && !playing && e.target.id && roots.some((r) => r.contains(e.target)) && !document.querySelector('.od-dlg-back')) put({ t: 'box', id: e.target.id, v: e.target.type === 'checkbox' ? String(e.target.checked) : e.target.value }); }, true);
  // 창에서는 손댄 칸만 적는다. 다른 글에 돌릴 때 손대지 않은 모양까지 바뀌지 않게
  const first = new WeakMap();
  new MutationObserver((ms) => { if (rec && !playing) for (const m of ms) for (const n of m.addedNodes) { const f = n.nodeType === 1 && n.querySelector('.od-dlg'); if (f) first.set(f, formValues(f)); } }).observe(document.body, { childList: true });
  const touched = (form) => { const was = first.get(form) || {}, now = formValues(form); return Object.fromEntries(Object.entries(now).filter(([k, v]) => was[k] !== v)); };
  document.addEventListener('submit', (e) => { if (rec && !playing && e.target.matches?.('.od-dlg') && !e.target.querySelector('.mc-box')) put({ t: 'form', v: touched(e.target) }); }, true);
  document.addEventListener('click', (e) => { if (rec && !playing && e.target.closest?.('.od-dlg [data-a="cancel"]') && !e.target.closest('.od-dlg').querySelector('.mc-box')) put({ t: 'form', v: null }); }, true);

  // ---------------- 다시 하기 ----------------
  /** 화면이 다음 걸음을 받을 때까지. 보이면 그것을, 없으면 null */
  async function until(find, ms = 1500) { const end = Date.now() + ms; for (;;) { const v = find(); if (v || Date.now() > end || playing?.stop) return v || null; await wait(15); } }
  async function step(s, next) {
    const ta = editor.ta;
    if (s.t === 'text') { editor.typeText(s.v); return ''; }
    if (s.t === 'key') {
      editor.focus();
      const k = keyOf(s.v), init = { ...k, bubbles: true, cancelable: true };
      const plain = !k.ctrlKey && !k.altKey && k.key.length === 1;
      if (/^[cxv]$/i.test(k.key) && k.ctrlKey && !k.altKey && !k.shiftKey) { await editor.clipboard({ c: 'copy', x: 'cut', v: 'paste' }[k.key]); return ''; }
      const free = ta.dispatchEvent(new KeyboardEvent('keydown', init));
      if (free && plain && !editor.chord) editor.typeText(k.key);
    } else if (s.t === 'cmd') {
      if (NOT.test(s.v)) return '매크로에서 쓸 수 없는 도구입니다';
      const b = roots.flatMap((r) => [...r.querySelectorAll(`[data-ed="${s.v}"]`)])[0];
      if (!b) return '없는 도구입니다';
      if (b.disabled) return '지금 쓸 수 없는 도구입니다';
      b.click();
    } else if (s.t === 'pick') {
      const b = await until(() => [...document.querySelectorAll('.od-menu button:not(:disabled)')].find((x) => clean(x.children[1]?.textContent || '') === s.v));
      if (!b) { // 아랫메뉴에 있으면 하나씩 펼쳐 본다
        for (const up of document.querySelectorAll('.od-menu button[aria-haspopup="menu"]')) { up.click(); const c = [...document.querySelectorAll('.od-menu button:not(:disabled)')].find((x) => clean(x.children[1]?.textContent || '') === s.v); if (c) { c.click(); return ''; } }
        return '메뉴에 없는 항목입니다';
      }
      b.click();
    } else if (s.t === 'color') {
      const pop = await until(() => top('.color-pop')); if (!pop) return '색판이 열려 있지 않습니다';
      const chip = s.v === '없음' ? pop.querySelector('[data-a="none"]') : pop.querySelector(`[data-c="${s.v.toLowerCase()}"]`);
      if (chip) chip.click(); else { const h = pop.querySelector('.cp-hex'); if (!h || s.v === '없음') return '고를 수 없는 색입니다'; pop.querySelector('[data-tab="spec"]').click(); h.value = s.v; h.dispatchEvent(new Event('input', { bubbles: true })); h.dispatchEvent(new Event('change', { bubbles: true })); pop.querySelector('[data-a="ok"]').click(); }
    } else if (s.t === 'box') {
      const el = document.getElementById(s.id); if (!el || !roots.some((r) => r.contains(el))) return '없는 칸입니다';
      if (el.disabled) return '지금 쓸 수 없는 칸입니다';
      if (el.type === 'checkbox') el.checked = s.v === 'true'; else el.value = s.v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (s.t === 'form') {
      const form = await until(sheet); if (!form) return '창이 열려 있지 않습니다';
      if (!s.v) form.querySelector('[data-a="cancel"]')?.click(); else { fillForm(form, s.v); form.requestSubmit(); }
      await until(() => !form.isConnected || sheet() !== form);
      if (form.isConnected && sheet() === form) return '창에 넣은 값이 맞지 않습니다';
    }
    // 창이나 메뉴를 여는 걸음은 열릴 틈을 준다
    await wait(next && ['form', 'pick', 'color'].includes(next.t) ? 0 : 20);
    if (sheet() && next?.t !== 'form') return '열린 창을 처리하는 명령이 없습니다';
    return '';
  }
  async function play(text, times = 1) {
    if (playing) return false;
    if (rec) { notify('기록을 먼저 중지하십시오.'); return false; }
    if (!editor.enabled) { notify('고칠 수 있는 한글 문서를 여십시오.'); return false; }
    const r = read(text);
    if (r.bad) { notify(`매크로 ${r.bad[0]}번째 줄: ${r.bad[1]}`); return false; }
    if (!r.steps.length) { notify('빈 매크로입니다.'); return false; }
    const doc = editor.adapter; playing = { stop: false }; status('매크로 실행 중 (중지: Esc)');
    let n = 0, why = '';
    try {
      const list = [...flow([{ t: 'loop', v: times }, ...r.steps, { t: 'end' }])];
      for (const s of list) {
        if (playing.stop) { why = 'Esc'; break; }
        if (editor.adapter !== doc || !editor.enabled) { why = '문서가 바뀌었습니다'; break; }
        why = await step(s, list[n + 1]); if (why) break;
        if (++n % 50 === 0) await wait(0);
      }
    } catch (e) { console.error(e); why = e.message || '실행하지 못했습니다'; } finally { playing = null; }
    notify(!why ? '매크로를 마쳤습니다.' : why === 'Esc' ? `매크로를 ${n}단계에서 멈췄습니다.` : `매크로를 ${n + 1}단계에서 멈췄습니다. ${why}.`);
    if (!sheet()) editor.focus();
    return !why;
  }

  // ---------------- 창 ----------------
  function start() {
    if (rec) { finish(); return; }
    if (!editor.enabled) { notify('고칠 수 있는 한글 문서를 여십시오.'); return; }
    rec = []; see(); editor.focus();
    notify('매크로를 기록합니다. 문서를 마우스로 누르는 일은 기록하지 않습니다. (중지: Alt+Shift+X)');
  }
  async function finish() {
    const steps = rec; rec = null; see();
    if (!steps?.length) { notify('기록한 내용이 없습니다.'); editor.focus(); return; }
    await edit({ name: '', text: write(steps) });
  }
  /** 이름과 글을 고쳐 담는다. at: 고치는 매크로의 차례 */
  async function edit(m, at = -1) {
    const list = load(), names = list.map((x) => x.name).filter((_, i) => i !== at);
    let free = 1; while (names.includes(`매크로 ${free}`)) free++;
    for (;;) {
      const fd = await dialog(at < 0 ? '매크로 담기' : '매크로 고치기', `<div class="mc-box">${field('name', '이름', m.name || `매크로 ${free}`, 'maxlength="30"')}
        <textarea name="text" rows="13" spellcheck="false" aria-label="할 일">${esc(m.text)}</textarea>
        <p class="hint">명령: 글, 글쇠, 도구, 창, 되풀이 5, 끝, #(설명)</p>
        <p class="hd-bad" role="status">${esc(m.bad || '')}</p></div>`, { width: 560, okLabel: '담기' });
      if (!fd) return false;
      m = { name: String(fd.get('name')).trim() || `매크로 ${free}`, text: String(fd.get('text')) };
      const r = read(m.text);
      if (r.bad) { m.bad = `${r.bad[0]}번째 줄: ${r.bad[1]}`; continue; }
      if (names.includes(m.name)) { m.bad = '같은 이름의 매크로가 있습니다.'; continue; }
      if (at < 0 && list.length >= MAX) { m.bad = `매크로는 ${MAX}개까지 저장할 수 있습니다.`; continue; }
      const one = { name: m.name, text: m.text }; if (at < 0) list.push(one); else list[at] = one;
      if (!save(list)) { m.bad = '저장 공간이 부족합니다.'; continue; }
      notify(`‘${m.name}’을(를) 저장했습니다.${at < 0 ? ` (실행: Alt+Shift+${list.length % 10})` : ''}`); return true;
    }
  }
  async function open() {
    for (let pick = 0; ;) {
      const list = load(); pick = Math.min(pick, Math.max(0, list.length - 1));
      const fd = await dialog('매크로 실행', `<div class="mc-box"><div class="mc-list" role="radiogroup" aria-label="매크로">${list.map((m, i) => `<label><input type="radio" name="at" value="${i}" ${i === pick ? 'checked' : ''}/><b>${esc(m.name)}</b><kbd>Alt+Shift+${(i + 1) % 10}</kbd></label>`).join('') || '<p class="hint">매크로 없음</p>'}</div>
        ${num('times', '되풀이할 수', 1, { min: 1, max: 1000 })}</div>`, { width: 460, okLabel: '실행', side: '<input type="hidden" name="act" value=""/><button type="button" data-act="rec">기록 시작</button><button type="button" data-act="new">새로 쓰기</button><button type="button" data-act="edit">고치기</button><button type="button" data-act="del">지우기</button>' });
      if (!fd) return;
      const act = fd.get('act'), at = +(fd.get('at') ?? -1); pick = Math.max(0, at);
      if (act === 'rec') { start(); return; }
      if (act === 'new') { await edit({ name: '', text: '' }); continue; }
      if (at < 0 || !list[at]) { notify('저장한 매크로가 없습니다.'); continue; }
      if (act === 'edit') { await edit({ ...list[at] }, at); continue; }
      if (act === 'del') { save(list.filter((_, i) => i !== at)); notify(`‘${list[at].name}’을(를) 지웠습니다.`); continue; }
      await play(list[at].text, Math.min(1000, Math.max(1, +fd.get('times') || 1))); return;
    }
  }
  // 한글과 같은 글쇠: Alt+Shift+H 적기, X 그치기, L 실행, 숫자는 그 차례의 매크로
  window.addEventListener('keydown', (e) => {
    if (!e.isTrusted || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || playing || document.querySelector('.od-dlg-back') || e.target !== editor.ta) return;
    const k = /^Key([HLX])$/.exec(e.code)?.[1] || /^Digit(\d)$/.exec(e.code)?.[1]; if (!k) return;
    e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return;
    editor.afterIme(e, () => {
      if (k === 'H') start(); else if (k === 'X') { if (rec) finish(); else notify('기록 중인 매크로가 없습니다.'); } else if (k === 'L') open();
      else { const m = load()[(+k + 9) % 10]; if (m) play(m.text); else notify(`Alt+Shift+${k}에 저장한 매크로가 없습니다.`); }
    });
  }, true);
  return { open, start, finish, play, recording: () => !!rec, async command(cmd) { if (!cmd.startsWith('macro')) return false; if (cmd === 'macro-rec') { if (rec) await finish(); else start(); } else await open(); return true; } };
}
