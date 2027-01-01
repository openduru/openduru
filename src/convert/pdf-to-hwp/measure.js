// 만든 문서를 엔진으로 열어 문단마다 줄 수를 센다.
/** → measure(bytes, placed, tops) : { bad: 줄 수가 원본과 다른 문단 [{ p, lines }], spilled: 내용이 다음 쪽으로 넘친 원본 쪽 번호, merged: 앞 쪽에 올라붙은 쪽 번호 } */
export const measurer = (HwpDocument) => async (bytes, placed, tops = []) => {
  const doc = new HwpDocument(bytes), out = [], spilled = new Set(), merged = new Set();
  try {
    const head = (JSON.parse(doc.getPageControlLayout(0)).controls || []).find((c) => c.secIdx === 0 && c.paraIdx === 0 && c.type === 'table'); // 첫 문단의 표 번호는 엔진에 묻는다
    for (const q of placed) {
      let lines;
      try {
        if (!q.cell) lines = JSON.parse(doc.getLineInfo(q.sec, q.para, 0)).lineCount;
        else lines = JSON.parse(doc.getLineInfoInCell(q.sec, q.para, q.para === 0 && q.sec === 0 && head ? head.controlIdx : q.ctrl, q.cell - 1, q.inner, 0)).lineCount;
      } catch { continue; }
      if (lines && lines !== q.p.lines.length) out.push({ p: q.p, lines });
    }
    const first = new Map();
    for (const t of tops) {
      let page; try { page = JSON.parse(doc.getPageOfPosition(t.sec, t.para)).page; } catch { continue; }
      if (t.joined || page === undefined) continue;
      if (!first.has(t.page)) { first.set(t.page, page); if (first.get(t.page - 1) === page) merged.add(t.page); } else if (page > first.get(t.page)) spilled.add(t.page);
    }
  } finally { doc.free(); }
  return { bad: out, spilled, merged };
};
