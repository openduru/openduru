// 창 틀과 묻는 창. 무거운 도구(PDF 등)를 끌어오지 않아 탐색기 메뉴의 작은 창(job.html)에서도 쓴다.
import '../convert/convert-panel.css';
import '../tools/tools.css';
import { isArchive } from '../archive/names.js';
import { startWork } from './work.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 창 틀 */
export function dialog(title, bodyHtml, { wide = false } = {}) {
  const back = document.createElement('div');
  back.className = 'odc-backdrop odt';
  back.innerHTML = `<div class="odc-dialog odt-dialog${wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="odt-title" tabindex="-1">
    <header><h2 id="odt-title">${esc(title)}</h2><button class="odc-x" data-act="close" aria-label="닫기">✕</button></header>
    ${bodyHtml}</div>`;
  const box = back.querySelector('.odt-dialog');
  let closed = false, now = null, pressed = null;
  const api = {
    back, box,
    $: (sel) => box.querySelector(sel),
    onclose: null,
    /** 일하는 중인지 */
    get busy() { return !!now; },
    close() { if (closed) return; closed = true; back.remove(); api.onclose?.(); },
    progress(frac, text) {
      const bar = box.querySelector('.odc-bar i'); if (bar) bar.style.width = `${Math.round((frac || 0) * 100)}%`;
      const t = box.querySelector('.odc-ptext'); if (t && text != null) t.textContent = text;
    },
    /**
     * 시간이 걸리는 일을 한다. fn(job)이 하는 동안 누른 단추가 돌고, 닫기·Esc·파일 빼기는 일을 멈춘다(job.check()가 풀어 준다).
     * 멈춘 일은 알리지 않고, 다른 오류는 fail(e)로 넘긴다. by: 돌 단추(없으면 방금 누른 것). 이미 일하는 중이면 아무것도 하지 않는다
     */
    async work(fn, fail = null, by = null) {
      if (now) return undefined;
      const btn = by || (pressed?.isConnected && !pressed.matches('[data-act="close"]') ? pressed : box.querySelector('[data-act="go"], .primary'));
      const me = now = startWork(box, btn, (f, t) => api.progress(f, t));
      try { return await fn(me.job); } catch (e) {
        if (me.job.stopped) return undefined;
        api.progress(0, ''); if (!fail) throw e; fail(e); return undefined;
      } finally { me.end(); if (now === me) now = null; }
    },
    /** 하던 일을 멈춘다. 단추는 바로 풀리고, 남은 일은 다음 걸음에서 그만둔다 */
    stop() { if (!now) return false; const me = now; now = null; me.job.stop(); me.end(); api.progress(0, ''); api.onstop?.(); return true; },
    /** 사람이 닫을 때: 하던 일을 멈추고 닫는다 */
    leave() { api.stop(); return api.close(); },
  };
  back.addEventListener('click', (e) => { pressed = e.target.closest('button') || pressed; }, true);
  back.addEventListener('click', (e) => { if (e.target.closest('[data-act="close"]')) api.leave(); });
  back.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); api.leave(); } });
  back.odtApi = api; // 앱의 끌어 놓기(경로)를 받을 창이 쓴다(api.dropPath)
  document.body.appendChild(back);
  box.focus();
  return api;
}

/** 암호 걸린 PDF를 열 때 암호를 묻는다. 취소하면 null */
/** toWrite: 쓰기 암호를 묻는다. 닫으면 보기만 한다 */
export function askPassword(name, wrong = false, toWrite = false) {
  return new Promise((resolve) => {
    const d = dialog(toWrite ? '쓰기 암호' : isArchive(name) ? '암호가 걸린 압축 파일' : '암호가 걸린 문서', `
      <p>${esc(name)}은(는) ${toWrite ? '고치려면 쓰기 암호가 필요합니다.' : isArchive(name) ? '풀려면 암호가 필요합니다.' : '열 때 암호가 필요합니다.'}${wrong ? ' <b class="odt-bad">암호가 맞지 않습니다.</b>' : ''}</p>
      <div class="odc-opts"><label>암호 <input type="password" class="odt-pw" autocomplete="off" /></label></div>
      <footer><button data-act="close">${toWrite ? '보기만 하기' : '취소'}</button><button class="primary" data-act="go">${toWrite || isArchive(name) ? '확인' : '열기'}</button></footer>`);
    let done = false;
    const finish = (v) => { if (done) return; done = true; d.close(); resolve(v); };
    d.onclose = () => { if (!done) { done = true; resolve(null); } };
    d.$('[data-act="go"]').onclick = () => finish(d.$('.odt-pw').value);
    d.$('.odt-pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(d.$('.odt-pw').value); } });
    setTimeout(() => d.$('.odt-pw').focus(), 0);
  });
}

/** 일반 확인 창. buttons: [{ a, label, primary, danger }]. danger는 내용이 사라져 되돌릴 수 없는 것(빨간 단추). 고른 a(Esc는 'cancel')를 돌려준다. icon(그림 HTML)이 있는 단추는 큰 카드로 위에 놓는다. */
export function askChoice({ title, text, buttons, focus = 'cancel' }) {
  const btn = (b) => `<button data-a="${esc(b.a)}"${b.danger ? ' class="danger"' : b.primary ? ' class="primary"' : ''}${b.disabled ? ' disabled' : ''}${b.title ? ` title="${esc(b.title)}"` : ''}${b.key ? ` aria-keyshortcuts="${b.key}"` : ''}>${b.icon ? `<span class="odc-card-icon" aria-hidden="true">${b.icon}</span>` : ''}${esc(b.label)}${b.key ? `(<u>${b.key}</u>)` : ''}</button>`;
  const cards = buttons.filter((b) => b.icon);
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'odc-backdrop odc-ask';
    back.innerHTML = `<div class="odc-dialog odc-askbox" role="alertdialog" aria-modal="true" aria-labelledby="odc-ask-t" tabindex="-1">
      <h2 id="odc-ask-t">${esc(title)}</h2>
      ${text ? `<p>${esc(text)}</p>` : ''}
      ${cards.length ? `<div class="odc-cards">${cards.map(btn).join('')}</div>` : ''}
      <footer>${buttons.filter((b) => !b.icon).map(btn).join('')}</footer></div>`;
    const done = (a) => { document.removeEventListener('keydown', onKey, true); back.remove(); resolve(a); };
    back.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a); });
    // 창이 떠 있는 동안에는 초점이 어디 있든 글쇠를 이 창이 받는다(탭을 바꾼 직후 편집기가 초점을 가져가기도 한다)
    const onKey = (e) => {
      const all = [...back.querySelectorAll('button:not(:disabled)')], now = all.indexOf(document.activeElement);
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.key === 'Escape') { stop(); done('cancel'); return; }
      if (now < 0) (back.querySelector(`[data-a="${focus}"]`) || all[0]).focus();
      if (e.ctrlKey || e.metaKey || e.altKey) { stop(); return; }
      // 한글처럼 괄호 안 글쇠(한글 입력 상태에서는 글쇠 자리로 알아본다)와 화살표
      const hit = buttons.find((b) => b.key && !b.disabled && e.code === `Key${b.key}`);
      if (hit) { stop(); done(hit.a); return; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab') {
        stop();
        const step = e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1;
        all[(now + step + all.length) % all.length].focus();
      } else if (now < 0) { stop(); if (e.key === 'Enter') done(focus); }
    };
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    (back.querySelector(`[data-a="${focus}"]`) || back.querySelector('button')).focus();
  });
}
