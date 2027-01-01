// 소리 엔진(Worker)에 일을 맡기고, 만든 소리를 스피커로 들려준다.
import { floatWav } from './model.js';

const WHY = {
  unknown: '열 수 없는 소리 파일입니다.', codec: '지원하지 않는 소리 형식입니다.', empty: '소리가 들어 있지 않은 파일입니다.',
};
/** 도구 창 하나가 쓰는 엔진. end()로 메모리를 모두 돌려준다 */
export function soundEngine() {
  let worker = null, seq = 0; const waits = new Map();
  const over = (msg) => { for (const w of waits.values()) w.no(new Error(msg)); waits.clear(); worker?.terminate(); worker = null; };
  function ask(op, data = {}, { move = [], tell, signal } = {}) {
    worker ||= Object.assign(new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), {
      onmessage: ({ data: d }) => {
        const w = waits.get(d.id); if (!w) return;
        if ('at' in d) { w.tell?.(d.at); return; }
        waits.delete(d.id); if (d.error) w.no(Object.assign(new Error(WHY[d.error] || d.error), { code: d.error })); else w.ok(d.value);
        if (d.dead) over('소리 도구를 다시 시작했습니다. 파일을 다시 넣으십시오.');
      },
      onerror: (e) => over(e.message || '소리 도구를 시작하지 못했습니다.'),
    });
    return new Promise((ok, no) => {
      const id = ++seq, w = worker; waits.set(id, { ok, no, tell });
      signal?.addEventListener('abort', () => w.postMessage({ stop: id }), { once: true });
      w.postMessage({ id, op, ...data }, move);
    });
  }
  /** 엔진이 풀지 못하는 것(오푸스, 목소리용 AAC 등)은 이 브라우저가 풀 수 있는지 본다 */
  async function byBrowser(bytes) {
    const ctx = new OfflineAudioContext(1, 1, 48000), b = await ctx.decodeAudioData(bytes.slice().buffer);
    return floatWav(Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i)), b.sampleRate);
  }
  return {
    /** 파일을 연다 → { key, rate, channels, codec, seconds, loud, peaks } */
    async open(bytes, name, tell) {
      const key = ++seq, give = (b) => ask('open', { key, bytes: b }, { move: [b.buffer], tell });
      let info = null, why = null;
      try { info = await give(bytes.slice()); } catch (e) { why = e; }
      // 빠르기가 낮은 AAC는 높은 소리를 따로 담은 것(HE-AAC)일 수 있다. 엔진은 그 부분을 읽지 못해 먹먹해진다
      const half = info && info.codec === 'aac' && info.rate <= 24000;
      if (half || (!info && why.code !== 'empty')) {
        try { const wav = await byBrowser(bytes); if (info) await ask('drop', { key }); info = { ...(await give(wav)), codec: info?.codec || '', missing: info?.missing || 0, broken: !!info?.broken }; } catch (e) { if (!info) throw why.code ? why : e; }
      }
      return { key, name, ...info };
    },
    make: (job, tell, signal) => ask('make', { job }, { tell, signal }),
    drop: (key) => { if (worker) ask('drop', { key }).catch(() => {}); },
    /** 듣는다 → { at(): 지난 초, stop() }. done은 끝났을 때(멈춘 것은 아님) */
    async play(job, done) {
      const ctx = new AudioContext({ sampleRate: job.rate }), id = ++seq; let stopped = false, t0 = 0, next = 0, timer = 0;
      const stop = () => { if (stopped) return; stopped = true; clearTimeout(timer); ctx.close().catch(() => {}); if (worker) ask('end', { play: id }).catch(() => {}); };
      const more = async (first) => {
        const buf = await ask('play', { play: id, sec: first ? 0.3 : 1, ...(first ? { job } : {}) }); if (stopped) return;
        if (!buf) { timer = setTimeout(() => { if (stopped) return; stop(); done(); }, Math.max(0, next - ctx.currentTime) * 1000 + 60); return; }
        const f = new Float32Array(buf), n = f.length / job.channels, b = ctx.createBuffer(job.channels, Math.max(1, n), job.rate);
        for (let c = 0; c < job.channels; c++) { const o = b.getChannelData(c); for (let i = 0; i < n; i++) o[i] = f[i * job.channels + c]; }
        if (first) { t0 = next = ctx.currentTime + 0.05; }
        next = Math.max(next, ctx.currentTime); const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(next); next += n / job.rate;
        const ahead = next - ctx.currentTime; if (ahead < 1.5) more(false).catch(fail); else timer = setTimeout(() => more(false).catch(fail), (ahead - 1.2) * 1000);
      };
      const fail = (e) => { if (!stopped) { stop(); done(e); } };
      try { await ctx.resume(); await more(true); } catch (e) { stop(); throw e; }
      return { at: () => Math.max(0, ctx.currentTime - t0), stop };
    },
    end() { waits.clear(); worker?.terminate(); worker = null; },
  };
}
