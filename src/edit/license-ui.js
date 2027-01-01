// CCL 넣기·공공누리 넣기: 조건을 고르면 커서 자리에 표지와 안내 글을 넣고, 문서에 저작권 표시를 적는다
import { group, radio, select } from './hwp-dialog.js';
import { license, licenseOf, setLicense } from './license-ops.js';
import { addLink } from './insert-ops.js';

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
/** 표지 그림. 로고를 베끼지 않고 이름과 유형만 적은 우리 표지다. → { bytes, w, h }(px, 2배 크기) */
async function badge([a, b], k = 4) {
  const c = document.createElement('canvas'), x = c.getContext('2d'), font = `700 ${13 * k}px "Noto Sans KR","Malgun Gothic",sans-serif`;
  x.font = font;
  const pad = 8 * k, wa = Math.ceil(x.measureText(a).width) + pad * 2, wb = Math.ceil(x.measureText(b).width) + pad * 2, h = 24 * k;
  c.width = wa + wb; c.height = h; x.font = font; x.textBaseline = 'middle'; x.textAlign = 'center';
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, h); x.fillStyle = '#334155'; x.fillRect(0, 0, wa, h);
  x.strokeStyle = '#334155'; x.lineWidth = 1.5 * k; x.strokeRect(x.lineWidth / 2, x.lineWidth / 2, c.width - x.lineWidth, h - x.lineWidth);
  x.fillStyle = '#ffffff'; x.fillText(a, wa / 2, h / 2 + k); x.fillStyle = '#1e293b'; x.fillText(b, wa + wb / 2, h / 2 + k);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h, k };
}

export function setupLicense({ editor, dialog, notify }) {
  return async function put(type) {
    if (!editor.onlyBody('저작권 표시를 넣을')) return;
    const { ops } = editor, ccl = type === 'CCL', had = licenseOf(ops.doc), now = had?.type === type ? had : { sell: true, change: 'yes' };
    const read = (f) => license(type, { sell: f('sell') === 'yes', change: f('change'), lang: f('lang') || 'ko' });
    const fd = await dialog(ccl ? 'CCL(Creative Commons License) 넣기' : '공공누리(KOGL) 넣기', `
      ${group('저작물의 영리 목적 이용', `<div class="hd-line">${radio('sell', 'yes', '허용', now.sell)}${radio('sell', 'no', '허용하지 않음', !now.sell)}</div>`)}
      ${group('저작물 변경 또는 2차 저작', `${radio('change', 'yes', '허용', now.change === 'yes')}${ccl ? radio('change', 'same', '같은 이용 허락 조건을 적용할 때만 허용', now.change === 'same') : ''}${radio('change', 'no', '허용하지 않음', now.change === 'no')}`)}
      <div class="hd-grid2">${group('표시 방법', select('show', '', [['both', '그림과 글자 함께'], ['pic', '그림만'], ['text', '글자만']], 'both'))}${ccl ? '' : group('표시 언어', select('lang', '', [['ko', '한국어'], ['en', '영어']], 'ko'))}</div>
      <p class="hint" data-text></p>${had ? '<p class="hint">이미 있는 저작권 정보가 바뀝니다.</p>' : ''}`, { okLabel: '넣기', width: 520, onOpen: (form) => {
      const show = () => { form.querySelector('[data-text]').innerHTML = esc(read((k) => form.elements[k]?.value).text); };
      form.addEventListener('change', show); show();
    } });
    if (!fd) return;
    const l = read((k) => fd.get(k)), how = fd.get('show'), pic = how === 'text' ? null : await badge(l.badge);
    const ok = editor.edit((c) => {
      const sel = editor.selection(); let p = sel ? ops.deleteRange(...sel) || sel[0] : c;
      if (pic) p = ops.picture(p, pic.bytes, Math.round((pic.w / pic.k) * 75), Math.round((pic.h / pic.k) * 75), pic.w, pic.h, 'png') || p;
      if (how !== 'pic') { if (pic) p = ops.insert(p, ' '); const end = ops.insert(p, l.text); addLink(ops, p, end, { uri: l.url }); p = end; }
      setLicense(ops.doc, l);
      return p;
    });
    if (ok !== false) notify(`${ccl ? 'CCL' : '공공누리'} ${l.name} 표시를 넣었습니다.`);
  };
}
