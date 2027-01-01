// 만든 앱에서 글자 하나와 되돌리기의 시간을 잰다:
//   node tools/perf/measure.mjs <앱 폴더(dist)> <문서.hwpx> [번 수, 처음 값 10] [--memory] [--json]
// --memory: 여닫기를 되풀이하며 남은 blob 주소와 메모리를 본다. --json: 잰 값을 하나하나 그대로 낸다
// 보일 때까지: 글쇠가 눌린 때부터 커서가 있는 쪽이 바뀌고 그 화면을 내보낼 때까지.
// 뒤에 막는 시간: 보인 뒤 3.5초 동안 50ms를 넘긴 일들이 화면을 붙잡은 시간의 합.
// 하얘짐: 그사이 보이는 쪽이나 쪽 목록에 그림이 없던 화면 수.
import { pathToFileURL } from 'node:url';
import { openApp, sleep, until } from './browser.mjs';

// 앱보다 먼저 들어가 재는 것들
const INJECT = `(() => {
  const P = window.__perf = { urls: new Set(), long: [], draws: 0 };
  const make = URL.createObjectURL, drop = URL.revokeObjectURL;
  URL.createObjectURL = (b) => { const u = make.call(URL, b); P.urls.add(u); return u; };
  URL.revokeObjectURL = (u) => { P.urls.delete(u); return drop.call(URL, u); };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) P.long.push([e.startTime, e.startTime + e.duration]); }).observe({ type: 'longtask', buffered: true });
  // 쪽 위에 얹는 커서·선택 따위인가. 편집 중에는 body에도 od-로 시작하는 이름이 붙으니 쪽 안에서만 본다
  const ours = (n) => { const e = n.nodeType === 1 ? n : n.parentElement; return !e || !!e.closest('#pages .page [class*="od-"]') || (!e.isConnected && (e.getAttribute('class') || '').includes('od-')); };
  P.arm = (page) => {
    P.from = P.shown = P.changed = 0; P.blankPages = P.blankThumbs = 0;
    const el = document.querySelectorAll('#pages .page')[page], view = document.getElementById('viewer').getBoundingClientRect(), side = document.getElementById('sidebar').getBoundingClientRect();
    const start = (e) => { P.from ||= e.timeStamp; };
    for (const t of ['keydown', 'beforeinput', 'input']) window.addEventListener(t, start, { capture: true });
    const seen = new MutationObserver((list) => {
      if (!P.from || P.changed || !list.some((m) => (m.type === 'childList' ? [...m.addedNodes].some((n) => !ours(n)) : !ours(m.target)))) return;
      P.changed = performance.now();
      requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => { P.shown = performance.now(); }; c.port2.postMessage(0); });
    });
    seen.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['d', 'x', 'y', 'transform', 'href', 'width'] });
    const inside = (b, r) => b.bottom > r.top && b.top < r.bottom && b.width > 0;
    let on = true;
    const look = () => { if (!on) return;
      if ([...document.querySelectorAll('#pages .page')].some((p) => inside(p.getBoundingClientRect(), view) && !p.querySelector('svg:not(.od-sel)'))) P.blankPages++;
      const thumbs = [...document.querySelectorAll('#sidebar .thumb')];
      if (!thumbs.length || thumbs.some((t) => inside(t.getBoundingClientRect(), side) && !t.querySelector('img')?.naturalWidth)) P.blankThumbs++;
      requestAnimationFrame(look); };
    requestAnimationFrame(look);
    P.stop = () => { on = false; seen.disconnect(); for (const t of ['keydown', 'beforeinput', 'input']) window.removeEventListener(t, start, { capture: true }); };
  };
  P.read = () => {
    P.stop();
    const blocked = P.long.reduce((n, [a, b]) => n + Math.max(0, b - Math.max(a, P.shown)), 0);
    return { shown: P.shown - P.from, blocked, draws: P.draws, blankPages: P.blankPages, blankThumbs: P.blankThumbs };
  };
  P.count = () => { let proto = Object.getPrototypeOf(__openduru.adapter.doc);
    if (proto.__counted) return; proto.__counted = true;
    for (const k of Object.getOwnPropertyNames(proto)) if (/^renderPageSvg/.test(k)) { const f = proto[k]; proto[k] = function (...a) { P.draws++; return f.apply(this, a); }; } };
})();`;

