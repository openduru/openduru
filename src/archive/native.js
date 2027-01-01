// 앱의 압축 엔진(src-tauri/src/archive.rs). 파일을 화면으로 가져오지 않고 디스크에서 바로 풀고 묶는다.
import { fail } from './client.js';
import { outing } from '../drop.js';

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
/** 디스크에서 바로 푸는 엔진이 있는가(컴퓨터의 앱). 휴대 전화와 브라우저는 화면 안의 엔진(client.js)을 쓴다 */
export const hasNative = () => !!window.__TAURI__ && !/Android|iPhone|iPad/i.test(navigator.userAgent);
const READ_MOST = 1024 ** 3; // 화면으로 가져오는 것 하나의 한도

/** 일꾼 프로세스 하나. 죽으면 다음에 부를 때 새로 띄운다 */
class Engine {
  #id = null; #line = Promise.resolve();
  get alive() { return this.#id != null; }
  /** 한 번에 하나씩 시킨다. step({ at, total, name }): 하는 동안 */
  ask(op, data = {}, step = null) {
    const go = this.#line.then(() => this.#ask(op, data, step));
    this.#line = go.catch(() => {});
    return go;
  }
  /** 끌어내기: 탐색기에 놓으면 그때 시킨다. 그만뒀으면 null */
  drag(data, to) {
    const go = this.#line.then(() => this.#ask('extract', data, null, to));
    this.#line = go.catch(() => {});
    return go;
  }
  async #ask(op, data, step, drag = null) {
    this.#id ??= await invoke('arc_start');
    const id = this.#id, ask = JSON.stringify({ op, ...data });
    let raw;
    try {
      if (drag) raw = await invoke('arc_drag', { id, ask, ...drag });
      else { const ch = new window.__TAURI__.core.Channel(); ch.onmessage = (m) => step?.(m); raw = await invoke('arc_ask', { id, ask, step: ch }); }
    } catch (e) {
      if (this.#id === id) this.#id = null;
      throw String(e?.message || e) === 'DEAD' ? fail(this.stopping ? 'stopped' : 'crash') : e;
    } finally { this.stopping = false; }
    const b = raw instanceof ArrayBuffer ? new Uint8Array(raw) : Uint8Array.from(raw); if (drag && !b.length) return null;
    const n = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
    const r = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n)));
    if (r.error) throw fail(r.error.code, r.error.message);
    return { ok: r.ok, blob: b.subarray(4 + n) };
  }
  stop() { if (this.#id != null) { this.stopping = true; invoke('arc_stop', { id: this.#id }).catch(() => {}); } }
  close() { if (this.#id != null) invoke('arc_close', { id: this.#id }).catch(() => {}); this.#id = null; }
}

/** 이 PC의 압축 파일 하나. ArchiveClient와 같은 모양에 디스크로 풀기·검사·고치기를 더했다 */
export class NativeArchive {
  #e = new Engine(); password = null; charset = ''; entries = []; native = true;
  /** parts: 첫 조각부터 차례로 적은 자리 */
  constructor(parts, name) { this.parts = parts; this.name = name; }
  async open(password = this.password, charset = this.charset) {
    const { ok } = await this.#e.ask('open', { parts: this.parts, password, charset });
    return Object.assign(this, ok, { password, charset });
  }
  async #ready() { if (!this.#e.alive) await this.open(); }
  async #do(op, data, step) { await this.#ready(); return this.#e.ask(op, { password: this.password, ...data }, step); }
  async read(i) {
    try { return (await this.#do('read', { i, most: READ_MOST })).blob; } finally { if (this.closed) this.#e.close(); }
  }
  /** files: [[번호, 자리, 고친 때]] */
  async extract(plan, step) { return (await this.#do('extract', plan, step)).ok; }
  /** 창 밖으로 끌어낸다. to: { dir 임시로 풀 폴더, names 거기에 생길 이름 } → 푼 결과 | 그만뒀으면 null */
  async drag(plan, to) { await this.#ready(); outing.on = true; try { return (await this.#e.drag({ password: this.password, ...plan }, to))?.ok || null; } finally { outing.on = false; } }
  async check(want, step) { return (await this.#do('check', { want }, step)).ok; }
  /** 풀 자리에 이미 있는 것의 수와 남은 크기 */
  async look(dest, paths) { return (await this.#do('look', { dest, paths })).ok; }
  /** ZIP 고치기: { drop, rename, items, level } → 못 넣은 것 */
  async edit(what, step) {
    const { ok } = await this.#do('edit', what, step);
    Object.assign(this, ok.now);
    return ok.failed;
  }
  stop() { this.#e.stop(); }
  close() { this.closed = true; this.#e.close(); }
}

/** 한 번 쓰고 버리는 일꾼으로 한다. stop.now에 멈추는 길을 넣어 준다 */
async function once(op, data, step, stop) {
  const e = new Engine();
  if (stop) stop.now = () => e.stop();
  try { return (await e.ask(op, data, step)).ok; } finally { e.close(); }
}
/** 맥은 파일 이름을 자모가 풀린 꼴(NFD)로 줄 수 있다. 묶음 안에는 붙인 꼴(NFC)로 넣어 윈도우에서 풀어도 이름이 깨지지 않게 한다 */
export const entryName = /Mac/.test(globalThis.navigator?.platform || '') ? (name) => name.normalize('NFC') : (name) => name;
/** { out, kind, level, password, oldLock, split, items } → { size, parts, failed } */
export const nativePack = (job, step, stop) => once('pack', job, step, stop);
/** 자리마다 체크섬 → [{ path, size, crc32, md5, sha1, sha256, sha512 } | { path, error }] */
export const nativeHash = (paths, step, stop) => once('hash', { paths }, step, stop);
export const whenOf = (ms) => { const d = new Date(ms || Date.now()); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getTime() / 1000]; };
/** 묶으면 생길 수 있는 자리 모두: 하나로 묶은 것과 조각들. 조각 수는 넉넉하게 어림한다(눌리지 않는 파일과 머리글) */
export function outNames(out, split = 0, items = []) {
  const most = split > 0 ? Math.ceil((items.reduce((n, x) => n + (x.size || 0) + 2 * (x.name || '').length * 3 + 400, 0) * 1.02 + 1e5) / split) : 1;
  return [out, ...Array.from({ length: Math.min(999, most) }, (_, i) => `${out}.${String(i + 1).padStart(3, '0')}`)];
}
/** 그 자리에 무엇이 있나 → [{ exists, dir, size }] */
export const place = (paths) => invoke('arc_place', { paths });
