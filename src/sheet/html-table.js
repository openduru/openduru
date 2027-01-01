// 이름만 .xls인 웹 표(업무 시스템이 내주는 파일). 표만 읽고, 안에 든 스크립트나 그림은 쓰지 않는다.
/** 바이트 → 글. 적힌 글자 표를 따르고 없으면 UTF-8, 깨지면 CP949 */
export function decodeHtml(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096)), name = /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  if (name) try { return new TextDecoder(name).decode(bytes); } catch { /* 모르는 이름 */ }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('euc-kr').decode(bytes); }
}
/** 웹 표가 든 파일인지 */
export const isHtmlTable = (bytes) => /^\s*(<!doctype html|<html|<table|<meta|<style|<head|<body|<div|<\?xml[^>]*>\s*<(!doctype )?html)/i.test(decodeHtml(bytes.subarray(0, 2048)).replace(/^\uFEFF/, '').replace(/^\s*<!--[\s\S]*?-->/, ''));

/** 행렬 [[{ text, rows, cols, head, fill }]] → 엔진과 같은 꼴의 시트 */
export function sheetOfRows(tables, name) {
  const cells = [], merges = [], looks = [{ size: 11, font: '맑은 고딕' }], ids = new Map(); let top = 0, wide = [];
  const lookOf = (x) => { const l = { size: 11, font: '맑은 고딕', ...(x.head ? { bold: true, h: 'center' } : {}), ...(x.fill ? { fill: x.fill } : {}), v: 'middle', ...(x.line ? { bl: [1, '#808080'], br: [1, '#808080'], bt: [1, '#808080'], bb: [1, '#808080'] } : {}), ...(x.text.includes('\n') ? { wrap: true } : {}) }, k = JSON.stringify(l); if (!ids.has(k)) { ids.set(k, looks.length); looks.push(l); } return ids.get(k); };
  for (const rows of tables) {
    const taken = new Set(); let r = top;
    for (const row of rows) {
      let c = 0;
      for (const x of row) {
        while (taken.has(`${r},${c}`)) c++;
        const h = Math.min(Math.max(1, x.rows || 1), rows.length + top - r), w = Math.min(Math.max(1, x.cols || 1), 1000), look = lookOf(x);
        for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) { taken.add(`${r + i},${c + j}`); if (i || j) cells.push([r + i, c + j, '', look, 't']); }
        const n = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(x.text) && !/^0\d/.test(x.text) && !x.asText ? Number(x.text.replace(/,/g, '')) : null;
        cells.push(n == null ? [r, c, x.text, look, 't'] : [r, c, x.text, look, 'n', { v: n }]);
        if (h > 1 || w > 1) merges.push([r, c, r + h - 1, c + w - 1]);
        if (w === 1) wide[c] = Math.max(wide[c] || 0, ...x.text.split('\n').map((t) => [...t].reduce((n2, ch) => n2 + (ch > '\u1100' ? 2 : 1), 0)));
        c += w;
      }
      r++;
    }
    top = r + 1;
  }
  return { name, cells, blanks: [], looks, base: 0, colLooks: [], rowLooks: [], widths: Object.fromEntries(wide.map((w, i) => [i, Math.min(50, Math.max(8, (w || 0) + 3))])), widthsPt: {}, width: null, widthBase: 8, heights: {}, height: 16.5, autoRows: [], hideCols: [], hideRows: [], merges, freeze: null, lines: true, heads: true, zoom: null, notes: [], conds: [], draws: [], images: [], charts: [], more: false };
}
/** 표가 하나도 없으면 null */
export function readHtmlTable(bytes) {
  const doc = new DOMParser().parseFromString(decodeHtml(bytes), 'text/html'); // 스크립트가 돌지 않는 죽은 문서
  for (const x of doc.querySelectorAll('script, style, template')) x.remove();
  const color = (v) => { const m = /#([0-9a-f]{6})\b/i.exec(v || ''), n = /rgb\((\d+), ?(\d+), ?(\d+)\)/.exec(v || ''); return m ? `#${m[1].toLowerCase()}` : n ? `#${n.slice(1).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}` : null; };
  const text = (td) => { for (const br of td.querySelectorAll('br')) br.replaceWith('\n'); return td.textContent.replace(/[ \t\r\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').trim(); };
  const tables = [...doc.querySelectorAll('table')].filter((t) => !t.parentElement.closest('table')).map((t) => [...t.rows].slice(0, 200000).map((tr) => [...tr.cells].map((td) => ({ text: text(td), rows: td.rowSpan, cols: td.colSpan, head: td.tagName === 'TH', line: Number(t.getAttribute('border')) > 0, fill: color(td.getAttribute('bgcolor')) || color(td.style.background) || color(td.style.backgroundColor) || color(tr.getAttribute('bgcolor')), asText: /mso-number-format/i.test(td.getAttribute('style') || '') }))));
  return tables.some((t) => t.length) ? sheetOfRows(tables, doc.title.trim() || '표') : null;
}