export const middle = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** 사진이 있는 쪽의 글 문단에 커서를 둔다 → 그 쪽 번호. kind: 'one' 한 줄 문단, 'many' 여러 줄 문단 */
export async function putCaret(app, kind = 'many', wantPage = 2) {
  const spot = await app.js(`(() => { const d = __openduru.adapter.doc, n = d.getParagraphCount(0), pages = __openduru.adapter.pageCount();
    for (let want = Math.min(${wantPage}, pages - 1); want >= 0; want--) for (let p = 0; p < n; p++) { const len = d.getParagraphLength(0, p); if (len < 12) continue; let r = null, end = null; try { r = JSON.parse(d.getCursorRect(0, p, 10)); end = JSON.parse(d.getCursorRect(0, p, len)); } catch { continue; } if (r.pageIndex === want && end.pageIndex === want && (Math.abs(end.y - r.y) < 2) === ${kind === 'one'}) return { para: p, page: want }; }
    return null; })()`);
  if (!spot) throw new Error('글을 칠 문단을 찾지 못했어요.');
  await app.js(`document.querySelectorAll('#pages .page')[${spot.page}].scrollIntoView({ block: 'start' })`);
  await sleep(1500);
  const at = await app.js(`(() => { const r = JSON.parse(__openduru.adapter.doc.getCursorRect(0, ${spot.para}, 10)), el = document.querySelectorAll('#pages .page')[r.pageIndex], v = document.getElementById('viewer').getBoundingClientRect(), k = () => el.getBoundingClientRect().width / __openduru.adapter.pageSize(r.pageIndex).width;
    const y = el.getBoundingClientRect().top + r.y * k(); if (y < v.top + 40 || y > v.bottom - 40) document.getElementById('viewer').scrollTop += y - (v.top + v.height / 2);
    const b = el.getBoundingClientRect(); return [b.left + (r.x + 0.5) * k(), b.top + (r.y + r.height / 2) * k()]; })()`);
  await sleep(1000);
  await app.click(...at);
  await until(() => app.js(`!!document.querySelector('#pages .od-caret') && document.activeElement?.className?.includes('od-input')`), '커서 두기', 10000);
  await sleep(1500);
  return spot.page;
}

async function once(app, page, act) {
  await app.js(`__perf.long.length = 0; __perf.draws = 0; __perf.arm(${page})`);
  await act();
  await until(() => app.js(`__perf.shown > 0`), '바뀐 화면', 30000);
  await sleep(3500);
  return app.js(`__perf.read()`);
}

export const KINDS = [['one', '한 줄 문단'], ['many', '여러 줄 문단']];
/** → { one: { type, undo }, many: { type, undo }, errors } */
export async function measure(dist, doc, times = 10) {
  const app = await openApp(dist, { inject: INJECT });
  try {
    await app.open(doc); await app.js(`__perf.count()`);
    const got = { errors: app.errors };
    for (const [kind] of KINDS) {
      const page = await putCaret(app, kind), type = [], undo = [];
      for (let i = 0; i <= times; i++) { // 첫 번은 몸풀기라 세지 않는다
        const a = await once(app, page, () => app.send('Input.insertText', { text: '가' }));
        const b = await once(app, page, () => app.key('z', 'KeyZ', 90, 2));
        if (i) { type.push(a); undo.push(b); }
      }
      got[kind] = { type, undo };
    }
    return got;
  } finally { await app.close(); }
}

/** 문서를 여닫기를 되풀이하며 남은 blob 주소와 메모리를 본다 */
export async function memory(dist, doc, times = 8) {
  const app = await openApp(dist, { inject: INJECT }), rows = [];
  try {
    for (let i = 0; i < times; i++) {
      await app.open(doc);
      await app.js(`document.querySelector('#tablist .tab-x').click()`);
      await until(() => app.js(`!__openduru.adapter`), '문서 닫기', 15000);
      await sleep(1500); await app.send('HeapProfiler.collectGarbage'); await sleep(300);
      const { usedSize } = await app.send('Runtime.getHeapUsage');
      rows.push({ urls: await app.js(`__perf.urls.size`), heapMB: Math.round(usedSize / 1048576) });
    }
    return rows;
  } finally { await app.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2).filter((a) => a !== '--memory' && a !== '--json'), [dist, doc, times] = args;
  if (!dist || !doc) { console.log('node tools/perf/measure.mjs <앱 폴더(dist)> <문서.hwpx> [번 수] [--memory] [--json]'); process.exit(1); }
  if (process.argv.includes('--memory')) console.table(await memory(dist, doc, Number(times || 8)));
  else {
    const r = await measure(dist, doc, Number(times || 10));
    if (process.argv.includes('--json')) console.log(JSON.stringify(r));
    else for (const [kind, title] of KINDS) for (const [name, list] of [['글자 하나', r[kind].type], ['되돌리기', r[kind].undo]]) console.log(`${title}, ${name}: 보일 때까지 ${Math.round(middle(list.map((x) => x.shown)))}ms(가장 길 때 ${Math.round(Math.max(...list.map((x) => x.shown)))}), 뒤에 막는 시간 ${Math.round(middle(list.map((x) => x.blocked)))}ms, 그리기 ${middle(list.map((x) => x.draws))}번, 하얘진 화면 쪽 ${Math.max(...list.map((x) => x.blankPages))} · 목록 ${Math.max(...list.map((x) => x.blankThumbs))}`);
    if (r.errors.length) console.error('오류:', r.errors);
  }
}
