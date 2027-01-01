// 쓰기 암호: 누구나 볼 수 있지만 암호를 알아야 고칠 수 있는 HWPX. 한글은 settings.xml에 PBKDF2(SHA-1) 값을 적어 둔다.
// 글을 잠그는 것이 아니라 고치지 말라는 약속이다. 내용을 감추려면 문서 암호를 쓴다.
import { readZip, writeZip } from './tools/zip.js';

const FILE = 'settings.xml', ROUNDS = 1024;
const b64 = (a) => btoa(String.fromCharCode(...a)), bin = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const SET = /<config:config-item-set\b[^>]*name="ModifyPasswordInfo"[^>]*>[\s\S]*?<\/config:config-item-set>/;
async function hash(pw, salt, n, algo = 'SHA-1', bytes = 16) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: algo, salt, iterations: n }, key, bytes * 8));
}
/** 새 암호 → 파일에 적을 값 { salt, hash, rounds } */
export async function makeLock(pw) { const salt = crypto.getRandomValues(new Uint8Array(16)); return { salt: b64(salt), hash: b64(await hash(pw, salt, ROUNDS)), rounds: ROUNDS }; }
export async function opens(lock, pw) { const want = bin(lock.hash); return b64(await hash(pw, bin(lock.salt), lock.rounds, 'SHA-1', want.length)) === lock.hash; }
/** HWPX에 걸린 쓰기 암호. 없거나 HWPX가 아니면 null */
export async function readLock(bytes) {
  if (bytes?.[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  let s; try { s = (await readZip(bytes, FILE))[0]; } catch { return null; }
  const set = s && SET.exec(new TextDecoder().decode(s.data))?.[0]; if (!set) return null;
  const item = (n) => new RegExp(`name="${n}"[^>]*>([^<]*)<`).exec(set)?.[1]?.trim();
  const rounds = Number(item('iteration-count'));
  return item('algorithm-name') === 'PBKDF2' && item('salt') && item('hash') && rounds > 0 && rounds <= 1e7 ? { salt: item('salt'), hash: item('hash'), rounds } : null;
}
/** 저장할 HWPX에 쓰기 암호를 적는다 */
export async function putLock(bytes, lock) {
  const files = await readZip(bytes), item = (n, t, v) => `<config:config-item name="${n}" type="${t}">${v}</config:config-item>`;
  const set = `<config:config-item-set name="ModifyPasswordInfo">${item('algorithm-name', 'string', 'PBKDF2')}${item('salt', 'base64Binary', lock.salt)}${item('iteration-count', 'int', lock.rounds)}${item('hash', 'base64Binary', lock.hash)}</config:config-item-set>`;
  let done = false;
  const out = files.map((f) => {
    if (f.name !== FILE) return f;
    let s = new TextDecoder().decode(f.data).replace(SET, ''); const end = s.lastIndexOf('</ha:HWPApplicationSetting>'); if (end < 0) return f;
    s = `${s.slice(0, end)}${set}${s.slice(end)}`;
    if (!/xmlns:config=/.test(s)) s = s.replace(/<ha:HWPApplicationSetting\b/, '$& xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"');
    done = true;
    return { ...f, data: new TextEncoder().encode(s) };
  });
  if (!done) throw new Error('쓰기 암호를 적을 자리를 찾지 못했습니다');
  return writeZip(out);
}
