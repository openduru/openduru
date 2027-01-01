// 시험 기록: 문서를 여는 데 걸린 때와 메모리, 화면이 꺼진 일. 기기 안에만 남고, 사용자가 '보내기'를 눌러야 나간다.
// 문서 이름과 내용은 적지 않는다(종류·크기·쪽 수만).
import { troubleText } from '../ui/trouble.js';
const KEY = 'openduru.trial', LIVE = 'openduru.trial.live';
const load = (k, or) => { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } };
const keep = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 못 함 */ } };
export const mb = (n) => Math.round((n / 1048576) * 10) / 10;

export const trials = () => load(KEY, []);
export const clearTrials = () => keep(KEY, null);
export function addTrial(t) { keep(KEY, [{ at: Date.now(), ...t }, ...trials()].slice(0, 40)); }

/** 문서를 여는 중이거나 보는 중이라고 적어 둔다. 앱이 갑자기 꺼지면 이것이 남는다 */
export const mark = (v) => keep(LIVE, v);
/** 지난번에 문서를 보다가 꺼졌으면 그때의 기록. 뒤로 보낸 뒤에 꺼진 것은 안드로이드가 정리한 것이라 치지 않는다 */
export function takeLive() { const v = load(LIVE, null); keep(LIVE, null); return v && !v.away ? v : null; }
/**
 * 지난번에 앱이 어떻게 끝났나 → { trial 시험 기록, tell 알릴 글 } | null(알 것이 없음).
 * gone: 화면 프로세스가 꺼진 까닭, live: 보다가 남은 기록(takeLive), exit: 안드로이드가 적어 둔 까닭 { why, at, mb }
 */
export function ended(gone, live, exit = {}) {
  if (!live && !gone) return null;
  const why = gone || (exit.why && !(exit.at < live?.at) ? exit.why : 'unknown'), { kind, sizeMB, pages, step } = live || {};
  return { trial: { kind, sizeMB, pages, step, gone: why, ...(exit.mb && !gone && why !== 'unknown' ? { usedMB: exit.mb } : {}) }, tell: ['user', 'update'].includes(why) ? '' : '지난번에 문서를 보는 중 앱이 종료되었습니다. 시험 기록에 남겼습니다.' };
}
const GONE = { memory: '메모리가 모자라 꺼짐', crash: '그리다가 꺼짐', error: '오류로 꺼짐', anr: '오래 멈춰 꺼짐', user: '직접 닫음', update: '새 버전을 설치함', signal: '안드로이드가 끔, 메모리 부족일 수 있음' };
export const away = (on) => { const v = load(LIVE, null); if (v) keep(LIVE, { ...v, away: on }); };

export function line(t) {
  const when = new Date(t.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const doc = `${t.kind || ''} ${t.sizeMB ?? '?'}MB${t.pages ? ` ${t.pages}쪽` : ''}`.trim();
  if (t.gone) return `${when} · ${doc} · ${GONE[t.gone] || '갑자기 꺼짐'}(${t.step || '보는 중'})${t.usedMB ? `, 앱 메모리 ${t.usedMB}MB` : ''}`;
  if (t.failed) return `${when} · ${doc} · 열지 못함: ${t.failed}`;
  return `${when} · ${doc} · 열기 ${(t.openMs / 1000).toFixed(1)}초, 첫 쪽 ${(t.firstMs / 1000).toFixed(1)}초${t.engineMB ? `, 엔진 ${t.engineMB}MB` : ''}${t.freeMB ? `, 남은 메모리 ${t.freeMB}MB` : ''}`;
}
export function report(device, screen) {
  const d = device.model ? `${device.model} · 안드로이드 ${device.android} · WebView ${device.webview} · 앱 ${device.app}(${device.build}) · 메모리 ${device.totalMB}MB` : navigator.userAgent;
  return [troubleText([d, `화면 ${screen}`]), '', trials().length ? '시험 기록' : '시험 기록 없음', ...trials().map(line)].join('\n');
}

/** 한글 입력 기록: 자판이 보낸 신호를 차례로 적는다. 친 글자가 함께 적히므로 켰을 때만 적는다 */
export function recordInput(ta) {
  const out = [], t0 = performance.now();
  const on = (e) => {
    const bits = [Math.round(performance.now() - t0), e.type];
    if (e.type.startsWith('key')) bits.push(e.key, e.code || '-', e.keyCode, e.isComposing ? '조합' : '');
    else bits.push(e.inputType || '', JSON.stringify(e.data ?? null), e.isComposing ? '조합' : '', JSON.stringify(ta.value));
    out.push(bits.filter((x) => x !== '').join(' ')); if (out.length > 600) out.shift();
  };
  const types = ['keydown', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend'];
  for (const t of types) window.addEventListener(t, on, true);
  return { stop() { for (const t of types) window.removeEventListener(t, on, true); return out.join('\n'); } };
}
