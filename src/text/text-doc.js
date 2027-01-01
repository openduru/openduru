// 텍스트 파일 하나: 문자 코드와 줄 끝을 기억했다가 저장할 때 그대로 되돌린다. 화면(DOM)을 모른다.
import { decode, guessCode } from '../convert/data/read-data.js';
import { extOf } from '../formats.js';
import { History } from './history.js';

let table = null;
/** 완성형(윈도우 확장 포함)으로 쓴다. 없는 글자가 있으면 null */
export function toKs(text) {
  if (!table) {
    table = new Map(); const dec = new TextDecoder('euc-kr');
    for (let a = 0x81; a < 0xff; a++) for (let b = 0x41; b < 0xff; b++) { const c = dec.decode(new Uint8Array([a, b])); if (c.length === 1 && c !== '\ufffd' && !table.has(c)) table.set(c, (a << 8) | b); }
  }
  const out = new Uint8Array(text.length * 2); let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i); if (c < 0x80) { out[n++] = c; continue; }
    const v = table.get(text[i]); if (v == null) return null;
    out[n++] = v >> 8; out[n++] = v & 255;
  }
  return out.slice(0, n);
}
const utf16 = (text, big) => { const out = new Uint8Array(text.length * 2), v = new DataView(out.buffer); for (let i = 0; i < text.length; i++) v.setUint16(i * 2, text.charCodeAt(i), !big); return out; };
const join = (head, body) => { const out = new Uint8Array(head.length + body.length); out.set(head); out.set(body, head.length); return out; };
const MARKS = { 'utf-8': [0xef, 0xbb, 0xbf], 'utf-16le': [0xff, 0xfe], 'utf-16be': [0xfe, 0xff] };

/** 바이트 → { text(줄 끝은 \n), code, bom, eol } */
export function readText(bytes, code = guessCode(bytes)) {
  const raw = decode(bytes, code), crlf = (raw.match(/\r\n/g) || []).length, cr = (raw.match(/\r(?!\n)/g) || []).length, lf = (raw.match(/\n/g) || []).length - crlf;
  const eol = crlf && crlf >= lf && crlf >= cr ? '\r\n' : cr > lf ? '\r' : lf ? '\n' : '\r\n';
  return { text: raw.replace(/\r\n?/g, '\n'), code, bom: !!MARKS[code] && MARKS[code].every((v, i) => bytes[i] === v), eol };
}
/** → { bytes, code }. 그 문자 코드로 적을 수 없는 글자가 있으면 UTF-8로 쓴다 */
export function writeText({ text, code, bom, eol }) {
  const t = eol === '\n' ? text : text.replace(/\n/g, eol), head = bom ? MARKS[code] || [] : [];
  if (code === 'utf-16le' || code === 'utf-16be') return { bytes: join(head, utf16(t, code === 'utf-16be')), code };
  const ks = code === 'euc-kr' ? toKs(t) : null; if (ks) return { bytes: ks, code };
  return { bytes: join(code === 'utf-8' ? head : [], new TextEncoder().encode(t)), code: 'utf-8' };
}

/** 저장을 맡는 것(main.js의 tab.adapter). 글은 hist.text에 있다 */
export class TextDoc {
  constructor(bytes, name) { Object.assign(this, { name, edits: 0, forced: false, bytes, wrote: null, busy: false }); this.load(readText(bytes)); }
  load({ text, code, bom, eol }) { Object.assign(this, { code, bom, eol, hist: new History(text) }); }
  get text() { return this.hist.text; }
  /** 되돌려서 저장한 때와 같아지면 고치지 않은 것이다 */
  get dirty() { return this.forced || this.hist.changed; }
  set dirty(v) { this.forced = !!v; if (!v) this.hist.saved(); }
  /** 다른 문자 코드로 다시 읽는다(고치기 전에만) */
  again(code) { this.load(readText(this.bytes, code)); }
  change(text, was, now) { if (!this.hist.push(text, was, now)) return false; this.edits++; return true; }
  undo() { const s = this.hist.undo(); if (s) this.edits++; return s; }
  redo() { const s = this.hist.redo(); if (s) this.edits++; return s; }
  pageCount() { return 1; }
  defaultExt() { return extOf(this.name); }
  saveFormats() { return ['txt', 'md', 'markdown'].map((ext) => ({ ext })); }
  export() { const r = writeText(this); this.wrote = r.code; return r.bytes; }
  /** 저장한 뒤: 문자 코드가 바뀌었으면 그 까닭 */
  saved() { const was = this.code; this.bytes = writeText(this).bytes; if (!this.wrote || this.wrote === was) return ''; this.code = this.wrote; this.bom = false; return '원래 문자 코드에 없는 글자가 있어 UTF-8로 저장했습니다.'; }
  verifyExport(bytes) { return readText(bytes, this.wrote).text === this.text ? { ok: true } : { ok: false, reason: '일부 글자가 달라집니다' }; }
  dispose() { this.bytes = null; this.hist = new History(''); }
}
