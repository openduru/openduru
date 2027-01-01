// 완전히 가리기: 검은 네모를 덮기만 하지 않고 그 자리의 글자·그림·선을 파일에서 없앤다.
// 없앨 수 있는지 확실하지 않은 쪽은 쪽 전체를 그림으로 바꾼다. 저장하기 전에 다시 읽어 남은 것이 없는지 확인한다(check).
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFStream, PDFString } from 'pdf-lib';
import { Unsure, appendTo, copyDict, sweep, textOf, walkPage } from './content.js';

const N = (k) => PDFName.of(k), n2 = (v) => String(+v.toFixed(2));
const rectOf = (q) => [Math.min(q[0], q[2], q[4], q[6]), Math.min(q[1], q[3], q[5], q[7]), Math.max(q[0], q[2], q[4], q[6]), Math.max(q[1], q[3], q[5], q[7])];
const meet = (a, b, d = 0) => a[0] < b[2] - d && a[2] > b[0] + d && a[1] < b[3] - d && a[3] > b[1] + d, inside = (a, b, d = 0.5) => a[0] >= b[0] - d && a[1] >= b[1] - d && a[2] <= b[2] + d && a[3] <= b[3] + d;
/** 글자의 몸통(위아래·양옆의 여백을 뺀 가운데)이 네모에 닿는가. 바로 윗줄·아랫줄은 건드리지 않는다 */
export function glyphHit(g, rects) {
  const at = (x, y) => [g.m[0] * x + g.m[2] * y + g.m[4], g.m[1] * x + g.m[3] * y + g.m[5]], w = g.w, p = [at(w * 0.15, 0.05), at(w * 0.85, 0.05), at(w * 0.15, 0.62), at(w * 0.85, 0.62)];
  const b = [Math.min(...p.map((v) => v[0])), Math.min(...p.map((v) => v[1])), Math.max(...p.map((v) => v[0])), Math.max(...p.map((v) => v[1]))]; return rects.some((r) => meet(b, r));
}
const squash = (s) => s.normalize('NFKC').replace(/[\s\u0000-\u001f\u00a0]/g, '');

/**
 * doc: pdf-lib 문서, spots: Map(쪽 번호 → 네모(4점) 목록), raster(쪽 번호) → { bytes, jpg }(가린 모습의 그림), font() → 글꼴 바이트
 * → { words: 없앤 글, images: 그림으로 바꾼 쪽, places: 책갈피·정보에서 지운 수, again: 다른 쪽에 남은 같은 글의 쪽 번호 }
 */
export async function redact(doc, spots, { raster, font }) {
  const pages = doc.getPages(), gone = new Set(), words = [], parts = [], images = [];
  for (const [i, quads] of spots) {
    const page = pages[i], rects = quads.map(rectOf), runs = []; let left = [], last = -2, picture = false;
    const glyph = (g) => { const hit = glyphHit(g, rects); if (hit) { if (g.n !== last + 1) runs.push(''); runs[runs.length - 1] += g.u || ''; last = g.n; } else left.push(g); return hit; };
    const part = (b) => rects.some((r) => meet(b, r, 0.5));
    try {
      const w = walkPage(doc, page, {
        glyph,
        image: (o) => { if (!part(o.box)) return false; if (rects.some((r) => inside(o.box, r))) return true; throw new Unsure('그림의 일부'); },
        path: (p) => { if (!part(p.box)) return false; if (rects.some((r) => inside(p.box, r))) return true; if (p.segs > 60 || (p.fill ? p.st.fill : p.st.stroke).some((c) => c.bad)) throw new Unsure('복잡한 그림'); return false; },
        mask: () => true, shade: () => false,
      });
      for (const r of w.gone) if (r instanceof PDFRef) gone.add(r.tag);
      appendTo(doc, page, rects.map((r) => `q 0 g ${n2(r[0])} ${n2(r[1])} ${n2(r[2] - r[0])} ${n2(r[3] - r[1])} re f Q`).join('\n'), w.end);
    } catch (e) { if (!(e instanceof Unsure)) throw e; picture = true; }
    if (picture) {
      images.push(i); let sure = true; left = []; runs.length = 0; last = -2;
      try { walkPage(doc, page, { glyph: (g) => { glyph(g); return false; }, draws: (r) => { if (r instanceof PDFRef) gone.add(r.tag); } }); } catch { sure = false; }
      await toPicture(doc, page, await raster(i), sure ? left : [], font);
    }
    words.push(...runs.map(squash).filter(Boolean)); for (const r of runs) for (const t of r.split(/\s+/).map(squash)) if (t.length >= 4) (/\d{4}|\d\D?\d\D?\d\D?\d|@/.test(t) ? words : parts).push(t); dropAnnots(doc, page, rects, words);
    for (const k of ['Thumb', 'PieceInfo', 'Metadata', 'AA', 'StructParents']) page.node.delete(N(k));
  }
  // 같은 그림이 이름표에만 남은 다른 쪽도 치운다
  if (gone.size) for (const page of pages) prune(doc, page, gone);
  const places = clean(doc, [...words, ...parts]), again = []; const long = [...new Set(words.filter((w) => w.length >= 2))];
  if (long.length) pages.forEach((p, i) => { try { let s = ''; walkPage(doc, p, { glyph: (g) => { s += g.u || ''; return false; } }); s = squash(s); if (long.some((w) => s.includes(w))) again.push(i); } catch { /* 읽지 못하는 쪽 */ } });
  sweep(doc); return { words: [...new Set(words)], images, places, again };
}

