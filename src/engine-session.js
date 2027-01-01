// 일꾼(Worker) 하나에 든 엔진과 말하기. 파워포인트와 엑셀 고치기가 함께 쓴다.
// 엔진이 멈춰도 고친 내용이 남게, 처음 연 파일과 그 뒤의 고치기를 들고 있다가 새 엔진에 다시 한다.

/** make: () => Worker. → { ask(op, args), close() } */
export function workerEngine(make) {
  const w = make(), wait = new Map(); let id = 0;
  const fail = (m) => { for (const [, no] of wait.values()) no(Object.assign(new Error(m), { code: 'crash' })); wait.clear(); };
  w.onmessage = ({ data }) => { const p = wait.get(data.id); wait.delete(data.id); if (!p) return; if (data.error) p[1](Object.assign(new Error(data.error.message), { code: data.error.code })); else p[0](data.ok); };
  w.onerror = (e) => { e.preventDefault?.(); fail('멈춤'); };
  return { ask: (op, args) => new Promise((ok, no) => { wait.set(++id, [ok, no]); w.postMessage({ id, op, args }); }), close: () => { w.terminate(); fail('닫힘'); } };
}

export class EngineSession {
  #spawn; #setup; #engine = null; #base; #log = []; #turn = Promise.resolve(); closed = false;
  /** setup(ask): 새 엔진에 파일을 연 뒤 할 일(글꼴 넣기 등) */
  constructor(spawn, setup = () => {}) { this.#spawn = spawn; this.#setup = setup; }

  open(bytes) { this.#base = bytes; this.#engine = this.#spawn(); return this.#engine.ask('open', { bytes }); }
  /** edits: 문서를 바꾸는 일이면 적어 두었다가 되살릴 때 다시 한다 */
  ask(op, args = {}, edits = false) {
    const job = this.#turn.then(async () => {
      try { const r = await this.#engine.ask(op, args); if (edits) this.#log.push([op, args]); return r; } catch (e) {
        if (e.code !== 'crash' || this.closed) throw e;
        await this.#revive(); // 고치기까지 되살리고 한 번 더 해 본다. 또 멈추면 그 일만 빼고 알린다
        try { const r = await this.#engine.ask(op, args); if (edits) this.#log.push([op, args]); return r; } catch (again) { if (again.code === 'crash') { await this.#revive(); throw Object.assign(new Error('엔진이 멈춰 마지막 작업을 끝내지 못했습니다.'), { code: 'crash' }); } throw again; }
      }
    });
    this.#turn = job.catch(() => {});
    return job;
  }
  async #revive() {
    this.#engine.close(); this.#engine = this.#spawn();
    await this.#engine.ask('open', { bytes: this.#base }); await this.#setup((op, args) => this.#engine.ask(op, args));
    for (const [op, args] of this.#log) await this.#engine.ask(op, args).catch((e) => { if (e.code === 'crash') throw e; });
  }
  close() { this.closed = true; this.#engine?.close(); this.#engine = null; }
}
