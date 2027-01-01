// 표시를 표준 PDF 주석으로 적고, 우리가 적은 주석을 다시 읽는다. 다른 PDF 프로그램에서도 보이고 지워진다.
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFArray, PDFDict, PDFRawStream, PDFStream, decodePDFRawStream, pushGraphicsState, popGraphicsState, drawObject } from 'pdf-lib';
import { NOTE, LINE, ASC, SHAPES, SHAPE_W, checkMark, frame, lines, localBox, pageBox, smooth, textLine } from './marks.js';

const KEY = PDFName.of('ODMark'), IMG = PDFName.of('ODImage');
const n = (v) => String(Math.round(v * 1000) / 1000), ns = (...a) => a.map(n).join(' ');
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** 표시를 그리는 PDF 명령. res: 쓸 자원을 모으는 곳 */
function paint(m, res, env) {
  const c = ns(...rgb(m.color)), out = ['q', `${c} rg ${c} RG 1 J 1 j`];
  if ((m.op ?? 1) < 1 || m.type === 'hl') { res.gs = { Type: 'ExtGState', ca: m.op ?? 1, CA: m.op ?? 1, ...(m.type === 'hl' ? { BM: 'Multiply' } : {}) }; out.push('/G0 gs'); }
  if (m.type === 'hl') for (const q of m.quads) out.push(`${ns(q[0], q[1])} m ${ns(q[2], q[3])} l ${ns(q[6], q[7])} l ${ns(q[4], q[5])} l h f`);
  else if (m.quads) for (const q of m.quads) { const l = textLine(m.type, q); out.push(`0 J ${n(l.w)} w ${ns(l.line[0], l.line[1])} m ${ns(l.line[2], l.line[3])} l S`); }
  else if (m.type === 'ink') { out.push(`${n(m.w)} w`); for (const p of m.paths) { const s = smooth(p); out.push(`${ns(...s.move)} m`, ...s.curves.map((k) => `${ns(...k)} c`), 'S'); } }
  else if (m.type === 'note') out.push(`${ns(NOTE / 18, 0, 0, NOTE / 18, m.x, m.y - NOTE)} cm 5 4 m 5 .5 l 9 4 l f 1 4 16 13 re f .2 .255 .333 RG 1 w 1 4 16 13 re S 4 13 m 14 13 l 4 10.5 m 14 10.5 l 4 8 m 14 8 l S`);
  else {
    out.push(`${ns(...frame(m))} cm`);
    if (m.type === 'shape') out.push(`${ns(m.size, 0, 0, m.size, 0, 0)} cm ${n(SHAPE_W)} w`, ...SHAPES[m.shape].map(([k, ...a]) => `${ns(...a)} ${k}`), 'S');
    if (m.type === 'img') { const b = localBox(m); res.image = env.images.get(m.img); out.push(`${ns(m.w, 0, 0, m.h, b[0], b[1])} cm /I0 Do`); }
    if (m.type === 'text' && env.images.has(m)) { const im = env.images.get(m), b = im.box; res.image = im; out.push(`${ns(b[2] - b[0], 0, 0, b[3] - b[1], b[0], b[1])} cm /I0 Do`); }
    else if (m.type === 'text') { const ls = lines(m), h = ls.length * LINE * m.size; res.font = env.font; ls.forEach((l, i) => { if (l) out.push(`BT /F0 ${n(m.size)} Tf ${ns(m.angle != null ? -env.width(l, m.size) / 2 : 0, (m.angle != null ? h / 2 : 0) - (ASC + i * LINE) * m.size)} Td ${env.font.encodeText(l)} Tj ET`); }); }
  }
  out.push('Q');
  return out.join('\n');
}
function form(doc, m, env, box) {
  const res = {}, body = paint(m, res, env), ctx = doc.context, r = {};
  if (res.gs) r.ExtGState = { G0: res.gs };
  if (res.font) r.Font = { F0: res.font.ref };
  if (res.image) r.XObject = { I0: res.image.ref };
  return ctx.register(ctx.flateStream(body, { Type: 'XObject', Subtype: 'Form', BBox: box, Resources: r, ...(m.type === 'hl' ? { Group: { S: 'Transparency' } } : {}) }));
}
const SUB = { hl: 'Highlight', ul: 'Underline', st: 'StrikeOut', note: 'Text', ink: 'Ink', text: 'FreeText', shape: 'Stamp', img: 'Stamp' };

