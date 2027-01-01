// 설정 › 형식과 연결: 기능별로 켜고 끄고, 탐색기에서 두루두루로 열 확장자를 고른다.
import './formats-part.css';
import { APP_NAME } from '../app-name.js';
import { FORMATS, formatOn, groupLinked, LINK_SETS, linkBase, linkEvery, linked, linkSet, setFormat, setLinked, setGroupLink, setLink } from '../formats.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = (s) => s.toLowerCase().replace(/\s+/g, '');
const art = (g) => `<span class="ofm-art" data-art="${g.exts[0].ext}"></span>`;
const sw = (g, what, text) => `<label class="ofm-switch" ${what === 'link' ? 'data-win hidden' : ''}><small id="ofm-${what}-${g.id}" class="ofm-say">${text}</small><input type="checkbox" role="switch" data-format-${what}="${g.id}" aria-labelledby="ofm-${g.id} ofm-${what}-${g.id}" /><span aria-hidden="true"></span></label>`;
const paint = async (sec) => { const { kindIcon } = await import('./icons.js'); for (const el of sec.querySelectorAll('[data-art]')) el.innerHTML = kindIcon(el.dataset.art.toUpperCase()); };
/** 윈도우 앱에서만: 탐색기 등록을 읽고 바꾸는 명령(src-tauri/src/shell) */
export const onWindows = () => !!globalThis.window?.__TAURI__ && /Windows/.test(navigator.userAgent);

export const formatsPart = {
  html: () => `<div class="ofm-all" data-win hidden><b id="ofm-all">탐색기에 연결할 확장자</b>
      <div role="group" aria-labelledby="ofm-all">${LINK_SETS.map(([t], i) => `<button type="button" data-set="${i}" aria-pressed="false">${t}</button>`).join('')}<i></i><button type="button" data-every="all">모두</button><button type="button" data-every="none">없음</button><button type="button" data-every="base">처음대로</button></div>
      <p><span class="ofm-other" role="status"></span><button type="button" data-ofm="apps">윈도우 기본 앱에서 정하기</button></p></div><div class="ofm-cols" aria-hidden="true"><b>열기</b><b data-win hidden>탐색기 연결</b></div>${FORMATS.map((g) => `<div class="ofm" data-group="${g.id}"><div class="ofm-head">${art(g)}<span class="ofm-name"><b id="ofm-${g.id}">${esc(g.title)}</b></span>
      ${sw(g, 'open', '이 형식 열기')}${sw(g, 'link', '확장자 연결')}</div>
      ${g.exts.length ? `<div class="ofm-exts" role="group" aria-label="${esc(g.title)}: 탐색기에서 열 확장자">${g.exts.map((e) => `<label class="ofm-ext" title="${esc(e.name)}"><input type="checkbox" data-ext="${e.ext}" /><span>.${e.ext}</span><small data-app="${e.ext}"></small></label>`).join('')}</div>` : ''}</div>`).join('')}`,
  setup(sec, { get, set }) {
    paint(sec);
    const win = onWindows();
    for (const b of sec.querySelectorAll('.ofm-exts, [data-win]')) b.hidden = !win;
    sec.addEventListener('change', (e) => {
      const { formatOpen: id, formatLink: link, ext } = e.target.dataset;
      if (id) set('formats', setFormat(get('formats'), id, e.target.checked));
      if (link) { set('formats', setGroupLink(get('formats'), link, e.target.checked)); if (e.target.checked) this.ask?.(link); }
      if (ext) set('formats', setLink(get('formats'), ext, e.target.checked));
    });
    sec.addEventListener('click', (e) => {
      const b = e.target.closest('button'), { ofm, set: n, every } = b?.dataset || {}; if (ofm === 'apps') import('./link-pick.js').then((m) => m.openDefaults());
      if (n) set('formats', linkSet(get('formats'), LINK_SETS[n][1], b.getAttribute('aria-pressed') !== 'true'));
      if (every) set('formats', every === 'base' ? linkBase(get('formats')) : linkEvery(get('formats'), every === 'all'));
    });
    if (!win) return;
    // 지금 여는 프로그램은 윈도우 설정에서 바뀔 수 있어, 창으로 돌아올 때마다 다시 읽는다
    const apps = () => { if (sec.offsetParent) window.__TAURI__.core.invoke('shell_apps').then((r) => { for (const el of sec.querySelectorAll('[data-app]')) { el.textContent = r[el.dataset.app] || ''; el.classList.toggle('me', el.textContent === APP_NAME); } const saved = get('formats'), other = FORMATS.flatMap((g) => g.exts).filter((e) => linked(e.ext, saved) && r[e.ext] !== APP_NAME).length; sec.querySelector('.ofm-other').textContent = other ? `다른 앱으로 열리는 확장자 ${other}개` : ''; }).catch(() => {}); };
    apps(); addEventListener('focus', apps); this.apps = apps;
    // 다른 앱이 기본이면 윈도우 설정을 연다(윈도우 11에서는 앱이 스스로 기본 앱이 될 수 없다)
    this.ask = (id) => window.__TAURI__.core.invoke('shell_apps').then((r) => { const saved = get('formats'), exts = FORMATS.find((g) => g.id === id).exts.map((e) => e.ext).filter((e) => linked(e, saved)); if (exts.some((e) => r[e] && r[e] !== APP_NAME)) return import('./link-pick.js').then((m) => m.openDefaults()); }).catch(() => {});
  },
  refresh(sec, { get }) {
    const saved = get('formats');
    for (const x of sec.querySelectorAll('[data-format-open]')) x.checked = formatOn(x.dataset.formatOpen, saved);
    for (const x of sec.querySelectorAll('[data-format-link]')) { const id = x.dataset.formatLink, all = FORMATS.find((g) => g.id === id).exts, own = all.filter((e) => e.link !== false), on = (own.length ? own : all).map((e) => linked(e.ext, saved)); /* 처음 고른 것 가운데 빠진 것이 있으면 가운데 */ x.checked = groupLinked(id, saved); x.indeterminate = x.checked && on.includes(false) && formatOn(id, saved); x.disabled = !formatOn(x.dataset.formatLink, saved); }
    for (const x of sec.querySelectorAll('[data-ext]')) { x.checked = linked(x.dataset.ext, saved); x.disabled = !formatOn(x.closest('.ofm').dataset.group, saved); }
    for (const x of sec.querySelectorAll('[data-set]')) x.setAttribute('aria-pressed', setLinked(LINK_SETS[x.dataset.set][1], saved));
    for (const x of sec.querySelectorAll('.ofm')) x.classList.toggle('off', !formatOn(x.dataset.group, saved));
    this.apps?.();
  },
  search(sec, q) {
    let n = 0; sec.querySelector('.ofm-all').hidden = !onWindows() || !!q;
    for (const el of sec.querySelectorAll('.ofm')) { const g = FORMATS.find((x) => x.id === el.dataset.group), ok = !q || plain([g.title, g.does, '확장자 연결 프로그램 기본 앱 켜기 끄기', ...g.exts.map((e) => `.${e.ext} ${e.name}`)].join(' ')).includes(plain(q)); el.hidden = !ok; n += ok; }
    return n;
  },
};
