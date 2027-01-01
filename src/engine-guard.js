// 엔진이 멈춰도 고친 내용을 지킨다.
// 한글 엔진은 화면과 같은 곳에서 돌아, 한 번 멈추면(패닉, 시간 초과, 메모리 부족) 연 문서를 모두 잃는다. 그래서 문서마다 처음 바이트와 그 뒤에
// 고친 일을 적어 두었다가, 멈추면 새 엔진을 띄우고(vendor의 odEngine) 문서를 다시 부르는 때에 열어 같은 일을 다시 한다.
// HwpDocument의 함수를 감싸므로 앱의 다른 곳은 그대로 쓴다. 되살린 뒤에도 문서 객체는 같은 것이다. 지키지 않는 문서(잠깐 쓰는 것)는 오류로 끝난다.
import { HwpDocument, odEngine } from '@rhwp/core';

/** 문서를 바꾸지 않는 함수. 적지 않아도 되고, 멈추면 다시 해 볼 수 있다 */
const READ = /^(get|render|hitTest|export|find(?!OrCreate)|search|has|is[A-Z]|count|list|page|measure|query|moveVertical|navigate|font|clipboard|pictureMime|pictureVideo|trackedRanges|trackState|trackRuns|trackObjects|trackOfControl|snapshotCapacity|takePicture|dropPicture|logicalToText|textToLogical|cellLogicalToText|cellTextToLogical|canvasMetrics|collectCanvas|clearRenderCaches|releasePageCache|refreshPreview)/;
/** 보는 방법만 바꾸는 함수. 마지막 값만 들고 있다가 되살린 뒤에 다시 맞춘다 */
const VIEW = /^(setShow|setFileName$|setClipEnabled$|setDpi$|setRenderCacheLimit$)/;
const REBASE = 600; // 적은 일이 이만큼 쌓인 뒤 저장이나 복구 사본을 만들면, 그 바이트를 새 처음으로 삼는다
const MOST = 4000; // 그런 일이 없어도 이만큼 쌓이면 쉴 때 스스로 뜬다
const SLOW = 5000; // 이보다 오래 돌다 멈췄으면 똑같이 다시 해 보지 않는다

const REST = 30_000; // 늘 멈추는 일은 이만큼 쉬었다 다시 해 본다
const WAIT = '한글 엔진을 다시 시작하는 중입니다.';

const real = {}, states = new WeakMap(), widths = [];
const stopped = (e) => !!e?.odStopped;
const oops = (text, more = {}) => Object.assign(new Error(text), { engineStopped: true }, more);
export const LOST_ONE = '한글 엔진을 다시 시작했습니다. 마지막에 고친 내용이 빠졌습니다.';
export const LOST_MORE = '한글 엔진을 다시 시작했습니다. 최근에 고친 내용의 일부가 빠졌습니다.';

class Kept {
  constructor(doc, bytes, open, { onFresh, onRevive }) {
    Object.assign(this, { bytes, open, onFresh, onRevive, epoch: odEngine.epoch, log: [], view: new Map(), track: null, ids: new Map(), next: 1, trouble: new Map(), format: null, gone: null });
    try { this.format = real.getSourceFormat.call(doc); } catch { /* 모르면 스스로 뜬 바이트만 쓴다 */ }
  }
  /** 되돌리기 자리 v가 지금 문서에 있는가 */
  has(v) { return this.ids.has(v); }
  /** 되살리면 있을 되돌리기 자리인가 */
  knows(v) { return this.epoch === odEngine.epoch ? this.has(v) : this.log.some((e) => e.n === 'saveSnapshot' && e.v === v); }

