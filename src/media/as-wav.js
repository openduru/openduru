// 브라우저가 재생하지 못하는 소리(ALAC, AIFF 등)를 앱의 소리 엔진으로 풀어 WAV로 준다. 파일에 쓰지 않는다.
import { soundEngine } from '../sound/engine.js';
import { job } from '../sound/model.js';

const LONGEST = 90 * 60; // 1시간 30분. 풀면 950MB쯤이다
export async function asWav(bytes, name, tell = () => {}, signal) {
  const eng = soundEngine(); signal?.addEventListener('abort', () => eng.end(), { once: true });
  try {
    const src = await eng.open(bytes, name, (at) => tell(at / 2));
    if (src.seconds > LONGEST) throw new Error('1시간 30분까지 재생할 수 있습니다.');
    return await eng.make(job([{ src, from: 0, to: src.seconds }], { kbps: 0 }), (at) => tell(0.5 + at / 2), signal);
  } finally { eng.end(); }
}
