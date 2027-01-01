// 맞춤법 검사를 부르는 쪽. 같은 글은 다시 묻지 않고, 모드와 내 낱말을 챙긴다.
export const MODEL = { sha: '544210d3570ab29d7de1bc9b0f386a7bc1858c795a7ae0db7b0000671aabe198', mb: 98 };
const KEEP = 20000;

export class SpellClient {
  #worker = null; #id = 0; #wait = new Map(); #ready = null; #memo = new Map(); #turn = 0;
  user = []; mode = 'light'; // 지금 실제로 돌고 있는 모드
  constructor({ dic = async () => (await fetch(new URL('spell/ko.dic', document.baseURI))).arrayBuffer(), spawn = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }) } = {}) { this.dic = dic; this.spawn = spawn; }

  #ask(op, data = {}, move = []) {
    return new Promise((resolve, reject) => { const id = ++this.#id; this.#wait.set(id, [resolve, reject]); this.#worker.postMessage({ id, op, ...data }, move); });
  }
  /** 처음 쓸 때 한 번 켠다 */
  start() {
    return (this.#ready ||= (async () => {
      const dic = await this.dic();
      this.#worker = this.spawn();
      this.#worker.onmessage = ({ data }) => { const w = this.#wait.get(data.id); this.#wait.delete(data.id); if (w) data.error == null ? w[0](data.ok) : w[1](new Error(data.error)); };
      this.#worker.onerror = (e) => { for (const w of this.#wait.values()) w[1](new Error(e.message || '맞춤법 검사가 멈췄습니다.')); this.#wait.clear(); this.stop(); };
      await this.#ask('init', { dic }, [dic]);
      if (this.user.length) await this.#ask('user', { words: this.user });
    })().catch((e) => { this.stop(); throw e; }));
  }
  stop() { this.#worker?.terminate(); this.#worker = null; this.#ready = null; this.mode = 'light'; this.forget(); }
  forget() { this.#memo.clear(); this.#turn++; }

  async setUser(words) { this.user = words; this.forget(); if (this.#ready) { await this.#ready; await this.#ask('user', { words }); } }
  /** 받은 모델로 큰 모드를 켠다 */
  async useModel(tgz) { await this.start(); await this.#ask('model', { tgz, sha: MODEL.sha }, [tgz]); this.mode = 'big'; this.forget(); }
  /** 가벼운 모드로. 큰 모드가 쓰던 메모리는 일꾼을 새로 띄워야 돌아온다 */
  async useLight() { if (this.mode === 'light') return; this.stop(); await this.start(); }

  #key(t, o) { return `${o}\n${t}`; }
  /** 이미 검사한 글이면 바로, 아니면 undefined */
  known(text, opts) { return this.#memo.get(this.#key(text, JSON.stringify(opts))); }
  /** 글들을 검사한다 → 글마다의 결과. stop()이 참이면 그만둔다(나머지는 빈 결과) */
  async check(texts, opts = {}, stop = () => false) {
    const o = JSON.stringify(opts), need = [...new Set(texts)].filter((t) => /[가-힣]/.test(t) && !this.#memo.has(this.#key(t, o)));
    if (need.length) await this.start();
    if (this.#memo.size > KEEP) this.#memo.clear();
    for (let i = 0; i < need.length && !stop();) {
      const part = []; let n = 0;
      while (i < need.length && (part.length < 1 || (n += need[i].length) < 3000)) part.push(need[i++]);
      const turn = this.#turn, r = await this.#ask('check', { texts: part, opts });
      if (turn === this.#turn) part.forEach((t, k) => this.#memo.set(this.#key(t, o), r[k]));
    }
    return texts.map((t) => this.#memo.get(this.#key(t, o)) || []);
  }
}
