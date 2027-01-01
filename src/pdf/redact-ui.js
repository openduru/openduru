// '가리고 저장' 창: 낱말을 찾아 한꺼번에 표시하고, 표시한 곳을 없앤 새 PDF를 저장한다.
import { dialog } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';

export async function redactDialog({ adapter: a, notify, status, afterMark, saveBytes, name }) {
  const count = () => a.entries.reduce((n, e) => n + (e.marks || []).filter((m) => m.type === 'rd').length, 0);
  const d = dialog('가리고 저장', `<p>표시한 곳의 내용을 없앤 새 PDF를 저장합니다.</p>
    <p class="rd-n" role="status"></p>
    <div class="rd-find"><input type="text" maxlength="200" placeholder="이름, 전화번호 등" aria-label="모두 가릴 글" /><button data-a="find" data-icon="find">찾아서 표시</button></div>
    <footer><div class="odc-ptext" role="status"></div><button data-act="close">취소</button><button class="primary" data-act="go" data-icon="redactsave">가리고 저장</button></footer>`);
  applyIcons(d.box);
  const input = d.$('.rd-find input'), go = d.$('[data-act=go]'), show = () => { const n = count(); d.$('.rd-n').textContent = n ? `표시한 곳 ${n}군데` : '표시한 곳 없음'; go.disabled = !n; };
  show(); (count() ? go : input).focus();
  const find = () => d.work(async (job) => {
    const q = input.value.trim(); if (!q) { input.focus(); return; } const jobs = new Map(); let n = 0; job.progress(0, '찾는 중');
    for (let i = 0; i < a.pageCount(); i++) { const hits = await job.wait(a.redactHits(i, q)), had = JSON.stringify((a.entries[i].marks || []).filter((m) => m.type === 'rd').map((m) => m.quads)), fresh = hits.filter((h) => !had.includes(JSON.stringify(h))); n += hits.length; if (fresh.length) jobs.set(i, { marks: [...(a.entries[i].marks || []), ...fresh.map((quads) => ({ type: 'rd', color: '#000000', quads }))] }); }
    if (jobs.size) { a.patch(jobs); afterMark([...jobs.keys()]); } d.progress(0, n ? `‘${q}’ ${n}군데를 표시했습니다` : `‘${q}’을(를) 찾지 못했습니다. (그림 속의 글 제외)`);
  }, (e) => { console.warn(e); notify(`찾지 못했습니다.\n${e.message}`); }, d.$('[data-a=find]')).then(() => { if (d.back.isConnected) { show(); input.select(); } });
  d.$('[data-a=find]').onclick = find; input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); find(); } });
  go.onclick = () => d.work(async (job) => {
    job.progress(0, '없애고 확인하는 중'); await new Promise((r) => { setTimeout(r, 30); });
    const r = await job.wait(a.redacted()); d.close();
    if (!(await saveBytes(r.bytes, `${name()} (가림).pdf`))) return; status('가린 PDF를 저장했습니다');
    const p = (l) => `${l.slice(0, 12).map((i) => i + 1).join(', ')}${l.length > 12 ? ' …' : ''}쪽`, say = ['가린 PDF를 저장했습니다.']; if (r.images.length) say.push(`${p(r.images)}은 쪽 전체를 그림으로 바꿨습니다.`); if (r.again.length) say.push(`가린 글과 같은 글이 ${p(r.again)}에 남아 있습니다.`); notify(say.join('\n\n'));
  }, (e) => { console.warn(e); notify(`가리지 못했습니다.\n${e.message}`); }, go);
}
