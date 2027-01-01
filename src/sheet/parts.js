// 고치기 엔진이 다루지 않는 부품: 메모와 그림. XLSX 속의 그 부품만 고치고 나머지는 그대로 둔다. 화면(DOM)을 모른다.
import { readZip, writeZip } from '../tools/zip.js';
import { attrs, sheetFiles } from './pages.js';
import { cellName } from './model.js';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006/relationships', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DRAW = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing', ART = 'http://schemas.openxmlformats.org/drawingml/2006/main', EMU = 9525;
const no = (m = '이 파일에서는 할 수 없는 작업입니다.') => { throw Object.assign(new Error(m), { code: 'refused' }); };
const xmlText = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;

/** 바로 아래 요소들 → [{ name, a, start, end }]. from: 뿌리 안의 어디부터 볼지 */
function children(xml, from = null) {
  const out = []; let depth = from == null ? 0 : 1, open = null; TAG.lastIndex = from ?? 0;
  for (let m; (m = TAG.exec(xml));) {
    if (!m[2]) continue; if (m[1]) { depth--; if (depth === 1 && open) { out.push({ ...open, end: TAG.lastIndex }); open = null; } if (!depth) break; continue; }
    if (depth === 1) { open = { name: m[2], a: m[3], start: m.index }; if (m[4]) { out.push({ ...open, end: TAG.lastIndex }); open = null; } } if (!m[4]) depth++;
  }
  return out;
}
const dir = (p) => p.slice(0, p.lastIndexOf('/')), relsPart = (p) => `${dir(p)}/_rels/${p.slice(p.lastIndexOf('/') + 1)}.rels`;
function solve(base, to) { if (to.startsWith('/')) return to.slice(1); const out = base.split('/'); for (const x of to.split('/')) if (x === '..') out.pop(); else if (x !== '.') out.push(x); return out.join('/'); }

