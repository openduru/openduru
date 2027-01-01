// 소리 엔진을 화면과 따로 돌린다. 소리는 이 안에서만 쓰고 어디에도 남기지 않는다.
import init, { Clip, Mix } from '../../vendor/openduru-sound/sound.js';
import url from '../../vendor/openduru-sound/sound_bg.wasm?url';

let ready = null; const clips = new Map(), stopped = new Set(), plays = new Map();
const rest = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); }); // 멈추라는 말을 들을 틈
const mixOf = (j) => { const m = new Mix(j.rate, j.channels, j.kbps, j.gap); for (const p of j.pieces) m.add(clips.get(p.key), p.from, p.to, p.gain, p.fadeIn, p.fadeOut); if (j.start) m.start(j.start); return m; };
const does = {
  async open({ key, bytes }, tell, gone) {
    const c = new Clip(bytes);
    try {
      for (let at = 0, t = performance.now(); (at = c.read(100)) < 1;) if (performance.now() - t > 60) { tell(at); await rest(); if (gone()) throw new Error('stop'); t = performance.now(); }
      if (!(c.seconds > 0.02)) throw new Error('empty');
    } catch (e) { c.free(); throw e; }
    clips.set(key, c); const peaks = c.peaks();
    return [{ rate: c.rate, channels: c.channels, codec: c.codec, seconds: c.seconds, loud: c.loud ?? null, missing: c.missing, broken: c.broken, peaks }, [peaks.buffer]];
  },
  async make({ job }, tell, gone) {
    const m = mixOf(job), parts = [];
    try {
      // WAV는 크기를 미리 알므로 한 자리에 바로 적는다(조각을 모았다가 붙이면 메모리가 두 배 든다)
      const whole = job.kbps ? null : new Uint8Array(44 + m.total() * job.channels * 2); let t = performance.now(), n = 0;
      for (let b; (b = m.step());) { if (whole && n + b.length <= whole.length) whole.set(b, n); else if (b.length) parts.push(b); n += b.length; if (performance.now() - t > 60) { tell(m.progress()); await rest(); if (gone()) throw new Error('stop'); t = performance.now(); } }
      const head = m.head(), out = n === whole?.length ? whole : new Uint8Array(n);
      if (out !== whole) { let at = n - parts.reduce((k, p) => k + p.length, 0); if (whole) out.set(whole.subarray(0, at)); for (const p of parts) { out.set(p, at); at += p.length; } }
      out.set(head);
      return [out, [out.buffer]];
    } finally { m.free(); }
  },
  /** 듣기: 부를 때마다 0.2초 넘게 준다. 끝이면 null */
  play({ play, job, sec }) {
    if (job) { plays.get(play)?.m.free(); plays.set(play, { m: mixOf(job), bytes: job.rate * job.channels * 4 }); }
    const p = plays.get(play); if (!p) return [null];
    const { m } = p, parts = []; let n = 0; for (let b; (b = m.step());) { parts.push(b); n += b.length; if (n >= sec * p.bytes) break; }
    if (!n) { m.free(); plays.delete(play); return [null]; }
    const out = new Uint8Array(n); let at = 0; for (const b of parts) { out.set(b, at); at += b.length; }
    return [out.buffer, [out.buffer]];
  },
  end({ play }) { plays.get(play)?.m.free(); plays.delete(play); return [null]; },
  drop({ key }) { clips.get(key)?.free(); clips.delete(key); return [null]; },
};
self.onmessage = async ({ data }) => {
  if (data.stop) { stopped.add(data.stop); return; }
  const { id, op } = data;
  try {
    ready ||= init({ module_or_path: url }); await ready;
    const [value, move = []] = await does[op](data, (at) => self.postMessage({ id, at }), () => stopped.has(id));
    self.postMessage({ id, value }, move);
  } catch (e) { self.postMessage({ id, error: String(e?.message || e), dead: e instanceof WebAssembly.RuntimeError }); }
  stopped.delete(id);
};
