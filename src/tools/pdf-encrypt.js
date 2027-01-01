// PDF 암호 걸기 — 표준 보안 처리기 AES-256 (PDF 2.0, ISO 32000-2 V5·R6).
// 브라우저·Node의 WebCrypto(SHA-256/384/512, AES-CBC)만 쓴다. 문서는 pdf-lib로 읽어 모든 글자열·스트림을
// 파일 키로 AES-256-CBC 암호화한 뒤(앞에 무작위 IV 16바이트), Encrypt 사전과 파일 ID를 붙여 저장한다.
import { PDFDocument, PDFName, PDFNumber, PDFDict, PDFArray, PDFString, PDFHexString, PDFRawStream, PDFStream, PDFRef } from 'pdf-lib';

const subtle = () => globalThis.crypto.subtle;
const rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const cat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

async function aesCbc(keyBytes, iv, data) {
  const key = await subtle().importKey('raw', keyBytes, { name: 'AES-CBC' }, false, ['encrypt']);
  return new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv }, key, data));
}
// 채움 없는 CBC: WebCrypto는 늘 PKCS#7 채움 블록을 붙이므로 16바이트 배수 입력이면 마지막 블록을 버린다.
async function aesCbcNoPad(keyBytes, iv, data) {
  const out = await aesCbc(keyBytes, iv, data);
  return out.subarray(0, data.length);
}
const sha = async (alg, data) => new Uint8Array(await subtle().digest(alg, data));

/** 암호 문자열 → UTF-8(NFKC), 127바이트까지 (R6의 SASLprep을 간단히 따른다) */
export function passwordBytes(pw) {
  return new TextEncoder().encode(String(pw || '').normalize('NFKC')).subarray(0, 127);
}

/** ISO 32000-2 알고리즘 2.B (R6 해시) */
export async function hashR6(pw, salt, udata = new Uint8Array(0)) {
  let k = await sha('SHA-256', cat(pw, salt, udata));
  for (let i = 0; ; i++) {
    const unit = cat(pw, k, udata);
    const k1 = new Uint8Array(unit.length * 64);
    for (let r = 0; r < 64; r++) k1.set(unit, r * unit.length);
    const e = await aesCbcNoPad(k.subarray(0, 16), k.subarray(16, 32), k1);
    let mod = 0;
    for (let j = 0; j < 16; j++) mod += e[j];
    mod %= 3;
    k = await sha(mod === 0 ? 'SHA-256' : mod === 1 ? 'SHA-384' : 'SHA-512', e);
    if (i >= 63 && e[e.length - 1] <= i + 1 - 32) break;
  }
  return k.subarray(0, 32);
}

/**
 * 권한 비트(P). 기본은 모두 허용. 막을 것을 false로.
 * 3: 인쇄, 4: 내용 고치기, 5: 복사, 6: 메모·양식, 9: 양식 채우기, 10: 접근성 추출, 11: 쪽 조립, 12: 고품질 인쇄
 */
export function permissionBits({ print = true, copy = true, edit = true } = {}) {
  const bit = (n) => 1 << (n - 1);
  let p = 0xfffffffc; // 모두 허용(1·2번 비트는 0)
  if (!print) p &= ~(bit(3) | bit(12));
  if (!copy) p &= ~bit(5);
  if (!edit) p &= ~(bit(4) | bit(6) | bit(9) | bit(11));
  return p | 0;
}

