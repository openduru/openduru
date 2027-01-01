// 휴대폰 처음 화면의 '도구'와 '설정': PC 위쪽 메뉴에서 자주 쓰는 것을 휴대폰 설정 앱처럼 묶어서 늘어놓는다.
import { toolGroups } from '../tools/tool-list.js';
import { icon } from '../ui/icons.js';

const row = (t) => ({ id: t.id === 'convert' ? 'convert' : t.id === 'unpack' ? 'open' : `tool:${t.id}`, icon: t.icon, title: t.title, say: t.say, beta: t.experimental });
const MORE = { '영상·소리 도구': [{ id: 'media', icon: 'picture', title: '사진·영상·소리 열기' }] };
/** 묶음: [이름, 줄 { id, icon, title }]. 설명은 달지 않는다(docs/BRAND.md 3-2) */
export const GROUPS = toolGroups((t) => t.phone !== false).map(([name, tools]) => [name, [...(MORE[name] || []), ...tools.map(row)]]);
export const APP = [
  ['', [{ id: 'look', icon: 'theme', title: '화면 테마' }, { id: 'lang', icon: 'textedit', title: '언어 (Language)' }, { id: 'back', icon: 'back', title: '뒤로 가기로 문서 닫기' }, { id: 'sample', icon: 'textedit', title: '예제 문서' }, { id: 'log', icon: 'stats', title: '오류 로그' }, { id: 'about', icon: 'info', title: '앱 정보' }]],
];

/** run(id)를 부르는 줄을 그린다. value: { id: 오른쪽에 보일 지금 값 } */
export function drawMenu(box, run, value = {}, groups = GROUPS) {
  box.replaceChildren(...groups.map(([name, rows], g) => {
    const part = document.createElement('section'); part.className = 'm-group'; if (name) part.setAttribute('aria-labelledby', `m-g${g}`);
    part.innerHTML = `${name ? `<h2 id="m-g${g}">${name}</h2>` : ''}<div class="m-card">${rows.map((r) => `<button type="button" class="m-set" data-go="${r.id}"${r.say ? ` aria-label="${r.say}"` : ''}><span class="m-chip">${icon(r.icon, 22)}</span><span class="m-say"><b>${r.title}${r.beta ? ' <i>실험</i>' : ''}</b></span><span class="m-val">${value[r.id] || ''}</span>${icon('chevron', 18)}</button>`).join('')}</div>`;
    return part;
  }));
  box.onclick = (e) => { const b = e.target.closest('[data-go]'); if (b) run(b.dataset.go); };
}
