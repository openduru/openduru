// 꾸러미의 이름과 만든 사람 → 윈도우가 부르는 이름(package family name)
import { createHash } from 'node:crypto';
export function familyOf(manifest) {
  const [, name, publisher] = /<Identity Name="([^"]+)" Publisher="([^"]+)"/.exec(manifest), h = createHash('sha256').update(Buffer.from(publisher, 'utf16le')).digest();
  const bits = [...h.subarray(0, 8)].map((b) => b.toString(2).padStart(8, '0')).join('') + '0';
  return `${name}_${bits.match(/.{5}/g).map((x) => '0123456789abcdefghjkmnpqrstvwxyz'[parseInt(x, 2)]).join('')}`;
}
/** 0.7.0-preview1 → 0.7.0.1, 0.7.0 → 0.7.0.1000 */
export const fourPart = (v) => { const [base, pre] = v.split('-'); return `${base}.${pre ? Number(/\d+$/.exec(pre)?.[0] || 0) : 1000}`; };
