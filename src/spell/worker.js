// 맞춤법 검사를 화면과 따로 돌린다. 물음 { id, op, ... } → 답 { id, ok | error }
import { Checker } from './checker.js';

const gunzip = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
let light = null, big = null, user = [];

/** tar 묶음 → { 파일 이름: 바이트 } */
export function untar(b) {
  const out = {}, text = (a, n) => { let s = ''; for (let i = a; i < a + n && b[i]; i++) s += String.fromCharCode(b[i]); return s; };
  for (let at = 0; at + 512 <= b.length && b[at];) {
    const name = text(at, 100), size = parseInt(text(at + 124, 12).trim(), 8) || 0, kind = b[at + 156];
    if ((kind === 48 || kind === 0) && size) out[name.split('/').pop()] = b.subarray(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

const ops = {
  async init({ dic }) { light = new Checker(new TextDecoder().decode(await gunzip(new Uint8Array(dic)))); light.setUser(user); },
  user({ words }) { user = words; light?.setUser(words); },
  /** 큰 모드 켜기. tgz: 받은 모델 묶음, sha: 맞아야 하는 해시 */
  async model({ tgz, sha }) {
    const got = [...new Uint8Array(await crypto.subtle.digest('SHA-256', tgz))].map((x) => x.toString(16).padStart(2, '0')).join('');
    if (got !== sha) throw new Error('BAD_MODEL');
    const [{ KiwiBuilder }, { default: wasm }, { ContextChecker }] = await Promise.all([import('kiwi-nlp'), import('kiwi-nlp/dist/kiwi-wasm.wasm?url'), import('./context.js')]);
    const files = untar(await gunzip(new Uint8Array(tgz)));
    const kiwi = await (await KiwiBuilder.create(wasm)).build({ modelFiles: files, modelType: 'cong' });
    big = new ContextChecker(light, kiwi);
  },
  light() { big = null; },
  check({ texts, opts }) { return texts.map((t) => (big || light).check(t, opts)); },
};
// 앞의 일이 끝나야 다음 일을 한다
let turn = Promise.resolve();
if (typeof self !== 'undefined' && typeof document === 'undefined') self.onmessage = ({ data }) => { turn = turn.then(async () => { try { self.postMessage({ id: data.id, ok: await ops[data.op](data) }); } catch (e) { self.postMessage({ id: data.id, error: String(e?.message || e) }); } }); };
