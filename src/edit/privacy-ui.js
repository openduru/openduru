// 개인 정보 가리기 창: 찾은 것을 보여 주고, 고른 것만 가린다
import { group, check, radio, field } from './hwp-dialog.js';
import { KINDS, scan, places, cover, hide, kindName } from './privacy-ops.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SHOW = 400; // 목록에 그리는 줄 수. 넘는 것도 세고 가린다
let last = { kinds: new Set(KINDS.filter((k) => k[4]).map((k) => k[0])), how: 'all', mark: '*', text: '(지움)' };

/** 문서를 고쳤으면 가린 수, 아니면 0 */
export async function privacy({ editor, notify, dialog }) {
  const { ops } = editor, all = places(ops), off = new Set();
  let hits = [], how = { ...last }, words = [];
  const id = (h) => `${all.indexOf(h.place)}:${h.from}:${h.to}`;
  const fd = await dialog('개인 정보 가리기', `
    ${group('찾을 것', `<div class="pv-kinds">${KINDS.map(([k, n]) => check(`k-${k}`, n, last.kinds.has(k))).join('')}</div>${field('words', '더 찾을 글', '', 'placeholder="예: 김하늘, 자람초" maxlength="400"')}`)}
    ${group('바꿀 모양', `<div class="hd-stack">${radio('how', 'all', '모두 가리기', last.how === 'all')}${radio('how', 'part', '일부만 가리기', last.how === 'part')}
      <span class="hd-f">${radio('how', 'text', '다른 글로 바꾸기', last.how === 'text')}<input type="text" name="text" maxlength="60" value="${esc(last.text)}" aria-label="바꿀 글"/></span></div>
      <label class="hd-f"><span>가릴 글자</span><select name="mark">${['*', '●', '■', 'X', '○'].map((c) => `<option ${c === last.mark ? 'selected' : ''}>${c}</option>`).join('')}</select></label>`)}
    <div class="pv-top"><b data-n></b><button type="button" data-pick="1">모두 고르기</button><button type="button" data-pick="0">모두 풀기</button></div>
    <div class="cmp-wrap pv-list" tabindex="0"><table class="cmp"><thead><tr><th></th><th>종류</th><th>찾은 글</th><th>바뀔 모양</th><th>자리</th></tr></thead><tbody></tbody></table></div>
    <p class="hint">${all.missed ? `읽지 못한 메모가 ${all.missed}개 있습니다. ` : ''}그림 속의 글, 수식, 차트, 글맵시는 찾지 못합니다. 저장한 뒤에는 되돌릴 수 없습니다.</p>`, { okLabel: '가리기', width: 640, onOpen: (form) => {
    const el = form.elements, body = form.querySelector('tbody'), ok = form.querySelector('.hd-ok');
    const sum = () => { const n = hits.filter((h) => !off.has(id(h))).length; form.querySelector('[data-n]').textContent = hits.length ? `${hits.length.toLocaleString()}곳 중 ${n.toLocaleString()}곳 가리기${hits.length > SHOW ? ` (목록에는 앞의 ${SHOW}곳)` : ''}` : '찾은 곳 없음'; ok.disabled = !n || (how.how === 'text' && !how.text); };
    const draw = () => {
      how = { how: el.how.value, mark: el.mark.value, text: el.text.value, kinds: new Set(KINDS.map((k) => k[0]).filter((k) => el[`k-${k}`].checked)) };
      words = el.words.value.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
      el.mark.disabled = how.how === 'text';
      hits = all.flatMap((place) => scan(place.text, how.kinds, words).map((h) => ({ ...h, place })));
      body.innerHTML = hits.slice(0, SHOW).map((h, i) => `<tr><td><input type="checkbox" data-hit="${i}" ${off.has(id(h)) ? '' : 'checked'} aria-label="${esc(h.text)} 가리기"/></td><td>${kindName(h.kind)}</td><td>${esc(h.text)}</td><td>${esc(hide(h.kind, h.text, how))}</td><td>${h.place.where}</td></tr>`).join('');
      sum();
    };
    form.addEventListener('input', (e) => { if (e.target === el.text) el.how.value = 'text'; if (e.target.dataset.hit == null) draw(); });
    form.addEventListener('change', (e) => { const i = e.target.dataset.hit; if (i == null) { draw(); return; } off[e.target.checked ? 'delete' : 'add'](id(hits[i])); sum(); });
    form.addEventListener('click', (e) => { const p = e.target.closest('[data-pick]')?.dataset.pick; if (p == null) return; for (const h of hits) off[p === '1' ? 'delete' : 'add'](id(h)); draw(); });
    draw();
  } });
  if (!fd) return 0;
  last = how;
  const picked = hits.filter((h) => !off.has(id(h)));
  let n = 0;
  if (!editor.edit((c) => { n = cover(ops, picked, how); return c.box ? c : { ...c, off: Math.min(c.off, ops.len(c)) }; }, { table: true })) return 0;
  // 고친 문서를 다시 훑어 남은 것이 없는지 본다
  const kinds = new Set(picked.map((h) => h.kind)), left = places(ops).reduce((a, p) => a + scan(p.text, kinds, words).filter((h) => picked.some((x) => x.text === h.text)).length, 0);
  notify(left ? `${n}곳을 가렸지만 ${left}곳이 남았습니다. 다시 찾으십시오.` : `${n}곳을 가렸습니다. 저장해야 파일에서도 지워집니다.`);
  return n;
}
