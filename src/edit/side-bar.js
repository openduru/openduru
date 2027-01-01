// 머리말·꼬리말·각주·미주를 고치는 동안 그 자리에 두는 점선 틀과 작은 단추 줄
import { isNote } from './side-ops.js';

const NAME = { header: '머리말', footer: '꼬리말', footnote: '각주', endnote: '미주' };
const PAGES = ['양 쪽', '짝수 쪽', '홀수 쪽'];
const masterName = (b) => `바탕쪽 · ${b.master === 'last' ? '구역의 마지막 쪽' : PAGES[b.master]}`;

export class SideBar {
  constructor(editor) { this.ed = editor; }

  /** 틀의 자리(쪽 안 문서 px) */
  #area(page) {
    const ed = this.ed, c = ed.caret, b = c.box;
    if (b.master != null) { const i = JSON.parse(ed.adapter.doc.getPageInfo(page)); return { x: i.marginLeft, y: i.marginTop, w: i.width - i.marginLeft - i.marginRight, h: i.height - i.marginTop - i.marginBottom }; }
    if (!isNote(b)) {
      try { const i = JSON.parse(ed.adapter.doc.getPageInfo(page)), a = b.kind === 'header' ? i.headerArea : i.footerArea; if (a?.width) return { x: a.x, y: a.y, w: a.width, h: a.height }; } catch { /* 아래로 */ }
    }
    const ls = ed.ops.side.lines(c, ed.ops.version).filter((l) => l.page === page);
    if (!ls.length) return null;
    const i = ed.adapter.pageSize(page), y = Math.min(...ls.map((l) => l.y)), x = Math.min(...ls.map((l) => l.at[0][1]));
    return { x: Math.min(x, i.width * 0.15) - 4, y: y - 3, w: i.width * 0.7, h: Math.max(...ls.map((l) => l.y + l.h)) - y + 6 };
  }

  paint(page, el, pct, size) {
    const a = this.#area(page), b = this.ed.caret.box;
    if (!a) return;
    const box = document.createElement('div');
    box.className = `od-side ${b.master != null ? 'master' : b.kind}`;
    Object.assign(box.style, { left: pct(a.x, size.width), top: pct(a.y, size.height), width: pct(a.w, size.width), height: pct(a.h, size.height) });
    const bar = document.createElement('div');
    bar.className = 'od-side-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', `${b.master != null ? '바탕쪽' : NAME[b.kind]} 고치기`);
    const name = document.createElement('b');
    name.textContent = b.master != null ? masterName(b) : isNote(b) ? NAME[b.kind] : `${NAME[b.kind]} · ${PAGES[b.apply] || PAGES[0]}`;
    bar.append(name);
    const add = (label, title, fn) => { const t = document.createElement('button'); t.type = 'button'; t.textContent = label; t.title = title; t.addEventListener('click', fn); bar.append(t); };
    if (!isNote(b)) {
      add('쪽 번호', '커서 자리에 쪽 번호 넣기', () => this.ed.sideField(1));
      add('전체 쪽수', '커서 자리에 전체 쪽수 넣기', () => this.ed.sideField(2));
    }
    if (isNote(b)) add(b.kind === 'footnote' ? '미주로' : '각주로', '각주와 미주를 서로 바꾸기', () => this.ed.onCommand('note-convert'));
    if (b.master != null) add('개체 꺼내기', '개체 꺼내기', () => this.ed.onCommand('from-master'));
    add('지우기', `${b.master != null ? '바탕쪽' : NAME[b.kind]} 지우기`, () => this.ed.removeSide());
    add('닫기', '본문으로 돌아가기 (Shift+Esc)', () => this.ed.leaveSide());
    for (const k of ['pointerdown', 'pointerup', 'dblclick', 'contextmenu']) bar.addEventListener(k, (e) => e.stopPropagation()); // 쪽을 누른 것으로 여기지 않게
    box.append(bar);
    el.append(box);
  }
}
