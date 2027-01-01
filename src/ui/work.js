// 시간이 걸리는 일 하나. 하는 동안 누른 단추에 도는 표시를 넣고, 닫기와 파일 빼기를 누르면 그 자리에서 멈춘다.
// 모든 창이 이것을 함께 쓴다: 도구 창은 dialog.js의 d.work(), 틀이 다른 창은 startWork().
import { taskbar } from './taskbar.js';

/** 사람이 멈춘 일. 오류로 알리지 않는다 */
export class Stopped extends Error { constructor() { super('작업을 멈췄습니다.'); this.name = 'Stopped'; this.code = 'stopped'; } }

/** 도는 표시를 켜고 끈다. 글은 그대로 두고 그림 자리에서 돈다(tools.css의 .spin) */
export function spin(btn, on) {
  if (!btn) return;
  btn.classList.toggle('spin', on);
  if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
}

/**
 * 멈출 수 있는 일감 { signal, stopped, stop(), check(), progress(얼마나, 글), wait(약속) }.
 * 일을 하는 쪽은 한 걸음마다, 특히 파일을 쓰기 바로 전에 check()를 부른다. 멈췄으면 Stopped가 나 하던 일이 풀린다
 */
export function newJob(show = () => {}) {
  const ac = new AbortController();
  const job = {
    signal: ac.signal,
    get stopped() { return ac.signal.aborted; },
    stop() { ac.abort(); },
    check() { if (ac.signal.aborted) throw new Stopped(); },
    progress(frac, text) { job.check(); show(frac, text); },
    /** 기다린 뒤 멈췄는지 본다 */
    async wait(p) { const v = await p; job.check(); return v; },
  };
  return job;
}

/** 일하는 동안에도 누를 수 있는 단추: 닫기와 파일 빼기 */
export const FREE = '[data-act="close"], [data-act="cancel"], [data-act="unpick"], [data-act="remove"], [data-act="clear"], [data-pick="clear"], [data-rm], [data-do="del"], [data-live]';

/**
 * 일을 시작한다 → { job, end() }. box 안의 다른 단추와 칸은 잠그고 btn에 도는 표시를 넣는다. end()는 여러 번 불러도 된다
 */
export function startWork(box, btn, show) {
  const off = [...box.querySelectorAll('button, input, select, textarea')].filter((b) => b !== btn && !b.disabled && !b.matches(FREE)), was = document.activeElement;
  const job = newJob((f, t) => { if (Number.isFinite(f)) taskbar(f); show?.(f, t); }); let over = false;
  for (const b of off) b.disabled = true;
  spin(btn, true);
  if (document.activeElement === document.body) (btn && !btn.disabled ? btn : box).focus?.({ preventScroll: true }); // 잠근 칸은 초점을 잃어 Esc가 듣지 않는다
  const end = () => {
    if (over) return; over = true; taskbar(null);
    for (const b of off) b.disabled = false; spin(btn, false);
    if (box.isConnected && document.activeElement === document.body) (was?.isConnected && !was.disabled && was !== document.body ? was : box).focus?.({ preventScroll: true });
  };
  return { job, end };
}
