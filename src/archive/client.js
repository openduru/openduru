// 압축 일꾼을 부르는 쪽. 일꾼이 죽으면 새로 띄우고 압축 파일을 다시 넘긴다.

/** 압축 폭탄 막기: 파일 하나와 한 번에 푸는 것 모두의 한도(바이트). 적힌 크기가 아니라 실제로 나온 만큼 센다 */
export const LIMIT = { one: 1024 ** 3, all: 8 * 1024 ** 3 };
const BATCH = 256 * 1024 * 1024; // 한 번에 메모리에 올려 두는 만큼

export const fail = (code, message = '') => Object.assign(new Error(message || code), { code });

class Hand {
  #w = null; #id = 0; #wait = new Map();
  constructor(spawn) { this.spawn = spawn; }
  get alive() { return !!this.#w; }
  ask(op, data = {}, move = [], one = null) {
    if (!this.#w) {
      this.#w = this.spawn();
      this.#w.onmessage = ({ data: d }) => {
        const w = this.#wait.get(d.id); if (!w) return;
        if (d.one != null) { w.one(d.one, d.bytes, d.error && fail(d.error.code, d.error.message)); return; }
        this.#wait.delete(d.id);
        if (d.dead) this.stop();
        if (d.error) w.no(fail(d.error.code, d.error.message)); else w.yes(d.ok);
      };
      this.#w.onerror = (e) => { e.preventDefault?.(); this.stop(fail('crash', e.message)); };
    }
    return new Promise((yes, no) => { const id = ++this.#id; this.#wait.set(id, { yes, no, one }); this.#w.postMessage({ id, op, ...data }, move); });
  }
  stop(why = fail('stopped')) { this.#w?.terminate(); this.#w = null; const all = [...this.#wait.values()]; this.#wait.clear(); for (const w of all) w.no(why); }
}
const spawnWorker = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

export class ArchiveClient {
  #hand; password = null; charset = ''; entries = []; format = ''; cut = false; solid = false;
  /** load(): 압축 파일의 바이트 목록(나뉜 파일이면 차례대로). 일꾼에 넘기고 나면 여기에는 남지 않으므로 다시 부를 수 있어야 한다 */
  constructor(load, name, { spawn = spawnWorker, limit = LIMIT } = {}) { this.load = load; this.name = name; this.limit = limit; this.#hand = new Hand(spawn); }
  async open(password = this.password, charset = this.charset) {
    const parts = await this.load();
    const r = await this.#hand.ask('open', { parts, name: this.name, password, charset, ...this.limit }, parts.map((p) => p.buffer));
    Object.assign(this, { password, charset });
    return Object.assign(this, r);
  }
  /**
   * 고른 것을 차례로 꺼낸다. to(번호, 바이트 | null, 오류 | null)를 기다려 가며 부른다. to가 false를 주면 그만둔다.
   * 큰 묶음은 256MB쯤씩 나눠 꺼내 메모리가 넘치지 않게 한다.
   */
  async each(want, to) {
    const groups = [];
    let size = Infinity, spent = 0;
    for (const i of [...want].sort((a, b) => a - b)) {
      const n = this.entries[i].size;
      if (size + n > BATCH) { groups.push([]); size = 0; }
      groups.at(-1).push(i); size += n;
    }
    for (const g of groups) {
      if (!this.#hand.alive) await this.open();
      const got = [];
      let bad = null;
      try { await this.#hand.ask('each', { want: g, password: this.password }, [], (i, b, e) => got.push([i, b, e])); } catch (e) {
        if (e.code === 'stopped') throw e;
        bad = e;
      }
      if (bad) { const done = new Set(got.map((x) => x[0])); for (const i of g) if (!done.has(i)) got.push([i, null, bad]); }
      for (const x of got) {
        const [i, b, e] = x; x[1] = null; // 쓴 것은 바로 놓아준다
        spent += b?.length || 0;
        if (spent > this.limit.all) throw fail('too-big');
        if ((await to(i, b, e)) === false) return;
      }
    }
  }
  /** 하나를 꺼낸다 */
  async read(i) {
    let out = null, why = null;
    try { await this.each([i], (_, b, e) => { out = b; why = e; }); } finally { if (this.closed) this.#hand.stop(); } // 탭을 닫은 뒤 보기 탭이 다음 사진을 꺼낼 때는 일꾼을 남기지 않는다
    if (why) throw why;
    if (!out) throw fail('damaged');
    return out;
  }
  close() { this.closed = true; this.#hand.stop(); }
}

/** 묶기. files: async () => 다음 { name, bytes | null(폴더), time(ms) } 또는 null(끝) → 압축 파일 바이트 */
export async function pack(next, { kind = 'zip', level = 'normal', password = null, oldLock = false, spawn = spawnWorker, stop = null } = {}) {
  const hand = new Hand(spawn);
  if (stop) stop.now = () => hand.stop();
  try {
    await hand.ask('packStart', { kind, level, password, oldLock });
    for (let f; (f = await next());) {
      const d = new Date(f.time || Date.now());
      await hand.ask('packAdd', { name: f.name, bytes: f.bytes, when: [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getTime() / 1000] }, f.bytes ? [f.bytes.buffer] : []);
    }
    return await hand.ask('packEnd');
  } finally { hand.stop(); }
}

/** 까닭을 우리말로 */
export function whyText(e) {
  const d = e?.message || '';
  switch (e?.code) {
    case 'unknown': return `압축 파일이 아니거나 지원하지 않는 형식입니다.`;
    case 'password': return '암호가 필요합니다.';
    case 'wrong-password': return '암호가 맞지 않습니다.';
    case 'too-big': return '풀면 너무 커지는 파일이라 멈췄습니다.';
    case 'volumes': return '나뉜 압축 파일의 조각을 모두 같은 폴더에 두고 다시 여십시오.';
    case 'crash': return '파일이 깨졌거나 너무 커서 풀지 못했습니다.';
    case 'unsupported': return /rar-encrypted/.test(d) ? '암호가 걸린 RAR은 풀 수 없습니다.' : /rar4-solid/.test(d) ? '지원하지 않는 옛 RAR 형식입니다.' : '지원하지 않는 압축 방식입니다.';
    case 'stopped': return '작업을 멈췄습니다.';
    case 'disk': return ({ full: '디스크 공간이 부족합니다.', denied: '쓸 수 없는 폴더입니다.', 'in-use': '다른 프로그램에서 사용 중인 파일입니다.', readonly: '읽기 전용 파일입니다.', 'not-found': '파일이 없습니다.', guarded: '시작 프로그램 폴더에는 풀 수 없습니다.', name: '쓸 수 없는 이름입니다.', link: '다른 폴더로 이어진 폴더에는 풀지 않습니다.' })[d.split('|')[0]] || `파일을 읽거나 쓰지 못했습니다. ${d}`;
    default: return '파일이 깨졌거나 내려받기가 끝나지 않았습니다.';
  }
}