/** 쪽을 그림 한 장으로. 남는 글자는 보이지 않는 글로 넣어 찾기·복사는 되게 한다 */
async function toPicture(doc, page, pic, left, font) {
  const [x, y, w, h] = (({ x, y, width, height }) => [x, y, width, height])(page.getCropBox()), im = pic.jpg ? await doc.embedJpg(pic.bytes) : await doc.embedPng(pic.bytes), ctx = doc.context; await im.embed();
  // raster는 돌리지 않은 쪽을 그린다
  page.node.set(N('Resources'), ctx.obj({ XObject: { OdPage: im.ref } })); page.node.set(N('Contents'), ctx.register(ctx.flateStream(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(y)} cm /OdPage Do Q`)));
  const list = []; for (const g of left) {
    if (!g.u) continue; const [a, b, c, d, e, f] = g.m, along = Math.hypot(a, b), up = Math.hypot(c, d), p = list[list.length - 1]; if (!along || !up) continue;
    const ux = a / along, uy = b / along, gap = p && (e - p.x) * p.ux + (f - p.y) * p.uy - p.w; if (p && Math.abs(p.ux - ux) < 0.01 && Math.abs(p.size - up) < 0.1 && Math.abs((e - p.x) * p.uy - (f - p.y) * p.ux) < 0.3 && gap > -0.3 * up && gap < 0.3 * up && p.s.length < 40) { p.s += g.u; p.w = (e - p.x) * ux + (f - p.y) * uy + g.w * along; } else list.push({ s: g.u, x: e, y: f, ux, uy, vx: c / up, vy: d / up, size: up, w: g.w * along, eol: false });
  }
  if (list.some((p) => p.s.trim())) { const [{ writeHidden }, { embedFont }] = await Promise.all([import('./save-marks.js'), import('./embed-font.js')]), f = await embedFont(doc, await font()); writeHidden(doc, page, list, f, new Set(f.getCharacterSet())); await f.embed(); }
}

function dropAnnots(doc, page, rects, words) {
  const list = page.node.lookup(N('Annots')); if (!(list instanceof PDFArray)) return; const out = new Set(), keep = []; const n = list.size();
  for (let i = 0; i < n; i++) {
    const d = list.lookup(i); if (!(d instanceof PDFDict)) continue; const r = d.lookup(N('Rect')), v = r instanceof PDFArray ? r.asArray().map((_, k) => r.lookup(k)?.asNumber?.() ?? 0) : null, box = v && [Math.min(v[0], v[2]), Math.min(v[1], v[3]), Math.max(v[0], v[2]), Math.max(v[1], v[3])];
    if (box && rects.some((q) => meet(box, q))) { out.add(d); for (const k of ['Contents', 'V']) { const t = squash(textOf(d.lookup(N(k)))); if (t) words.push(t); } const pop = d.lookup(N('Popup')); if (pop) out.add(pop); dropField(doc, d); }
  }
  if (!out.size) return; for (let i = 0; i < n; i++) if (!out.has(list.lookup(i))) keep.push(list.get(i)); if (keep.length) page.node.set(N('Annots'), doc.context.obj(keep)); else page.node.delete(N('Annots'));
}
/** 가린 양식 칸은 값까지 없앤다 */
function dropField(doc, widget) {
  let top = widget; for (let k = 0; k < 20 && top.lookup(N('Parent')) instanceof PDFDict; k++) { if (top.has(N('T')) && top !== widget) break; top = top.lookup(N('Parent')); if (top.has(N('T'))) break; }
  const form = doc.catalog.lookup(N('AcroForm')); for (const d of new Set([widget, top])) for (const k of ['V', 'DV', 'RV', 'AP', 'MK', 'TU']) d.delete(N(k)); if (!(form instanceof PDFDict)) return;
  form.delete(N('XFA')); const drop = (arr) => { if (!(arr instanceof PDFArray)) return; for (let i = arr.size() - 1; i >= 0; i--) { const d = arr.lookup(i); if (d === top) arr.remove(i); else if (d instanceof PDFDict) drop(d.lookup(N('Kids'))); } }; drop(form.lookup(N('Fields')));
}
function prune(doc, page, gone) {
  const used = new Set(); try { walkPage(doc, page, { draws: (r) => { if (r instanceof PDFRef) used.add(r.tag); } }); } catch { return; }
  const res = page.node.Resources(), xo = res?.lookup(N('XObject')); if (!(xo instanceof PDFDict)) return; const bad = xo.entries().filter(([, v]) => v instanceof PDFRef && gone.has(v.tag) && !used.has(v.tag)); if (!bad.length) return;
  const r = copyDict(doc, res), x = copyDict(doc, xo); for (const [k] of bad) x.delete(k); r.set(N('XObject'), x); page.node.set(N('Resources'), r);
}
/** 문서 정보, 붙임 파일, 숨은 이름표를 지우고, 책갈피에서 없앤 글이 든 제목을 바꾼다 */
function clean(doc, words) {
  const cat = doc.catalog, ctx = doc.context, long = words.filter((w) => w.length >= 2), has = (s) => { const t = squash(s); return t && long.some((w) => t.includes(w)); }; let n = 0;
  for (const k of ['Metadata', 'PieceInfo', 'StructTreeRoot', 'MarkInfo', 'AA', 'Threads', 'SpiderInfo', 'Collection', 'AF']) cat.delete(N(k)); if (cat.lookup(N('OpenAction')) instanceof PDFDict) cat.delete(N('OpenAction'));
  const names = cat.lookup(N('Names')); if (names instanceof PDFDict) for (const k of ['EmbeddedFiles', 'JavaScript', 'AP', 'Templates', 'Renditions']) names.delete(N(k));
  ctx.trailerInfo.Info = undefined; delete ctx.trailerInfo.Info;
  for (const p of doc.getPages()) for (const k of ['Metadata', 'PieceInfo', 'Thumb', 'AF']) p.node.delete(N(k));
  const seen = new Set(), walk = (d) => { while (d instanceof PDFDict && !seen.has(d)) { seen.add(d); if (has(textOf(d.lookup(N('Title'))))) { d.set(N('Title'), PDFHexString.fromText('(가린 글)')); d.delete(N('A')); n++; } walk(d.lookup(N('First'))); d = d.lookup(N('Next')); } }; const ol = cat.lookup(N('Outlines')); if (ol instanceof PDFDict) walk(ol.lookup(N('First')));
  for (const p of doc.getPages()) { const l = p.node.lookup(N('Annots')); if (l instanceof PDFArray) for (let i = l.size() - 1; i >= 0; i--) { const d = l.lookup(i); if (d instanceof PDFDict && ['Contents', 'RC', 'ODMark', 'V', 'TU'].some((k) => has(textOf(d.lookup(N(k)))))) { dropField(doc, d); l.remove(i); n++; } } }
  return n;
}

/**
 * 저장할 파일을 처음부터 다시 읽어 살핀다. 남은 것이 있으면 까닭 글을, 없으면 null을 준다.
 * read(쪽 번호) → 다른 읽개(pdf.js)가 읽은 글 조각 [{ s, x, y, w, size, ux, uy }]
 */
export async function check(PDFDocument, bytes, spots, report, read) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), pages = doc.getPages(), long = [...new Set(report.words.filter((w) => w.length >= 4))];
  for (const [i, quads] of spots) {
    const rects = quads.map(rectOf); let bad = null;
    walkPage(doc, pages[i], { glyph: (g) => { if (g.u?.trim() && glyphHit(g, rects)) bad = '글자'; return false; }, image: (o) => { if (!report.images.includes(i) && rects.some((r) => meet(o.box, r, 0.5))) bad = '그림'; return false; } });
    if (bad) return `${i + 1}쪽에 ${bad}가 남아 있습니다`.replace('그림가', '그림이');
    const list = await read(i); for (const p of list) { if (!p.s.trim()) continue; const a = [p.x + p.ux * p.w * 0.2, p.y + p.uy * p.w * 0.2], b = [p.x + p.ux * p.w * 0.8, p.y + p.uy * p.w * 0.8], up = p.size * 0.3; if (rects.some((r) => [a, b].every(([x, y]) => x - p.uy * up > r[0] && x - p.uy * up < r[2] && y + p.ux * up > r[1] && y + p.ux * up < r[3]))) return `${i + 1}쪽에 글자가 남아 있습니다`; }
  }
  // 문서 안의 모든 글 값에 없앤 글이 있는지
  const again = new Set(report.again); let hidden = null;
  const see = (o) => { if (hidden) return; if (o instanceof PDFString || o instanceof PDFHexString) { const s = squash(o.decodeText()); if (long.some((w) => s.includes(w))) hidden = '문서 정보'; } else if (o instanceof PDFDict) o.values().forEach(see); else if (o instanceof PDFArray) o.asArray().forEach(see); else if (o instanceof PDFStream) see(o.dict); };
  if (long.length && !again.size) for (const [, o] of doc.context.enumerateIndirectObjects()) see(o);
  return hidden ? `${hidden}에 없앤 글이 남아 있습니다` : null;
}
