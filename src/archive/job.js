// 탐색기 오른쪽 단추 메뉴에서 온 일(src-tauri의 run_job). 앱을 다 띄우지 않고 작은 창 하나로 하고, 끝나면 스스로 닫는다.
import { either } from '../i18n/index.js';
import '../style.css';
import './view.css';
import './job.css';
import { APP_NAME } from '../app-name.js';
import { sizeText } from '../platform.js';
import { askChoice, askPassword, dialog, esc } from '../ui/dialog.js';
import { whyText } from './client.js';
import { checkAll, extractTo, trimEnd } from './extract.js';
import { freeName, guessName, listPaths, openPack, packTo } from './pack-ui.js';
import { openHash } from './hash-ui.js';
import { isLaterVolume } from './names.js';
import { openArchive } from './view.js';
import { readOptions } from './options.js';
import { taskbar } from '../ui/taskbar.js';

const T = window.__TAURI__, win = T.window.getCurrentWindow(), $ = (s) => document.querySelector(s);
const nameOf = (p) => p.split(/[\\/]/).pop(), dirOf = (p) => trimEnd(p.slice(0, p.length - nameOf(p).length));
const TITLE = { here: '압축 풀기', folder: '압축 풀기', smart: '압축 풀기', unpack: '압축 풀기', test: '압축 파일 검사', zip: '압축하기', each: '하나씩 압축하기', pack: '새로 압축', hash: '체크섬' };
let theme = 'system'; try { theme = JSON.parse(localStorage.getItem('openduru.settings') || '{}').theme || theme; } catch { /* 처음 */ }
document.documentElement.dataset.theme = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';

const room = async (w, h) => { await win.setSize(new T.dpi.LogicalSize(w, h)).catch(() => {}); };
const small = () => room(460, 190);
/** 물을 때는 창을 키우고 앞으로 가져온다 */
const asking = (fn, w = 480, h = 300) => async (...a) => { await room(w, h); await win.setFocus().catch(() => {}); try { return await fn(...a); } finally { await small(); } };
const ask = asking(askChoice), password = asking(askPassword);
const quit = () => win.destroy();
let stopped = false, stopNow = null;
const bar = (frac, text) => { taskbar(frac); $('#job .oar-gauge i').style.width = `${Math.round(frac * 100)}%`; $('#job-say').textContent = text; };
const step = (head = '') => (s) => bar(s.total ? s.at / s.total : 0, `${head}${s.total ? `${Math.floor((s.at / s.total) * 100)}% · ${sizeText(s.at)} / ${sizeText(s.total)} ` : ''}${(s.name || '').split('/').pop()}`);
const say = async (title, text) => { taskbar(null); await room(480, 300); await win.setFocus().catch(() => {}); await askChoice({ title, text, focus: 'cancel', buttons: [{ a: 'cancel', label: '닫기', primary: true }] }); };
const showFolder = (path) => T.core.invoke('show_folder', { path });
$('#job-stop').onclick = () => { stopped = true; $('#job-say').textContent = '멈추는 중'; stopNow?.(); };
win.onCloseRequested?.((e) => { if (stopNow && !stopped) { e.preventDefault(); $('#job-stop').click(); } });

