// 처음 켰을 때 한 번: 탐색기에서 두루두루로 열 파일 종류를 고른다(윈도우 앱). 같은 것을 설정 › 형식과 연결에서 언제든 바꾼다.
import './link-pick.css';
import { APP_NAME } from '../app-name.js';
import { FORMATS, formatOn, linked, linkedExts, linkEvery, linkSet, setLink } from '../formats.js';
import { askChoice, dialog, esc } from './dialog.js';
import { kindIcon } from './icons.js';

const MS = ['word', 'slides', 'sheet'], HANCOM = ['hangul'];
const but = (ids) => (s) => linkSet(linkEvery(s, true), ids, false);
/** 추천 조합: [큰 글, 작은 글, 지금 값 → 고른 값] */
export const SETS = [
  ['전체 선택', `${APP_NAME}에 맡겨요!`, (s) => linkEvery(s, true)],
  ['MS 오피스 제외', '워드·파워포인트·엑셀', but(MS)],
  ['MS 오피스, 한컴오피스 제외', '워드·파워포인트·엑셀·한글', but([...MS, ...HANCOM])],
  ['전체 해제', '아래에서 선택 가능', (s) => linkEvery(s, false)],
];
const same = (a, b) => linkedExts(a).join() === linkedExts(b).join();

/** saved: 지금 settings.formats → 고른 것 | null(그대로) */
export function pickLinks(saved) {
  let now = saved, tab = 0, done = null;
  const groups = FORMATS.filter((g) => g.exts.length && formatOn(g.id, saved));
  return new Promise((ok) => {
    const d = dialog(`${APP_NAME}로 열고 싶은 파일 종류(확장자)를 선택해 주세요.`, `<div class="olp">
      <div class="olp-sets" role="group" aria-label="추천 조합">${SETS.map(([t, s], i) => `<button type="button" data-set="${i}" aria-pressed="false"><b>${t}</b><small>${s}</small></button>`).join('')}</div>
      <p class="olp-note">나중에 설정에서 언제든지 바꿀 수 있습니다.</p>
      <h3>확장자 선택</h3>
      <div class="olp-tabs" role="tablist" aria-label="파일 종류">${groups.map((g, i) => `<button type="button" role="tab" id="olp-t${i}" aria-controls="olp-exts" data-tab="${i}">${esc(g.title)}<i></i></button>`).join('')}</div>
      <div class="olp-exts" id="olp-exts" role="tabpanel"></div></div>
      <footer><span class="olp-sum" role="status"></span><span class="grow"></span><button type="button" data-act="close">나중에</button><button type="button" class="primary" data-act="go">확인</button></footer>`, { wide: true });
    const draw = () => {
      const g = groups[tab], n = (x) => x.exts.filter((e) => linked(e.ext, now)).length;
      for (const b of d.box.querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', same(SETS[b.dataset.set][2](saved), now));
      for (const b of d.box.querySelectorAll('[data-tab]')) { const on = Number(b.dataset.tab) === tab, x = groups[b.dataset.tab]; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; b.querySelector('i').textContent = n(x) || ''; }
      const box = d.$('.olp-exts'); box.setAttribute('aria-labelledby', `olp-t${tab}`);
      box.innerHTML = `<label class="olp-every"><input type="checkbox" data-every ${n(g) === g.exts.length ? 'checked' : ''} /><span>모두</span></label>${g.exts.map((e) => `<label title="${esc(e.name)}"><input type="checkbox" data-ext="${e.ext}" ${linked(e.ext, now) ? 'checked' : ''} />${kindIcon((e.art || e.ext).toUpperCase())}<span>${e.ext.toUpperCase()}</span></label>`).join('')}`;
      box.querySelector('[data-every]').indeterminate = n(g) > 0 && n(g) < g.exts.length;
      d.$('.olp-sum').textContent = `확장자 ${linkedExts(now).length}개 선택`;
    };
    d.box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.set) { now = SETS[b.dataset.set][2](now); draw(); } else if (b.dataset.tab) { tab = Number(b.dataset.tab); draw(); } else if (b.dataset.act === 'go') { done = now; d.close(); }
    });
    d.box.addEventListener('change', (e) => {
      const { ext } = e.target.dataset, on = e.target.checked, q = ext ? `[data-ext="${ext}"]` : '[data-every]';
      now = ext ? setLink(now, ext, on) : groups[tab].exts.reduce((s, x) => setLink(s, x.ext, on), now); draw(); d.$(q).focus();
    });
    d.$('.olp-tabs').addEventListener('keydown', (e) => { const go = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!go) return; e.preventDefault(); tab = (tab + go + groups.length) % groups.length; draw(); d.$(`[data-tab="${tab}"]`).focus(); });
    d.onclose = () => ok(done); draw(); d.$('[data-set]').focus();
  });
}
/** 고른 확장자 가운데 아직 다른 앱으로 열리는 것이 있으면 윈도우 설정으로 이끈다. 윈도우 11에서는 앱이 스스로 기본 앱이 될 수 없다 */
export async function offerDefaults(saved) {
  const { invoke } = window.__TAURI__.core, apps = await invoke('shell_apps').catch(() => ({}));
  if (!linkedExts(saved).some((e) => apps[e] !== APP_NAME)) return;
  if ((await askChoice({ title: '기본 앱 정하기', text: `윈도우 설정에서 ${APP_NAME}를 기본 앱으로 정하면 끝납니다.`, focus: 'go', buttons: [{ a: 'cancel', label: '나중에' }, { a: 'go', label: '윈도우 설정 열기', primary: true }] })) === 'go') openDefaults();
}
/** 윈도우 설정의 기본 앱 쪽. 열리지 않으면 가는 길을 알린다 */
export async function openDefaults() {
  if (await window.__TAURI__.core.invoke('shell_default_apps').catch(() => false)) return;
  await askChoice({ title: '기본 앱 정하기', text: `윈도우 설정의 ‘앱 › 기본 앱’에서 ${APP_NAME}를 고르십시오.`, buttons: [{ a: 'ok', label: '확인', primary: true }], focus: 'ok' });
}
