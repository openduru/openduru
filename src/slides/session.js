// 파워포인트 엔진(일꾼 하나)과 말하기. 멈췄을 때 되살리는 일은 engine-session.js가 한다.
import { EngineSession, workerEngine } from '../engine-session.js';

const WHY = {
  password: '암호가 걸린 파워포인트 문서는 열 수 없습니다.',
  old: 'PPT 파일은 열 수 없습니다. PPTX로 저장한 뒤 여십시오.',
  unknown: '파워포인트 문서(PPTX)가 아닙니다.',
  damaged: '깨진 파일입니다.',
};
/** 화면을 바꾸지 않는 물음. 나머지는 모두 고치기로 적어 둔다 */
const LOOK = new Set(['snapshot', 'layouts', 'story', 'hit', 'canUndo', 'accent']);

const spawnWorker = () => workerEngine(() => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));

export class DeckSession {
  #at; #fonts = []; #spawn;
  constructor(spawn = spawnWorker) { this.#spawn = spawn; this.#at = new EngineSession(spawn, (ask) => this.#fonts.length && ask('fonts', { list: this.#fonts })); }
  get closed() { return this.#at.closed; }

  /** → { fonts: 문서에 적힌 글꼴, deck: 슬라이드 목록, text: 그 목록의 글(쓰인 글자를 알아보려고) } */
  async open(bytes) {
    try { const r = await this.#at.open(bytes); return { fonts: JSON.parse(r.fonts), deck: JSON.parse(r.deck), text: r.deck }; } catch (e) { this.close(); throw new Error(WHY[e.code] || (e.code === 'crash' ? '문서를 읽지 못했습니다.' : e.message)); }
  }
  /** list: [이름, 굵게, 기울임, 바이트, 마지막 대체 글꼴인지] */
  get given() { return this.#fonts; }
  fonts(list) { const key = (f) => [f[0], f[1], f[2], f[4]].join('|'), now = new Set(list.map(key)); this.#fonts = [...this.#fonts.filter((f) => !now.has(key(f))), ...list]; return this.#at.ask('fonts', { list }); }
  /** 같은 글꼴을 든 새 엔진에 다른 파일을 연다 → { session, deck } */
  async fork(bytes) { const session = new DeckSession(this.#spawn), { deck } = await session.open(bytes); try { await session.fonts(this.#fonts); } catch (e) { session.close(); throw e; } return { session, deck }; }
  draw(at) { return this.#at.ask('draw', { at }).then(JSON.parse); }
  media(path) { return this.#at.ask('media', { path }); }
  save() { return this.#at.ask('save'); }
  call(name, args) { return this.#at.ask('call', { name, args }, !LOOK.has(name)).then((r) => JSON.parse(r)); }
  close() { this.#at.close(); }
}
