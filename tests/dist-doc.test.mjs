// 배포용 문서: 잠근 것을 엔진이 원래대로 읽는지
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
const { makeDistribution, aesEcb } = await import('../src/dist-doc.js');
const { hwpFlags } = await import('../src/convert/hwp-flags.js');
const { docParas } = await import('../src/search/doc-text.js');
const m = await import('../vendor/rhwp-core/rhwp.js'); m.initSync({ module: fs.readFileSync(new URL('../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)) });
const k = crypto.randomBytes(16), d = crypto.randomBytes(160), c = crypto.createCipheriv('aes-128-ecb', k, null).setAutoPadding(false);
assert.deepEqual(Buffer.from(aesEcb(d, k)), Buffer.concat([c.update(d), c.final()]), 'AES-128 ECB');
const doc = m.HwpDocument.createEmpty(); doc.createBlankDocument(); doc.insertText(0, 0, 0, '자람이에게 주는 글');
const plain = doc.exportHwp();
for (const [noCopy, noPrint] of [[true, false], [false, true], [true, true]]) {
  const out = await makeDistribution(plain, 'abcde', { noCopy, noPrint }), back = new m.HwpDocument(out);
  assert.equal(hwpFlags(out).distributed, true); assert.equal(back.pageCount(), 1); assert.match(back.getTextRange(0, 0, 0, 10), /자람이에게/);
  assert.equal(await docParas(out), null); back.free();
  await assert.rejects(makeDistribution(out, 'abcde', {}), /이미 잠긴/);
}
console.log('배포용 문서 통과');
