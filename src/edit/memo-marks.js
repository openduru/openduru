// 메모가 달린 글에 옅은 바탕을, 쪽 오른쪽 여백에 작은 쪽지를 얹는다. 쪽지를 누르면 메모 창이 열린다.
import { memos } from './insert-ops.js';

export class MemoMarks {
  show = { on: true, line: true }; // 보기 탭의 '모든 메모 표시', '메모 안내선 표시'
  constructor(editor, open) { this.ed = editor; this.open = open; this.at = -1; this.list = []; }
  #all() {
    const { ops } = this.ed;
    if (this.at !== ops.version || this.ops !== ops) { this.at = ops.version; this.ops = ops; this.list = memos(ops); }
    return this.list;
  }
  paint(page, el, pct, size) {
    if (!this.show.on) return;
    let low = -Infinity;
    for (const m of this.#all()) {
      if (m.parentId != null) continue;
      let rects = [];
      if (m.a) { try { rects = (this.ed.ops.selectionRects(m.a, m.b) || []).filter((r) => r.pageIndex === page); } catch { /* 자리 없이 */ } if (!rects.length) continue; } else if (m.page !== page) continue;
      for (const r of rects) {
        const s = document.createElement('i');
        s.className = 'od-memo-text';
        Object.assign(s.style, { left: pct(r.x, size.width), top: pct(r.y, size.height), width: pct(r.width, size.width), height: pct(r.height, size.height) });
        el.append(s);
      }
      const y = Math.max(rects[0]?.y ?? 40, low + 22), b = document.createElement('button');
      low = y;
      b.type = 'button'; b.className = 'od-memo'; b.tabIndex = -1;
      b.title = `${m.author ? `${m.author}: ` : ''}${m.text}`; b.setAttribute('aria-label', `메모 ${b.title}`);
      b.style.top = pct(y, size.height);
      b.textContent = m.text.split('\n')[0];
      for (const k of ['pointerdown', 'pointerup', 'dblclick']) b.addEventListener(k, (e) => e.stopPropagation());
      b.addEventListener('click', (e) => { e.stopPropagation(); this.open(m); });
      el.append(b);
      const r = rects.at(-1);
      if (this.show.line && r) { // 글 끝에서 쪽지까지 이은 줄
        const x = r.x + r.width, x1 = size.width * 0.89, y0 = r.y + r.height, y1 = y + 10;
        if (x < x1) el.insertAdjacentHTML('beforeend', `<svg class="od-memo-line" viewBox="0 0 ${size.width} ${size.height}" preserveAspectRatio="none" aria-hidden="true"><path d="M${x} ${y0}H${Math.max(x, x1 - 14)}L${x1} ${y1}"/></svg>`);
      }
    }
  }
}
