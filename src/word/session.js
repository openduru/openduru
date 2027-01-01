// 워드 엔진(engines/docx/src/session.rs)과 말하기. 문서마다 엔진 하나가 떠 있고, 물음 하나에 답 하나가 온다.
// 엔진이 죽어도 고친 내용이 남게, 마지막으로 떠 둔 문서와 그 뒤의 고치기를 여기서도 들고 있다가 새 엔진에 다시 한다.

const EDITS = new Set(['edit', 'undo', 'redo']);
const KEEP = 50; // 고치기가 이만큼 쌓이면 문서를 새로 떠 둔다

export function pack(q, bin = new Uint8Array(0)) {
  const text = new TextEncoder().encode(JSON.stringify(q)), out = new Uint8Array(8 + text.length + bin.length), v = new DataView(out.buffer);
  v.setUint32(0, text.length, true); v.setUint32(4, bin.length, true);
  out.set(text, 8); out.set(bin, 8 + text.length);
  return out;
}
export function unpack(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset), n = v.getUint32(0, true), m = v.getUint32(4, true);
  return { a: JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))), bin: bytes.subarray(8 + n, 8 + n + m) };
}

/** 윈도우 앱은 엔진 프로세스, 안드로이드와 웹은 일꾼(web-engine.js). spawn() → { call(묶음) → 답 묶음, close() }. 엔진이 죽었으면 'DEAD'로 실패한다 */
export async function appEngine() {
  const core = typeof window !== 'undefined' ? window.__TAURI__?.core : null;
  if (!core) return (await import('./web-engine.js')).webEngine();
  const id = await core.invoke('word_open');
  return {
    call: async (b) => new Uint8Array(await core.invoke('word_call', b, { headers: { 'x-word': String(id) } })),
    close: () => { core.invoke('word_close', { id }).catch(() => {}); },
  };
}

const isDead = (e) => /DEAD/.test(String(e?.message ?? e));

export class WordSession {
  #engine = null; #spawn; closed = false; #base = null; #stories = null; #now = null; #log = []; #turn = Promise.resolve();
  constructor(spawn = appEngine) { this.#spawn = spawn; }

  /** bytes가 없으면 빈 문서. → { a: 쪽·정보, bin: 전체 PDF } */
  async open(bytes) {
    if (bytes?.[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('암호가 걸린 문서나 DOC 파일은 열 수 없습니다. DOCX로 저장한 뒤 여십시오.');
    if (bytes && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Error('워드 문서(DOCX)가 아닙니다.');
    this.#engine = await this.#spawn(); if (this.closed) { this.close(); throw new Error('닫은 문서입니다.'); } // 엔진이 뜨는 동안 닫았다
    this.#base = bytes ? bytes.slice() : null;
    try { return await this.#raw(bytes ? { op: 'open' } : { op: 'new' }, this.#base || undefined); } catch (e) {
      this.close();
      throw isDead(e) ? new Error('문서를 표시하지 못했습니다.') : e;
    }
  }

  async #raw(q, bin) {
    if (!this.#engine) throw new Error('DEAD');
    const r = unpack(await this.#engine.call(pack(q, bin)));
    if (r.a?.error) throw new Error(r.a.error);
    if (r.a?.stories) this.#now = r.a.stories;
    return r;
  }

  /** 차례대로 묻는다. 엔진이 죽었으면 되살려 다시 하고, 그래도 멈추면 그 일만 빼고 알린다 */
  ask(q, bin) {
    const job = this.#turn.then(() => this.#ask(q, bin));
    this.#turn = job.catch(() => {});
    return job;
  }
  async #ask(q, bin) {
    try {
      const r = await this.#raw(q, bin);
      if (EDITS.has(q.op)) this.#log.push([q, bin]);
      return r;
    } catch (e) {
      if (!isDead(e) || this.closed) throw e;
      await this.#revive();
      // 한 번은 다시 해 본다. 또 멈추면 그 고치기가 까닭이니 빼고 되살린다
      try {
        const r = await this.#raw(q, bin);
        if (EDITS.has(q.op)) this.#log.push([q, bin]);
        return r;
      } catch (again) { if (!isDead(again)) throw again; }
      await this.#revive();
      if (!EDITS.has(q.op)) throw new Error('워드 엔진을 다시 시작했습니다.');
      const x = new Error('워드 엔진을 다시 시작했습니다. 마지막에 고친 내용이 빠졌습니다.');
      x.revived = true;
      throw x;
    }
  }
  async #revive() {
    this.#engine?.close();
    this.#engine = await this.#spawn();
    await this.#raw(this.#base ? { op: 'open', draw: false, ...(this.#stories ? { stories: this.#stories } : {}) } : { op: 'new', draw: false }, this.#base || undefined);
    for (const [q, bin] of this.#log) await this.#raw({ ...q, view: [], draw: false }, bin);
  }

  /** 고친 문서(DOCX) */
  async save() {
    const { bin } = await this.ask({ op: 'save' });
    return bin.slice();
  }
  /** 고치기가 많이 쌓였으면 문서를 새로 떠서 되살릴 때 할 일을 줄인다 */
  async checkpoint() {
    if (this.#log.length < KEEP) return;
    const job = this.#turn.then(async () => { const { bin } = await this.#raw({ op: 'save' }); this.#base = bin.slice(); this.#log = []; this.#stories = this.#now; });
    this.#turn = job.catch(() => {});
    await job.catch(() => {});
  }

  close() { this.closed = true; this.#engine?.close(); this.#engine = null; }
}