/** 압축 파일마다 하나씩. each(arc, k, o)가 까닭을 돌려주면 끝에 모아 알린다 */
async function forArchives(paths, each) {
  const list = paths.filter((p) => !isLaterVolume(nameOf(p)) || !paths.some((q) => q !== p && !isLaterVolume(nameOf(q)))), bad = [], o = readOptions();
  for (const [k, path] of list.entries()) {
    if (stopped) break;
    $('#job-name').textContent = `${list.length > 1 ? `(${k + 1}/${list.length}) ` : ''}${nameOf(path)}`; bar(0, '여는 중');
    let arc = null;
    try {
      arc = await openArchive({ path, name: nameOf(path), busy: () => {}, password });
      if (!arc) { bad.push(`${nameOf(path)}: 암호를 넣지 않아 취소했습니다.`); continue; }
      stopNow = () => arc.stop();
      const r = await each(arc, o); if (r) bad.push(r);
    } catch (e) { if (e.code === 'stopped') break; bad.push(`${nameOf(path)}: ${e.code ? whyText(e) : e.message || e}`); } finally { stopNow = null; arc?.close(); }
  }
  return bad;
}
async function unpackAll(paths, where, base0 = null, more = {}) {
  const roots = [];
  const bad = await forArchives(paths, async (arc, o) => {
    const r = await extractTo(arc, arc.entries.map((_, i) => i), { base: base0 || arc.dir, where, opts: { ...o, ...more }, step: step(), ask, password });
    if (!r) return null;
    if (r.done) roots.push(r.root);
    return r.failed.length || !r.done || r.lines.length > 1 ? `${arc.name}\n${r.lines.join('\n')}` : null;
  });
  const o = { ...readOptions(), ...more };
  if (roots.length && o.openAfter) await showFolder(roots.length === 1 ? roots[0] : dirOf(roots[0]));
  if (bad.length) await say('압축 풀기', bad.join('\n\n'));
}
/** '두루두루로 풀기…': 풀 자리와 방법을 고르는 창 */
async function unpackDialog(paths) {
  const o = readOptions(); let base = dirOf(paths[0]);
  const pickOf = (v, now, t) => `<label class="chk"><input type="radio" name="w" value="${v}" ${v === now ? 'checked' : ''} /> ${t}</label>`, where = o.where === 'ask' ? 'smart' : o.where;
  await room(560, 460);
  return new Promise((done) => {
    const d = dialog('압축 풀기', `<p class="oar-what">${esc(paths.length === 1 ? nameOf(paths[0]) : `${nameOf(paths[0])} 등 ${paths.length}개`)}</p><div class="odc-opts">
      <span class="k">풀 폴더</span><div class="row"><span class="oar-dir grow"></span><button data-act="dir">${either('바꾸기', 'Change')}</button></div>
      <span class="k">방법</span><div class="oar-ways">${pickOf('smart', where, '필요할 때만 새 폴더')}${pickOf('folder', where, '파일 이름의 폴더에')}${pickOf('here', where, '고른 폴더')}</div>
      <label class="k" for="job-same">같은 이름</label><div class="row"><select id="job-same" class="grow">${[['ask', '물어보기'], ['number', '번호를 붙여 둘 다 두기'], ['over', '덮어쓰기'], ['skip', '있는 것은 건너뛰기']].map(([v, t]) => `<option value="${v}" ${v === o.same ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <span class="k"></span><div class="row"><label class="chk"><input type="checkbox" id="job-open" ${o.openAfter ? 'checked' : ''} /> 다 풀면 폴더 열기</label></div></div>
      <footer><span class="grow"></span><button data-act="close">취소</button><button class="primary" data-act="go">풀기</button></footer>`);
    d.box.classList.add('oar-pack');
    const draw = () => { d.$('.oar-dir').textContent = base; d.$('.oar-dir').title = base; };
    let go = false; draw();
    d.onclose = () => { if (!go) done(null); };
    d.$('[data-act="dir"]').onclick = async () => { const p = await T.dialog.open({ directory: true, multiple: false, title: '풀 폴더 고르기', defaultPath: base }); if (typeof p === 'string') { base = p; draw(); } };
    d.$('[data-act="go"]').onclick = () => { go = true; const r = { base, where: d.$('[name="w"]:checked').value, same: d.$('#job-same').value, openAfter: d.$('#job-open').checked }; d.close(); done(r); };
    d.$('[data-act="go"]').focus();
  });
}
/** 묻지 않고 바로 압축한다. sets: 묶음마다의 자리들 */
async function packNow(sets) {
  const o = readOptions(), bad = []; let last = '';
  for (const [k, paths] of sets.entries()) {
    if (stopped) break;
    const { items, more } = await listPaths(paths, o), dir = dirOf(paths[0]), name = await freeName(dir, guessName(items.length ? items : [{ name: nameOf(paths[0]) }]), 'zip'), stop = {};
    if (!items.length) { bad.push(`${nameOf(paths[0])}: 압축할 파일이 없습니다.`); continue; }
    if (more) { bad.push('파일이 20만 개를 넘어 압축하지 않았습니다.'); continue; }
    $('#job-name').textContent = `${sets.length > 1 ? `(${k + 1}/${sets.length}) ` : ''}${name}.zip`;
    stopNow = () => stop.now?.();
    try {
      const r = await packTo({ dir, name, kind: 'zip', level: o.level, items, test: o.test }, step(), stop, null);
      last = r.out; if (r.failed.length) bad.push(`${name}.zip: ${r.failed.length}개는 읽지 못해 뺐습니다.\n${r.failed.slice(0, 5).map(([n, c]) => `· ${n}: ${whyText({ code: 'disk', message: c })}`).join('\n')}`);
    } catch (e) { if (e.code === 'stopped') break; bad.push(`${name}.zip: ${e.code ? whyText(e) : e.message || e}`); } finally { stopNow = null; }
  }
  if (bad.length) await say('압축하기', bad.join('\n\n'));
  return last;
}

async function main() {
  const job = await T.core.invoke('job_take');
  if (!job) { await quit(); return; }
  const { what, paths } = job;
  $('#job h1').textContent = TITLE[what] || ''; await win.setTitle(`${TITLE[what]} - ${APP_NAME}`).catch(() => {});
  $('#job').hidden = !['here', 'folder', 'smart', 'test', 'zip', 'each'].includes(what);
  await win.show(); await win.setFocus().catch(() => {});
  if (['here', 'folder', 'smart'].includes(what)) await unpackAll(paths, what);
  else if (what === 'unpack') {
    const r = await unpackDialog(paths);
    if (r) { await small(); $('#job').hidden = false; await unpackAll(paths, r.where, r.base, { same: r.same, openAfter: r.openAfter }); }
  } else if (what === 'test') {
    const good = [], bad = await forArchives(paths, async (arc) => { const r = await checkAll(arc, arc.entries.map((_, i) => i), { step: step(), password }); if (!r) return null; if (r.ok) { good.push(`${arc.name}: ${r.text}`); return null; } return `${arc.name}\n${r.text}`; });
    if (good.length || bad.length) await say(bad.length ? '문제 있음' : '이상 없음', [...bad, ...good].join('\n\n'));
  } else if (what === 'zip') await packNow([paths]);
  else if (what === 'each') await packNow(paths.map((p) => [p]));
  else if (what === 'pack') { await room(600, 680); await new Promise((done) => openPack({ notify: (t) => askChoice({ title: '새로 압축', text: t, buttons: [{ a: 'cancel', label: '닫기', primary: true }] }), onclose: done }, paths)); }
  else if (what === 'hash') { await room(720, 460); await new Promise((done) => { openHash(paths, { notify: (t) => say('체크섬', t).then(done), onclose: done }); }); }
  await quit();
}
main().catch(async (e) => { console.error(e); await win.show(); await say('오류', e.code ? whyText(e) : String(e?.message || e)); await quit(); });