/** 파일을 풀어 부품을 이름으로 다룬다 */
class Package {
  static async open(bytes, name) {
    const { list } = await sheetFiles(bytes), me = new Package(); me.files = new Map((await readZip(bytes)).map((f) => [f.name, f])); me.sheet = list.find((s) => s.name === name)?.part; if (!me.files.has(me.sheet)) no();
    const xml = me.text(me.sheet); if (!/<worksheet\b/.test(xml.slice(0, 4000)) || !xml.slice(0, 4000).includes(`"${MAIN}"`)) no(); // 다른 이름 공간(엄격한 OOXML, 접두사)은 다루지 않는다
    const lock = /<sheetProtection\b([^>]*)>/.exec(xml); if (lock && /\bsheet="(1|true)"/.test(lock[1]) && /\bobjects="(1|true)"/.test(lock[1])) no('보호된 시트에는 메모와 그림을 넣거나 고칠 수 없습니다.'); return me;
  }
  #dec = new TextDecoder(); #enc = new TextEncoder();
  has(p) { return this.files.has(p); }
  text(p) { const f = this.files.get(p); return f ? this.#dec.decode(f.data) : ''; }
  put(p, data) { const old = this.files.get(p); this.files.set(p, { name: p, method: old?.method ?? 8, data: typeof data === 'string' ? this.#enc.encode(data) : data }); }
  drop(p) { this.files.delete(p); this.files.delete(relsPart(p)); const t = this.text('[Content_Types].xml'); this.put('[Content_Types].xml', t.replace(/<Override\b[^>]*\/>/g, (m) => (attrs(m).PartName === `/${p}` ? '' : m))); }
  rels(p) { return [...this.text(relsPart(p)).matchAll(/<Relationship\b([^>]*)>/g)].map((m) => { const a = attrs(m[1]); return { id: a.Id, type: a.Type?.slice(a.Type.lastIndexOf('/') + 1), part: a.TargetMode === 'External' ? null : solve(dir(p), a.Target || '') }; }); }
  link(p, type, part) {
    const at = relsPart(p), t = this.text(at) || `${HEAD}<Relationships xmlns="${PKG}"></Relationships>`, ids = new Set(this.rels(p).map((r) => r.id)); let n = 1; while (ids.has(`rId${n}`)) n++;
    const up = `<Relationship Id="rId${n}" Type="${REL}/${type}" Target="/${part}"/>`, made = /<Relationships\b[^>]*\/>/.test(t) ? t.replace(/<Relationships\b([^>]*)\/>/, (_, a) => `<Relationships${a}>${up}</Relationships>`) : t.replace('</Relationships>', () => `${up}</Relationships>`); if (made === t) no(); this.put(at, made); return `rId${n}`;
  }
  unlink(p, id) { const at = relsPart(p); this.put(at, this.text(at).replace(/<Relationship\b[^>]*?(?:\/>|>\s*<\/Relationship>)/g, (m) => (attrs(m).Id === id ? '' : m))); }
  type(kind, key, type) {
    const at = '[Content_Types].xml', t = this.text(at), name = kind === 'Default' ? 'Extension' : 'PartName', all = [...t.matchAll(new RegExp(`<${kind}\\b([^>]*)>`, 'g'))]; if (all.some((m) => attrs(m[1])[name]?.toLowerCase() === key.toLowerCase())) return;
    const one = `<${kind} ${name}="${key}" ContentType="${type}"/>`, made = kind === 'Default' ? t.replace(/<Types\b[^>]*>/, (m) => m + one) : t.replace('</Types>', () => one + '</Types>'); if (made === t) no(); this.put(at, made);
  }
  free(make) { const all = new Set([...this.files.keys()].map((n) => n.toLowerCase())); let n = 1; while (all.has(make(n).toLowerCase())) n++; return make(n); }
  /** 시트에 <drawing>·<legacyDrawing>을 정해진 차례에 넣는다 */
  hang(tag, id) {
    const xml = this.text(this.sheet), after = ['legacyDrawingHF', 'drawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems', 'tableParts', 'extLst']; if (tag === 'drawing') after.unshift('legacyDrawing');
    const data = /<sheetData\s*\/>|<\/sheetData>/.exec(xml); if (!data) no(); const next = children(xml, data.index + data[0].length).find((c) => after.includes(c.name)), at = next?.start ?? xml.lastIndexOf('</worksheet>');
    const known = /<worksheet\b[^>]*\bxmlns:r="/.test(xml); this.put(this.sheet, `${xml.slice(0, at)}<${tag}${known ? '' : ` xmlns:r="${REL}"`} r:id="${id}"/>${xml.slice(at)}`);
  }
  unhang(tag) { const xml = this.text(this.sheet); this.put(this.sheet, xml.replace(new RegExp(`<${tag}\\b[^>]*?(?:/>|>\\s*</${tag}>)`), '')); }
  done() { return writeZip([...this.files.values()]); }
}

// ---- 메모 ----
const NOTE = (id, r, c, lines, z) => `<v:shape id="_x0000_s${id}" type="#_x0000_t202" style="position:absolute;margin-left:60pt;margin-top:2pt;width:108pt;height:${Math.min(300, 12 + lines * 13)}pt;z-index:${z};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${c + 1}, 15, ${Math.max(0, r - 1)}, 10, ${c + 3}, 15, ${Math.max(0, r - 1) + Math.max(4, lines)}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${r}</x:Row><x:Column>${c}</x:Column></x:ClientData></v:shape>`;
const KIND = '<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>';
const wrapLines = (t) => t.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil([...l].reduce((w, ch) => w + (ch > '\u1100' ? 2 : 1), 0) / 22)), 0) + 1;
/** 한 칸의 메모를 넣거나 바꾸거나(text) 지운다(null) → 새 XLSX 바이트 | null(바뀐 것이 없음) */
export async function setNote(bytes, name, r, c, text) {
  const z = await Package.open(bytes, name), rels = z.rels(z.sheet), ref = cellName(r, c), body = text == null ? null : text.replace(/\r\n?/g, '\n').slice(0, 32000);
  for (const t of rels.filter((x) => x.type === 'threadedComment')) if (new RegExp(`\\bref="${ref}"`).test(z.text(t.part))) no('답글을 다는 대화 메모는 고치거나 지울 수 없습니다.');
  let part = rels.find((x) => x.type === 'comments')?.part, vml = rels.find((x) => x.type === 'vmlDrawing' && new RegExp(`<legacyDrawing\\b[^>]*:id="${x.id}"`).test(z.text(z.sheet)))?.part;
  if (!part) {
    if (body == null) return null; part = z.free((n) => `xl/comments${n}.xml`); z.put(part, `${HEAD}<comments xmlns="${MAIN}"><authors><author></author></authors><commentList></commentList></comments>`);
    z.type('Override', `/${part}`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml'); z.link(z.sheet, 'comments', part);
  }
  let xml = z.text(part).replace(/<commentList\s*\/>/, '<commentList></commentList>'); if (!/<comments\b/.test(xml) || !xml.includes('</commentList>')) no();
  const inner = body == null ? '' : `<text><r><rPr><sz val="9"/><color indexed="81"/><rFont val="맑은 고딕"/><family val="3"/><charset val="129"/></rPr><t xml:space="preserve">${xmlText(body)}</t></r></text>`;
  let found = false; xml = xml.replace(/<comment\b([^>]*)>[\s\S]*?<\/comment>/g, (m, a) => { if (attrs(a).ref !== ref) return m; found = true; return body == null ? '' : `<comment${a}>${inner}</comment>`; });
  if (!found) {
    if (body == null) return null; if (!/<author\b/.test(xml)) xml = xml.replace(/<authors\s*\/>|<authors>\s*<\/authors>/, '<authors><author></author></authors>'); if (!/<author\b/.test(xml)) no();
    const names = [...xml.matchAll(/<author\s*\/>|<author\b[^>]*>([\s\S]*?)<\/author>/g)]; let who = names.findIndex((m) => !m[1]); if (who < 0) { who = names.length; xml = xml.replace('</authors>', '<author></author></authors>'); }
    xml = xml.replace('</commentList>', () => `<comment ref="${ref}" authorId="${who}" shapeId="0">${inner}</comment></commentList>`);
  }
  z.put(part, xml);
  // 메모 상자의 모양은 옛 형식(VML)에 따로 적힌다
  if (body != null && !found) {
    if (!vml) {
      let data = 0; for (const n of z.files.keys()) if (/\.vml$/i.test(n)) for (const m of z.text(n).matchAll(/<o:idmap\b[^>]*\bdata="([\d,]+)"/g)) data = Math.max(data, ...m[1].split(',').map(Number)); data++;
      vml = z.free((n) => `xl/drawings/vmlDrawing${n}.vml`); z.put(vml, `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${data}"/></o:shapelayout></xml>`);
      z.type('Default', 'vml', 'application/vnd.openxmlformats-officedocument.vmlDrawing'); z.hang('legacyDrawing', z.link(z.sheet, 'vmlDrawing', vml));
    }
    let v = z.text(vml); const end = v.lastIndexOf('</xml>'); if (end < 0) no(); const data = Number(/<o:idmap\b[^>]*\bdata="(\d+)/.exec(v)?.[1] || 1), ids = [...v.matchAll(/_x0000_s(\d+)/g)].map((m) => Number(m[1])), id = Math.max(data * 1024, ...ids) + 1;
    z.put(vml, `${v.slice(0, end)}${v.includes('_x0000_t202"') ? '' : KIND}${NOTE(id, r, c, wrapLines(body), ids.length + 1)}</xml>`);
  } else if (body == null && vml) {
    const v = z.text(vml).replace(/<v:shape\b[\s\S]*?<\/v:shape>/g, (m) => (/ObjectType="Note"/.test(m) && Number(/<x:Row>\s*(\d+)/.exec(m)?.[1]) === r && Number(/<x:Column>\s*(\d+)/.exec(m)?.[1]) === c ? '' : m)); z.put(vml, v);
    if (!/<comment\b/.test(xml)) { // 마지막 메모를 지웠으면 부품도 없앤다. 단추 같은 다른 개체가 있으면 모양 부품은 남긴다
      z.unlink(z.sheet, rels.find((x) => x.part === part).id); z.drop(part); if (!/<v:(?:shape|rect|oval|line|group|roundrect)\b/.test(v)) { z.unlink(z.sheet, rels.find((x) => x.part === vml).id); z.unhang('legacyDrawing'); z.drop(vml); }
    }
  }
  return z.done();
}

// ---- 그림 ----
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/gif': 'gif' };
/** at: { r, c, x, y(칸 안의 px), w, h(px) } */
const from = (P, o) => `<${P}from><${P}col>${o.c}</${P}col><${P}colOff>${Math.round(o.x * EMU)}</${P}colOff><${P}row>${o.r}</${P}row><${P}rowOff>${Math.round(o.y * EMU)}</${P}rowOff></${P}from><${P}ext cx="${Math.round(o.w * EMU)}" cy="${Math.round(o.h * EMU)}"/>`;
const prefix = (xml) => { const m = /<((?:\w+:)?)wsDr\b([^>]*)>/.exec(xml); if (!m || !m[2].includes(`xmlns${m[1] ? `:${m[1].slice(0, -1)}` : ''}="${DRAW}"`)) no(); return m[1]; };
/** image: { bytes, type, name } */
export async function addPicture(bytes, name, at, image) {
  const z = await Package.open(bytes, name), ext = EXT[image.type]; if (!ext) no('PNG, JPG, GIF 그림만 넣을 수 있습니다.');
  let part = z.rels(z.sheet).find((x) => x.type === 'drawing' && new RegExp(`<drawing\\b[^>]*:id="${x.id}"`).test(z.text(z.sheet)))?.part;
  if (!part) {
    part = z.free((n) => `xl/drawings/drawing${n}.xml`); z.put(part, `${HEAD}<xdr:wsDr xmlns:xdr="${DRAW}" xmlns:a="${ART}"></xdr:wsDr>`); z.type('Override', `/${part}`, 'application/vnd.openxmlformats-officedocument.drawing+xml'); z.hang('drawing', z.link(z.sheet, 'drawing', part));
  }
  let xml = z.text(part); const P = prefix(xml); xml = xml.replace(new RegExp(`<${P}wsDr\\b([^>]*)/>`), (_, a) => `<${P}wsDr${a}></${P}wsDr>`); const end = xml.lastIndexOf(`</${P}wsDr>`); if (end < 0) no();
  const media = z.free((n) => `xl/media/image${n}.${ext}`); z.files.set(media, { name: media, method: 0, data: image.bytes }); z.type('Default', ext, image.type);
  const rid = z.link(part, 'image', media), id = Math.max(1, ...[...xml.matchAll(/cNvPr\b[^>]*?\bid="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  z.put(part, `${xml.slice(0, end)}<${P}oneCellAnchor xmlns:a="${ART}" xmlns:r="${REL}">${from(P, at)}<${P}pic><${P}nvPicPr><${P}cNvPr id="${id}" name="그림 ${id - 1}"/><${P}cNvPicPr><a:picLocks noChangeAspect="1"/></${P}cNvPicPr></${P}nvPicPr><${P}blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></${P}blipFill><${P}spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(at.w * EMU)}" cy="${Math.round(at.h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></${P}spPr></${P}pic><${P}clientData/></${P}oneCellAnchor>${xml.slice(end)}`);
  return z.done();
}
/** 그림 하나를 옮기거나 크기를 바꾸고(at), 지운다(null). which: 보기 엔진이 준 그 그림의 { from: [줄, 칸], fromOff: [가로, 세로 EMU], nth: 같은 자리에서 몇째인지 } */
export async function changePicture(bytes, name, which, at) {
  const z = await Package.open(bytes, name), part = z.rels(z.sheet).find((x) => x.type === 'drawing')?.part; if (!z.has(part)) no(); let xml = z.text(part); const P = prefix(xml), num = (s, n) => Number(new RegExp(`<${P}${n}>\\s*(-?\\d+)`).exec(s)?.[1] || 0);
  const same = children(xml).filter((a) => a.name === `${P}twoCellAnchor` || a.name === `${P}oneCellAnchor`).map((a) => ({ ...a, s: xml.slice(a.start, a.end) })).filter(({ s }) => { const f = new RegExp(`<${P}from>[\\s\\S]*?</${P}from>`).exec(s)?.[0] || ''; return children(s).some((k) => k.name === `${P}pic`) && num(f, 'row') === which.from[0] && num(f, 'col') === which.from[1] && num(f, 'colOff') === (which.fromOff?.[0] || 0) && num(f, 'rowOff') === (which.fromOff?.[1] || 0); });
  const a = same[which.nth || 0]; if (!a) no('이 그림은 여기서 고칠 수 없습니다.');
  if (at) {
    const rest = children(a.s).filter((k) => ![`${P}from`, `${P}to`, `${P}ext`].includes(k.name)).map((k) => a.s.slice(k.start, k.end)).join('').replace(/(<a:xfrm\b[^>]*>\s*<a:off\b[^>]*\/>\s*)<a:ext\b[^>]*\/>/, (_, x) => `${x}<a:ext cx="${Math.round(at.w * EMU)}" cy="${Math.round(at.h * EMU)}"/>`), spaces = (a.a.match(/\sxmlns:\w+="[^"]*"/g) || []).join('');
    z.put(part, `${xml.slice(0, a.start)}<${P}oneCellAnchor${spaces}>${from(P, at)}${rest}</${P}oneCellAnchor>${xml.slice(a.end)}`); return z.done();
  }
  xml = xml.slice(0, a.start) + xml.slice(a.end); z.put(part, xml);
  for (const m of a.s.matchAll(/\br:(?:embed|link|id)="([^"]+)"/g)) { // 이 그림만 쓰던 그림 파일도 지운다
    if (xml.includes(`"${m[1]}"`)) continue; const media = z.rels(part).find((x) => x.id === m[1])?.part; z.unlink(part, m[1]);
    if (media && ![...z.files.keys()].some((n) => /\.rels$/.test(n) && z.rels(n.replace('_rels/', '').replace(/\.rels$/, '')).some((x) => x.part === media))) z.files.delete(media);
  }
  return z.done();
}