/** Encrypt 사전 값과 파일 키를 만든다 */
export async function makeSecurity(userPw, ownerPw, p) {
  const fek = rand(32);
  const upw = passwordBytes(userPw);
  const opw = passwordBytes(ownerPw);
  const uvs = rand(8), uks = rand(8), ovs = rand(8), oks = rand(8);
  const U = cat(await hashR6(upw, uvs), uvs, uks);
  const UE = await aesCbcNoPad(await hashR6(upw, uks), new Uint8Array(16), fek);
  const O = cat(await hashR6(opw, ovs, U), ovs, oks);
  const OE = await aesCbcNoPad(await hashR6(opw, oks, U), new Uint8Array(16), fek);
  const perms = new Uint8Array(16);
  new DataView(perms.buffer).setInt32(0, p, true);
  perms.set([0xff, 0xff, 0xff, 0xff], 4);
  perms.set([0x54, 0x61, 0x64, 0x62], 8); // 'T'(메타데이터도 암호화) 'adb'
  perms.set(rand(4), 12);
  const Perms = await aesCbcNoPad(fek, new Uint8Array(16), perms); // 한 블록 ECB = IV 0인 CBC
  return { fek, U, UE, O, OE, Perms, P: p };
}

async function encryptBytes(fek, data) {
  const iv = rand(16);
  return cat(iv, await aesCbc(fek, iv, data));
}

/**
 * pdf 바이트에 암호를 건다. userPw: 열 때 묻는 암호(필수). ownerPw: 권한 암호(없으면 무작위).
 * perms: { print, copy, edit } 막을 것만 false.
 */
export async function encryptPdf(bytes, { userPw, ownerPw = null, perms = {} } = {}) {
  if (!userPw) throw new Error('암호를 넣으십시오.');
  const doc = await PDFDocument.load(bytes, { parseSpeed: 1500, updateMetadata: false });
  const ctx = doc.context;
  if (ctx.trailerInfo.Encrypt) throw new Error('이미 암호가 걸린 PDF입니다.');
  const owner = ownerPw || Array.from(rand(24), (b) => b.toString(16).padStart(2, '0')).join('');
  const sec = await makeSecurity(userPw, owner, permissionBits(perms));

  const encString = async (s) => PDFHexString.of(hex(await encryptBytes(sec.fek, s.asBytes())));
  const walk = async (obj) => {
    if (obj instanceof PDFString || obj instanceof PDFHexString) return encString(obj);
    if (obj instanceof PDFArray) {
      for (let i = 0; i < obj.size(); i++) {
        const v = obj.get(i);
        const nv = await walk(v);
        if (nv !== v) obj.set(i, nv);
      }
      return obj;
    }
    if (obj instanceof PDFDict) {
      for (const [k, v] of obj.entries()) {
        const nv = await walk(v);
        if (nv !== v) obj.set(k, nv);
      }
      return obj;
    }
    return obj;
  };

  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream) {
      const type = obj.dict.get(PDFName.of('Type'));
      if (type === PDFName.of('XRef') || type === PDFName.of('ObjStm')) { ctx.delete(ref); continue; }
      const raw = obj instanceof PDFRawStream ? obj.contents : obj.getContents();
      if (!(obj instanceof PDFRawStream)) obj.updateDict?.();
      await walk(obj.dict);
      const enc = await encryptBytes(sec.fek, raw);
      obj.dict.set(PDFName.of('Length'), PDFNumber.of(enc.length));
      ctx.assign(ref, PDFRawStream.of(obj.dict, enc));
    } else {
      const nv = await walk(obj);
      if (nv !== obj) ctx.assign(ref, nv);
    }
  }

  const encDict = ctx.obj({
    Filter: 'Standard', V: 5, R: 6, Length: 256, P: sec.P,
    StmF: 'StdCF', StrF: 'StdCF', EncryptMetadata: true,
  });
  encDict.set(PDFName.of('CF'), ctx.obj({ StdCF: { AuthEvent: 'DocOpen', CFM: 'AESV3', Length: 32 } }));
  for (const [k, v] of [['O', sec.O], ['U', sec.U], ['OE', sec.OE], ['UE', sec.UE], ['Perms', sec.Perms]]) encDict.set(PDFName.of(k), PDFHexString.of(hex(v)));
  ctx.trailerInfo.Encrypt = ctx.register(encDict);
  const id = PDFHexString.of(hex(rand(16)));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
  return doc.save({ objectsPerTick: 1500, useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
}

function hex(b) { let s = ''; for (const x of b) s += x.toString(16).padStart(2, '0'); return s; }
export { PDFRef };
