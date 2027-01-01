// 새 버전 알림(윈도우 앱): 하루에 한 번 홈페이지의 작은 파일 하나만 읽는다. 문서와 기기의 정보는 보내지 않는다. 내려받기와 설치는 하지 않는다.
// 2027-01-08부터 읽는다
export const FROM = Date.parse('2027-01-08T00:00:00+09:00'), FILE = 'https://openduru.com/latest.json', PAGE = 'https://openduru.com/#download';
const DAY = 86400000, KEY = 'duru-news';
const parts = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v || ''); return m && [+m[1], +m[2], +m[3], m[4] ? 0 : 1]; };
/** a가 b보다 새 버전인가. 정식판은 같은 번호의 시험판보다 새것이다. 읽을 수 없는 번호면 아니다 */
export function newer(a, b) { const x = parts(a), y = parts(b); if (!x || !y) return false; for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }
/** now: 지금(ms). memo: { at: 마지막으로 읽은 때, version } → 알릴 버전 | null */
export async function check({ mine, now = Date.now(), memo, get }) {
  if (now < FROM) return null;
  if (!(now - memo.at < DAY && now >= memo.at)) { memo.at = now; try { const v = (await get()).version; if (parts(v)) memo.version = v; } catch { /* 인터넷이 없으면 다음 날 다시 */ } }
  return newer(memo.version, mine) && memo.hidden !== memo.version ? memo.version : null;
}
/** 상태 줄 오른쪽에 조용히 알린다 */
export async function setupNews({ bar, mine, openUrl }) {
  let memo; try { memo = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { memo = {}; }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(memo)); } catch { /* 저장 못 해도 된다 */ } };
  const v = await check({ mine, memo, get: async () => { const r = await fetch(FILE, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error(String(r.status)); return r.json(); } }); keep(); if (!v) return;
  const box = document.createElement('div'), go = document.createElement('button'), no = document.createElement('button'); box.id = 'news'; go.type = no.type = 'button';
  go.textContent = `새 버전 ${v}`; go.title = '내려받는 곳 열기'; go.onclick = () => openUrl(PAGE); no.textContent = '×'; no.title = '이 버전 알리지 않기'; no.setAttribute('aria-label', no.title); no.onclick = () => { memo.hidden = v; keep(); box.remove(); };
  box.append(go, no); bar.append(box);
}
