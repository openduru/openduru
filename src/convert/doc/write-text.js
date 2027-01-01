// 가운데 자료 → 텍스트. 표는 칸을 탭으로, 줄을 줄바꿈으로 나눈다
import { Counter } from './numbers.js';

export function writeText(doc) {
  const num = new Counter(), notes = [];
  const runs = (p) => p.runs.map((r) => { if (r.ruby) return `${r.text}(${r.ruby})`; if (r.text !== undefined) return r.text.replace(/\u00ad/g, ''); if (r.art) return r.art.text; if (r.eq !== undefined) { doc.lost?.add('수식(글자로)'); return r.eq; } if (r.memo) { doc.lost?.add('메모'); return ''; } if (r.note) { notes.push(r.note); return `[${notes.length}]`; } return r.image?.alt ? `[그림: ${r.image.alt}]` : ''; }).join('');
  const para = (p) => { const n = num.next(p.shape.list); return (n ? `${n} ` : '') + runs(p); };
  const lines = (blocks) => blocks.flatMap((b) => (b.t === 'p' ? para(b).split('\n') : table(b)));
  const table = (t) => {
    if (t.widths.length === 1 && t.heights.length === 1) return lines(t.cells[0]?.blocks || []);
    return t.heights.map((_, row) => { const out = Array(t.widths.length).fill(''); for (const c of t.cells) if (c.row === row) out[c.col] = lines(c.blocks).join(' ').replace(/[\t\n]+/g, ' ').trim(); return out.join('\t').replace(/\t+$/, ''); });
  };
  const out = doc.sections.flatMap((s) => lines(s.blocks));
  for (let i = 0; i < notes.length; i++) { if (!i) out.push(''); const n = notes[i]; out.push(`[${i + 1}] ${lines(n.blocks).join(' ').trim()}`); }
  return new TextEncoder().encode(`\ufeff${out.join('\r\n').replace(/[ \t]+(?=\r\n|$)/g, '')}\r\n`); // 메모장·엑셀이 한글로 알아보게 표시(BOM)를 단다
}