  /** 다시 할 일. 이제 쓰지 않는 되돌리기 자리는 만들지 않는다 */
  plan() {
    const used = new Set(this.ids.keys()); for (const e of this.log) if (e.n === 'restoreSnapshot') used.add(e.a[0]);
    return this.log.filter((e) => e.n === 'saveSnapshot' ? used.has(e.v) : e.n === 'discardSnapshot' ? used.has(e.a[0]) : true);
  }
  revive(doc) {
    if (this.gone) throw this.gone;
    let lossy = false, last = null;
    for (;;) {
      if (!odEngine.ready) throw oops(WAIT);
      const ids = new Map(), epoch = odEngine.epoch; let at = null, fresh;
      try {
        fresh = this.open(HwpDocument, this.bytes);
        for (at of this.plan()) {
          const { n, a, v } = at;
          if (n === 'saveSnapshot') ids.set(v, real[n].call(fresh));
          else if (n === 'restoreSnapshot' || n === 'discardSnapshot') { real[n].call(fresh, ids.get(a[0])); if (n === 'discardSnapshot') ids.delete(a[0]); }
          else withArgs(a, (list) => real[n].apply(fresh, list));
        }
      } catch (e) {
        if (!at) { this.gone = oops('한글 엔진이 멈춰 문서를 되살리지 못했습니다. 문서를 닫고 다시 여십시오.', { cause: e }); throw this.gone; }
        // 앞에서는 되던 일이다. 멈췄으면 처음부터 한 번 더 해 보고 같은 데서 또 멈추면 거기까지만, 거절했으면 그 일만 뺀다
        const k = this.log.indexOf(at); if (stopped(e) || odEngine.epoch !== epoch) { if (last !== at) { last = at; continue; } this.log.length = k; } else { this.log.splice(k, 1); try { real.free.call(fresh); } catch { /* 이미 풀림 */ } }
        lossy = true; continue;
      }
      if (doc.__wbg_ptr) real.free.call(doc);
      odEngine.adopt(doc, fresh); this.epoch = epoch; this.ids = ids;
      for (const [n, a] of this.view) try { real[n].apply(doc, a); } catch { /* 보기 설정은 없어도 된다 */ }
      this.onFresh?.();
      return lossy;
    }
  }
  /** 지금까지 적은 자리. 여러 부름으로 된 고치기가 가운데서 멈추면 back으로 그 앞까지만 남긴다 */
  mark() { return { base: this.bytes, n: this.log.length }; }
  back(m) { if (this.epoch === odEngine.epoch || !m || m.base !== this.bytes || m.n > this.log.length) return false; this.log.length = m.n; return true; }

  /** 마지막으로 고치기 시작한 자리(되돌리기 자리를 만든 곳). 그 뒤에 고친 일이 없으면 -1 */
  lastEdit() {
    for (let i = this.log.length - 1, seen = false; i >= 0; i--) { const e = this.log[i]; if (e.n === 'saveSnapshot') { if (seen) return i; } else if (e.n !== 'discardSnapshot') seen = true; }
    return -1;
  }
  note(n, a, r) {
    if (n === 'setTrackRecording') this.track = a;
    this.log.push({ n, a: a.map(keep), ...(r === undefined ? {} : { v: r }) });
    if (this.log.length >= MOST && !this.soon) { this.soon = true; setTimeout(() => { this.soon = false; this.wantBase?.(); }, 1500); }
  }
  /** 지금 문서의 바이트를 새 처음으로. 앞의 되돌리기 자리는 엔진이 살아 있는 동안만 쓸 수 있다 */
  rebase(bytes) {
    this.bytes = bytes; this.log = this.track ? [{ n: 'setTrackRecording', a: this.track }] : [];
    this.open = (H, b) => H.openKeepingTracks(b, undefined, -new Date().getTimezoneOffset());
  }
}
/** 나중에 다시 넣을 값. 다른 문서를 넣는 일이면 그 문서를 바이트로 */
const keep = (x) => x instanceof HwpDocument ? { odDoc: real.exportHwpx.call(x) } : ArrayBuffer.isView(x) ? x.slice() : x && typeof x === 'object' ? structuredClone(x) : x;
function withArgs(a, fn) {
  const made = [], list = a.map((x) => (x?.odDoc ? (made.push(new HwpDocument(x.odDoc)), made.at(-1)) : x));
  try { return fn(list); } finally { for (const d of made) real.free.call(d); }
}

/** 문서를 지킨다. open(HwpDocument, bytes): 같은 문서를 여는 방법. onFresh(): 엔진의 문서가 새것이 된 바로 뒤, onRevive({ lost }): 되살린 뒤 화면이 할 일 */
export function guard(doc, bytes, open, hooks = {}) {
  const st = new Kept(doc, bytes, open, hooks);
  st.wantBase = () => { if (st.epoch === odEngine.epoch && doc.__wbg_ptr) try { st.rebase(st.format === 'hwp' ? real.exportHwp.call(doc) : real.exportHwpx.call(doc)); } catch (e) { console.warn('문서 떠 두기', e); } };
  states.set(doc, st);
  return st;
}
export const guarded = (doc) => states.get(doc) || null;

function write(doc, st, n, a) {
  if (n === 'saveSnapshot') { const raw = real[n].call(doc), v = st.next++; st.ids.set(v, raw); st.note(n, [], v); return v; }
  if (n === 'restoreSnapshot' || n === 'discardSnapshot') {
    const v = a[0], known = st.log.some((e) => e.v === v); if (!st.ids.has(v)) throw new Error('되돌릴 내용이 없습니다.');
    const r = real[n].call(doc, st.ids.get(v)); if (n === 'restoreSnapshot') st.trouble.clear(); if (n === 'discardSnapshot') st.ids.delete(v);
    if (known) st.note(n, [v]); else if (n === 'restoreSnapshot') st.wantBase(); // 처음으로 삼은 때보다 앞으로 되돌렸다
    return r;
  }
  const r = real[n].apply(doc, a); st.note(n, a); return r;
}
/**
 * 읽고 그리는 일. 멈추면 되살려 한 번 더 해 보고, 또 멈추면 마지막 고치기를 빼고 해 보고, 그래도 멈추면 이 일만 그만둔다(REST 동안).
 * 새 엔진이 아직 안 떴으면 어디까지 해 보았는지 적어 두었다가 다음에 부를 때 잇는다. 적지 않으면 늘 멈추는 쪽에서 끝없이 되풀이한다.
 */
