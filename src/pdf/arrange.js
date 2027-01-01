// PDF 쪽의 차례를 그 파일 안에서 바꾸고 뺀다. 새 파일에 옮겨 담지 않으므로 책갈피·양식·링크·붙인 파일이 남는다. pdf-lib만 쓴다.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream, PDFString } from 'pdf-lib';

const N = (s) => PDFName.of(s), INHERIT = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map(N);
const dict = (d, k) => { const v = d?.lookup(N(k)); return v instanceof PDFDict ? v : null; }, list = (d, k) => { const v = d?.lookup(N(k)); return v instanceof PDFArray ? v : null; };

/** pages: 이 문서의 쪽(PDFPage)들을 새 차례로. 빠진 쪽은 그 내용까지 파일에서 없앤다 */
export function arrange(doc, pages) {
  const all = doc.getPages(), stay = new Set(pages), gone = all.filter((p) => !stay.has(p)), { catalog, context } = doc, before = gone.length ? reach(context) : null;
  // 쪽 묶음에서 물려받던 것을 쪽마다 적어 둔다. 묶음 밖으로 옮기면 끊긴다
  for (const { node } of all) for (const k of INHERIT) if (!node.has(k)) { const v = node.getInheritableAttribute(k); if (v) node.set(k, v); }
  for (let i = all.length - 1; i >= 0; i--) doc.removePage(i);
  for (const p of pages) doc.addPage(p);
  catalog.delete(N('PageLabels')); // 몇 번째 쪽인지로 적혀 있어 차례가 바뀌면 틀린다
  if (!before) return;
  const lost = new Set(gone.map((p) => p.ref)), notes = new Set(gone.flatMap((p) => list(p.node, 'Annots')?.asArray() || []).filter((r) => r instanceof PDFRef));
  const names = new Map(), where = (d) => { // 가리키는 쪽
    if (d instanceof PDFRef) d = context.lookup(d); if (d instanceof PDFDict) d = d.lookup(N('D'));
    if (d instanceof PDFString || d instanceof PDFHexString) return names.get(d.decodeText()); if (d instanceof PDFName) return names.get(d.decodeText());
    return d instanceof PDFArray ? d.get(0) : null;
  };
  const old = dict(catalog, 'Dests'); for (const [k, v] of old?.entries() || []) { names.set(k.decodeText(), where(v)); if (lost.has(where(v))) old.delete(k); }
  const tree = (node, seen = new Set()) => {
    if (!node || seen.has(node)) return; seen.add(node); const own = list(node, 'Names');
    if (own) { const left = []; for (let i = 0; i + 1 < own.size(); i += 2) { const k = own.lookup(i), to = where(own.get(i + 1)); names.set(k.decodeText(), to); if (!lost.has(to)) left.push(own.get(i), own.get(i + 1)); }
      node.set(N('Names'), context.obj(left)); if (left.length && node.has(N('Limits'))) node.set(N('Limits'), context.obj([left[0], left[left.length - 2]])); }
    for (const k of list(node, 'Kids')?.asArray() || []) tree(context.lookup(k), seen);
  };
  tree(dict(dict(catalog, 'Names'), 'Dests'));
  if (lost.has(where(catalog.get(N('OpenAction'))))) catalog.delete(N('OpenAction'));
  if (dict(catalog, 'Outlines') && !outline(context, catalog.get(N('Outlines')), (d) => lost.has(where(d)))) catalog.delete(N('Outlines'));
  const form = dict(catalog, 'AcroForm'), fields = list(form, 'Fields'); if (fields) form.set(N('Fields'), context.obj(prune(context, fields, notes)));
  // 화면 낭독용 구조에는 지운 쪽의 글이 들어 있을 수 있다
  catalog.delete(N('StructTreeRoot')); catalog.delete(N('MarkInfo'));
  for (const r of [...lost, ...notes]) context.delete(r);
  const now = reach(context); for (const r of before) if (!now.has(r)) context.delete(r);
}

/** 책갈피에서 없어진 쪽을 가리키는 것을 뺀다. 아래에 남은 것이 있으면 제목은 둔다. 하나도 안 남으면 false */
function outline(context, rootRef, bad) {
  const seen = new Set();
  const walk = (ref) => { // → 펼쳤을 때 보이는 수
    const at = context.lookup(ref), kids = []; let shown = 0;
    for (let r = at.get(N('First')); r instanceof PDFRef && !seen.has(r);) {
      seen.add(r); const it = context.lookup(r); if (!(it instanceof PDFDict)) break;
      const next = it.get(N('Next')), n = it.has(N('First')) ? walk(r) : 0, off = bad(it.get(N('Dest'))) || bad(it.get(N('A')));
      if (off) { it.delete(N('Dest')); it.delete(N('A')); }
      if (!off || n) { kids.push(r); shown += 1 + (it.lookup(N('Count')) instanceof PDFNumber && it.lookup(N('Count')).asNumber() > 0 ? n : 0); }
      r = next;
    }
    kids.forEach((r, i) => { const it = context.lookup(r); for (const [k, v] of [['Prev', kids[i - 1]], ['Next', kids[i + 1]]]) if (v) it.set(N(k), v); else it.delete(N(k)); });
    if (!kids.length) { for (const k of ['First', 'Last', 'Count']) at.delete(N(k)); return 0; }
    const was = at.lookup(N('Count')), closed = ref !== rootRef && was instanceof PDFNumber && was.asNumber() < 0;
    at.set(N('First'), kids[0]); at.set(N('Last'), kids[kids.length - 1]); at.set(N('Count'), PDFNumber.of(closed ? -shown : shown)); return shown;
  };
  return walk(rootRef) > 0;
}
/** 없어진 쪽에만 있던 양식 칸을 뺀다 → 남은 칸 */
function prune(context, fields, notes, deep = 0) {
  return fields.asArray().filter((r) => {
    if (notes.has(r)) return false;
    const f = context.lookup(r), kids = list(f, 'Kids'); if (!kids || !kids.size() || deep > 50) return true;
    const left = prune(context, kids, notes, deep + 1); if (!left.length) return false;
    if (left.length < kids.size()) f.set(N('Kids'), context.obj(left)); return true;
  });
}
/** 문서의 뿌리에서 닿는 것들 */
function reach(context) {
  const seen = new Set(), todo = Object.values(context.trailerInfo).filter(Boolean);
  while (todo.length) {
    const v = todo.pop();
    if (v instanceof PDFRef) { if (!seen.has(v)) { seen.add(v); const o = context.lookup(v); if (o) todo.push(o); } }
    else if (v instanceof PDFDict) todo.push(...v.values()); else if (v instanceof PDFArray) todo.push(...v.asArray()); else if (v instanceof PDFStream) todo.push(...v.dict.values());
  }
  return seen;
}