/** 한 쪽에 표시들을 적는다. env: { images: Map(이름 → { ref, raw }), font, width } */
export function writeMarks(doc, page, marks, env) {
  const box0 = (m) => (env.images.get(m)?.box ? pageBox({ ...m, type: 'img', w: env.images.get(m).box[2] - env.images.get(m).box[0], h: env.images.get(m).box[3] - env.images.get(m).box[1] }) : pageBox(m, env.width));
  const ctx = doc.context, date = PDFString.fromDate(new Date());
  for (const m of marks) {
    const box = box0(m).map((v, i) => v + (i < 2 ? -1 : 1)), ap = form(doc, m, env, box);
    if (m.bake) { const name = page.node.newXObject('OD', ap); page.pushOperators(pushGraphicsState(), drawObject(name), popGraphicsState()); continue; }
    const { img, bake, from, id, ...plain } = m;
    const d = ctx.obj({ Type: 'Annot', Subtype: SUB[m.type], Rect: box, F: 4, C: rgb(m.color), CA: m.op ?? 1, AP: { N: ap }, P: page.ref });
    d.set(PDFName.of('M'), date); d.set(PDFName.of('NM'), PDFString.of(`openduru-${Math.random().toString(36).slice(2, 12)}`));
    if (m.text) d.set(PDFName.of('Contents'), PDFHexString.fromText(m.text));
    if (m.quads) d.set(PDFName.of('QuadPoints'), ctx.obj(m.quads.flat()));
    if (m.type === 'ink') { d.set(PDFName.of('InkList'), ctx.obj(m.paths)); d.set(PDFName.of('BS'), ctx.obj({ W: m.w })); }
    if (m.type === 'note') d.set(PDFName.of('Name'), PDFName.of('Note'));
    if (m.type === 'text') d.set(PDFName.of('DA'), PDFString.of(`/Helv ${n(m.size)} Tf ${ns(...rgb(m.color))} rg`));
    d.set(KEY, PDFHexString.fromText(JSON.stringify(plain)));
    if (img) d.set(IMG, env.images.get(img).raw);
    page.node.addAnnot(ctx.register(d));
  }
}

/** 스캔에서 읽은 글을 보이지 않는 글로 넣는다(다른 프로그램에서도 찾고 복사할 수 있다). list: text.js의 글 조각 */
export function writeHidden(doc, page, list, font, known) {
  const out = ['BT 3 Tr'];
  for (const p of list) {
    const s = [...p.s].map((c) => (known.has(c.codePointAt(0)) ? c : ' ')).join(''), w = font.widthOfTextAtSize(s, p.size); if (!s.trim() || !w) continue;
    out.push(`/F0 ${n(p.size)} Tf ${n(Math.max(1, Math.min(1000, (p.w / w) * 100)))} Tz ${ns(p.ux, p.uy, p.vx, p.vy, p.x, p.y)} Tm ${font.encodeText(s)} Tj`);
  }
  out.push('ET');
  const { x, y, width, height } = page.getMediaBox(), ctx = doc.context, name = page.node.newXObject('ODText', ctx.register(ctx.flateStream(out.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: [x, y, x + width, y + height], Resources: { Font: { F0: font.ref } } })));
  page.pushOperators(pushGraphicsState(), drawObject(name), popGraphicsState());
}

/** 그림(PNG 바이트)을 문서에 넣는다 → { ref, raw }. raw는 다시 고칠 때 쓸 원본 */
export async function embedPng(doc, bytes, keep = true) {
  const im = await doc.embedPng(bytes); await im.embed();
  return { ref: im.ref, raw: keep ? doc.context.register(doc.context.stream(bytes)) : null };
}

/**
 * 우리가 적은 주석을 떼어 표시로 되돌린다.
 * → null(하나도 없음) 또는 { bytes: 뗀 PDF, pages: [[표시…]…], images: Map(이름 → PNG 바이트) }
 */
export async function takeMarks(bytes, tag = 'i') {
  let doc; try { doc = await PDFDocument.load(bytes, { parseSpeed: 1500, updateMetadata: false }); } catch { return null; }
  const pages = [], images = new Map(); let found = 0;
  for (const page of doc.getPages()) {
    const list = []; pages.push(list);
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray); if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const d = annots.lookup(i); if (!(d instanceof PDFDict)) continue;
      const raw = d.lookup(KEY); if (!(raw instanceof PDFHexString || raw instanceof PDFString)) continue;
      let m = null; try { m = checkMark(JSON.parse(raw.decodeText())); } catch { /* 우리 것이 아니다 */ }
      if (!m) continue;
      if (m.type === 'img') {
        const s = d.lookup(IMG); if (!(s instanceof PDFStream)) continue;
        const data = s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
        if (data[0] !== 0x89 || data[1] !== 0x50) continue;
        m.img = `${tag}${images.size}`; images.set(m.img, new Uint8Array(data));
      }
      list.push(m); found++; annots.remove(i--);
    }
  }
  return found ? { bytes: await doc.save({ objectsPerTick: 1500, updateFieldAppearances: false }), pages, images } : null;
}
