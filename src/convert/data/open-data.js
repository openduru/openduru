// 텍스트·CSV·DBF를 열 때 문자 코드와 읽는 방식을 고르는 창. 미리 보기를 보며 고르고, 새 한글 문서(HWPX)로 만든다.
import { openDialog, group, select, check, radio, num } from '../../edit/hwp-dialog.js';
import { CODES, decode, guessCode, splitText, guessComma, parseCsv, parseDbf, textDoc, tableDoc } from './read-data.js';

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const FONTS = ['함초롬바탕', '함초롬돋움', '바탕', '맑은 고딕'], COMMAS = [[',', '쉼표'], ['\t', '탭'], [';', '쌍반점'], ['|', '세로줄']];
const MANY = 3000; // 표가 이보다 길면 문서가 느려진다고 알린다

/** → { bytes(HWPX), name } 또는 취소면 null. busy(켬, 글) */
export async function openData(bytes, name, { editor, busy }) {
  const ext = name.split('.').pop().toLowerCase(), dbf = ext === 'dbf' ? parseDbf(bytes) : null, table = ext !== 'txt', code = guessCode(dbf ? dbf.bytes() : bytes);
  const comma = table && !dbf ? guessComma(decode(bytes.subarray(0, 40000), code)) : ',', text = (c) => decode(bytes, c);
  const csv = (c, by) => parseCsv(text(c), by), total = dbf ? dbf.count : table ? csv(code, comma).length : 0;
  const make = (v) => {
    if (!table) return textDoc(splitText(text(v.code), v.how), v.font);
    if (!dbf) return tableDoc(v.rows ?? csv(v.code, v.comma).slice(v.from - 1, v.to), v.font, { head: v.head });
    const rows = dbf.rows(v.code, v.trim, v.from, v.to), names = dbf.names(v.code);
    if (v.how === 'table') return tableDoc([names, ...rows], v.font, { number: dbf.number });
    return textDoc(rows.map((r, i) => `${v.count ? `${v.from + i}\t` : ''}${r.join('\t')}`), v.font);
  };
  const read = (get) => ({ code: get('code'), how: get('how'), comma: get('comma') || ',', head: !!get('head'), trim: !!get('trim'), count: !!get('count'), font: get('font'), from: Math.max(1, Number(get('from')) || 1), to: Math.min(total || 1, Number(get('to')) || total || 1) });
  const range = total ? `<div class="hd-line">${num('from', '읽을 줄', 1, { min: 1, max: total })}<span>부터</span>${num('to', '', total, { min: 1, max: total })}<span>까지 (모두 ${total.toLocaleString()}줄)</span></div><p class="hint" data-many hidden>${MANY.toLocaleString()}줄이 넘는 표는 여는 데 오래 걸립니다.</p>` : '';
  const fd = await openDialog(editor, dbf ? 'DBF 파일 읽기' : table ? 'CSV 파일 읽기' : '텍스트 문서 종류', `<div class="hd-grid2">${group('문자 코드', select('code', '', CODES, code))}${group('글꼴', select('font', '', FONTS.map((f) => [f, f]), FONTS[0]))}</div>
    ${group('읽기 방식', !table ? `${radio('how', 'line', '줄 단위: 줄마다 문단 하나', true)}${radio('how', 'para', '문단 단위: 빈 줄이 나올 때만 문단을 바꿈')}`
    : dbf ? `${radio('how', 'table', '표로 읽기', true)}${radio('how', 'text', '텍스트로 읽기')}${check('count', '레코드 번호 붙이기')}${check('trim', '필드 오른쪽 빈칸 없애기', true)}`
      : `${select('comma', '나누는 글자', COMMAS, comma)}${check('head', '첫 줄은 제목 줄', true)}`)}
    ${range}${dbf?.memo ? '<p class="hint">메모 칸(DBT 파일)의 글은 읽지 못합니다.</p>' : ''}
    ${group('미리 보기', '<div class="hd-data" data-preview tabindex="0" aria-label="미리 보기"></div>')}`, { okLabel: '읽기', width: 620, onOpen: (form) => {
    const box = form.querySelector('[data-preview]'), many = form.querySelector('[data-many]');
    const draw = () => {
      const v = read((k) => { const f = form.elements[k]; return !f ? null : f.type === 'checkbox' ? f.checked : f.value; });
      if (many) many.hidden = v.to - v.from + 1 <= MANY;
      if (dbf) form.elements.count.disabled = v.how !== 'text';
      try {
        if (table && v.how !== 'text') {
          const head = dbf ? dbf.names(v.code) : null, rows = dbf ? dbf.rows(v.code, v.trim, v.from, Math.min(v.to, v.from + 29)) : csv(v.code, v.comma).slice(v.from - 1, Math.min(v.to, v.from + 29));
          const line = (r, t) => `<tr>${r.slice(0, 30).map((c) => `<${t}>${esc(c)}</${t}>`).join('')}</tr>`;
          box.innerHTML = `<table>${head ? line(head, 'th') : ''}${rows.map((r, i) => line(r, !head && v.head && !i ? 'th' : 'td')).join('')}</table>`;
        } else box.innerHTML = (dbf ? dbf.rows(v.code, v.trim, v.from, Math.min(v.to, v.from + 29)).map((r, i) => `${v.count ? `${v.from + i}\t` : ''}${r.join('\t')}`) : splitText(decode(bytes.subarray(0, 40000), v.code), v.how)).slice(0, 60).map((l) => `<p>${esc(l) || '&nbsp;'}</p>`).join('');
      } catch (e) { box.textContent = String(e.message || e); }
    };
    form.addEventListener('change', draw); form.addEventListener('input', (e) => { if (e.target.type === 'number' || e.target.closest('.nb')) draw(); }); draw();
  } });
  if (!fd) return null;
  busy(true, '문서로 만드는 중'); await new Promise((r) => setTimeout(r, 30));
  const [{ writeHwpx }, { HwpDocument }, { initHwp }, { blankBytes }] = await Promise.all([import('../doc/write-hwpx.js'), import('@rhwp/core'), import('../../hwp-doc.js'), import('../../sample-content.js')]);
  await initHwp();
  // 엔진으로 한 번 더 열어 다시 쓰지 않는다. 긴 표는 여는 데만 몇 초씩 걸리고, 저장할 때 어차피 엔진이 다시 쓴다
  return { bytes: await writeHwpx(make(read((k) => fd.get(k))), blankBytes(HwpDocument, 'hwpx')), name: name.replace(/\.[^.]+$/, '.hwpx') };
}