function read(doc, st, n, a) {
  let key = null; const sign = () => (key ??= `${n}|${JSON.stringify(a)}`), told = st.trouble.size ? st.trouble.get(sign()) : null;
  if (told?.until > Date.now()) throw oops('표시하지 못한 부분입니다.');
  let step = told?.until ? 0 : told?.step ?? 0, cause = null;
  for (;;) {
    let cut = null; const t = Date.now();
    try {
      if (step && step < 3 && !odEngine.ready) throw oops(WAIT);
      if (step === 2) { const k = st.lastEdit(); if (k < 0 || told?.until) step = 3; else { cut = st.log.splice(k); st.epoch = -1; } }
      if (step === 3) { st.trouble.set(sign(), { until: Date.now() + REST }); throw oops('표시하지 못한 부분입니다.', { cause }); }
      if (st.epoch !== odEngine.epoch) { if (st.revive(doc)) later(st, { lost: true }); }
      const r = real[n].apply(doc, a);
      if (told || step) st.trouble.delete(sign()); if (cut) later(st, { lost: true });
      return r;
    } catch (e) {
      if (cut) { st.log.push(...cut); st.epoch = -1; } // 마지막 고치기 탓이 아니었다
      if (!stopped(e)) { if (step === 1 || step === 2) st.trouble.set(sign(), { ...told, step }); throw e; }
      cause = e; step = step ? step + 1 : told?.until || Date.now() - t > SLOW ? 2 : 1;
    }
  }
}
const later = (st, info) => queueMicrotask(() => st.onRevive?.(info));

function call(doc, n, a, view, reads) {
  const st = states.get(doc);
  if (!st) { if (doc.__wbg_ptr === 0) throw oops('한글 엔진이 멈췄습니다. 다시 하십시오.'); return real[n].apply(doc, a); }
  if (view) st.view.set(n, a);
  if (reads) {
    const r = read(doc, st, n, a);
    if (st.log.length >= REBASE && ((n === 'exportHwpx' && st.format !== 'hwp') || (n === 'exportHwp' && st.format === 'hwp'))) st.rebase(r.slice());
    return r;
  }
  if (st.epoch !== odEngine.epoch) { if (st.revive(doc)) later(st, { lost: true }); }
  try { return write(doc, st, n, a); } catch (e) {
    if (!stopped(e)) throw e;
    later(st, { lost: false }); // 멈춘 고치기는 적지 않았으니 되살리면 그 앞이다
    throw oops(LOST_ONE, { cause: e });
  }
}

for (const n of Object.getOwnPropertyNames(HwpDocument.prototype)) {
  if (n === 'constructor' || n.startsWith('__')) continue;
  real[n] = HwpDocument.prototype[n];
  const view = VIEW.test(n), reads = view || READ.test(n);
  HwpDocument.prototype[n] = n === 'free' ? function free() { states.delete(this); if (this.__wbg_ptr) real.free.call(this); } : function (...a) { return call(this, n, a, view, reads); };
}
// 앱이 잰 글꼴 폭은 문서가 아니라 엔진이 기억한다. 새 엔진에도 알려 준다
const register = HwpDocument.registerFontWidths;
if (register) HwpDocument.registerFontWidths = (j) => { const r = register.call(HwpDocument, j); if (r) widths.push(j); return r; };
odEngine.limits(120_000, 60_000); // 끝나지 않는 셈이면 엔진이 스스로 멈춘다(엔진 패치 0049)
odEngine.onStart(() => { for (const j of widths) try { register.call(HwpDocument, j); } catch { /* 폭만 어림이 된다 */ } });
odEngine.onStop((e) => { console.error('한글 엔진이 멈춤', e); setTimeout(() => odEngine.prepare().catch(() => {}), 0); });
/** 새 엔진이 떴을 때. 바로 띄우지 못해 잠깐 그리지 못한 쪽을 다시 그린다 */
export const onEngineStart = (f) => odEngine.onStart(f);
/** 갈아탈 엔진을 미리 띄운다(엔진을 읽은 뒤에) */
export const ready = () => odEngine.prepare().catch((e) => console.warn('예비 엔진', e));
