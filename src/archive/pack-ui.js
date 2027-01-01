// 새로 압축 창: 고른 파일과 폴더를 ZIP·7Z·TGZ·TAR 하나로. 앱에서는 디스크에 바로 쓰고, 브라우저에서는 메모리에 만들어 내려받는다.
import { either } from '../i18n/index.js';
import './view.css';
import { isApp, readPath, saveBytes, sizeText } from '../platform.js';
import { askChoice, dialog, esc } from '../ui/dialog.js';
import { applyIcons } from '../ui/icons.js';
import { pack, whyText } from './client.js';
import { entryName, hasNative, NativeArchive, nativePack, outNames, place, whenOf } from './native.js';
import { trimEnd } from './extract.js';
import { readOptions, skipTest } from './options.js';
import { guessName, isJunk, isProgram, safePart } from './names.js';

export { guessName };

const tauri = () => window.__TAURI__;
const MOST = 1536 * 1024 * 1024; // 묶은 것을 메모리에 만들므로
const two = (n) => String(n).padStart(2, '0');
export const dateTag = (d = new Date()) => `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}`;
const KINDS = [['zip', 'ZIP'], ['7z', '7Z'], ['tgz', 'TGZ'], ['tar', 'TAR (압축 안 함)']];
const LEVELS = [['store', '압축 안 함'], ['fast', '빠르게'], ['normal', '보통'], ['best', '가장 작게']];
const SPLITS = [['0', '나누지 않음'], ['10', '10MB씩'], ['25', '25MB씩 (메일 붙임)'], ['100', '100MB씩'], ['700', '700MB씩'], ['2000', '2GB씩'], ['4000', '4GB씩 (USB)'], ['own', '직접 적기']];
const opts = (list, now) => list.map(([v, t]) => `<option value="${v}" ${v === now ? 'selected' : ''}>${esc(t)}</option>`).join('');
const slashOf = (p) => (p.includes('\\') ? '\\' : '/'), parentOf = (p) => trimEnd(p.replace(/[^\\/]*$/, ''));

/** 이 PC의 자리들을 묶을 목록으로: 설정에서 뺄 이름과 저절로 생긴 파일을 뺀다 */
export async function listPaths(paths, o = readOptions()) {
  const r = await tauri().core.invoke('pack_list', { paths }), skip = skipTest(o.skip);
  return { more: r.more, items: r.items.filter((x) => !skip(x.name) && !(o.skipJunk && isJunk(x.name))).map((x) => ({ ...x, time: x.time * 1000 })) };
}
/** 디스크에 묶는다. job: { dir, name, kind, level, password, oldLock, split(바이트), items } → { out, size, parts, failed } */
export async function packTo({ dir, name, kind, level, password = null, oldLock = false, split = 0, items, test = false }, step, stop, ask = askChoice) {
  const sl = slashOf(dir), at = (n) => `${dir.replace(/[\\/]+$/, '')}${sl}${n}.${kind}`; let out = at(name);
  if (ask && (await place(outNames(out, split, items))).some((x) => x.exists)) {
    const a = await ask({ title: '같은 이름의 파일', text: `${name}.${kind} 파일이 있습니다.`, focus: 'number', buttons: [{ a: 'number', label: '번호를 붙여 새로 만들기', primary: true }, { a: 'over', label: '덮어쓰기', danger: true }, { a: 'cancel', label: '취소' }] });
    if (a === 'cancel') return null;
    if (a === 'number') out = at(await freeName(dir, name, kind, split, items));
  }
  const r = await nativePack({ out, kind, level, password, oldLock, split, items: items.map((x) => ({ name: entryName(x.name), path: x.path, size: x.size, dir: x.dir, when: whenOf(x.time) })) }, step, stop);
  if (test) {
    const a = new NativeArchive(r.parts, r.parts[0].split(/[\\/]/).pop());
    try { await a.open(password); const c = await a.check(a.entries.map((e, i) => (e.dir ? -1 : i)).filter((i) => i >= 0), step); if (c.failed.length) throw Object.assign(new Error(), { code: 'damaged' }); } finally { a.close(); }
  }
  return { ...r, out: r.parts[0] };
}
export async function freeName(dir, name, kind, split = 0, items = []) {
  const at = (n) => `${dir.replace(/[\\/]+$/, '')}${slashOf(dir)}${n < 2 ? name : `${name} (${n})`}.${kind}`;
  for (let n = 1; ; n++) if (!(await place(outNames(at(n), split, items))).some((x) => x.exists)) return n < 2 ? name : `${name} (${n})`;
}

/** ctx: notify, status, onclose?. first: 처음부터 넣을 자리들(앱) */
export function openPack(ctx, first = []) {
  const native = hasNative(), o = readOptions();
  let items = [], seq = 0, dir = ''; // { id, name(묶음 속 자리), size, time, dir, path? | file? }
  const d = dialog('새로 압축', `<div class="odc-list" tabindex="0" aria-label="압축할 파일"><div class="odc-empty"><div class="odc-pick">
      <button class="odc-pickbtn" data-act="files" data-icon="open"><b>파일 고르기</b></button>${isApp() ? '<span class="odc-pick-sep" aria-hidden="true"></span><button class="odc-pickbtn" data-act="folder" data-icon="archive"><b>폴더 고르기</b></button>' : ''}</div>
      <span class="odc-empty-hint">또는 여기에 끌어다 놓기</span></div><ul></ul></div>
    <div class="odc-listbar" hidden><button data-act="files" data-icon="addfile">파일 추가</button>${isApp() ? '<button data-act="folder" data-icon="folderadd">폴더 추가</button>' : ''}<button data-act="clear" data-icon="clear">비우기</button><span class="grow"></span><span class="odc-count"></span></div>
    <div class="odc-opts">
      <label class="k" for="oar-name">이름</label><div class="row"><input type="text" id="oar-name" class="grow" value="" spellcheck="false" /><label class="chk"><input type="checkbox" class="oar-date" /> 오늘 날짜 붙이기</label></div>
      ${native ? '<span class="k">저장할 폴더</span><div class="row"><span class="oar-dir grow"></span><button data-act="dir" data-icon="open">' + either('바꾸기', 'Change') + '</button></div>' : ''}
      <label class="k" for="oar-kind">형식</label><div class="row"><select id="oar-kind" class="grow">${opts(KINDS, o.kind)}</select><select id="oar-level" class="grow" aria-label="압축 정도">${opts(LEVELS, o.level)}</select></div>
      <label class="k" for="oar-pw">암호</label><div class="row"><input type="password" id="oar-pw" class="grow" placeholder="없음" autocomplete="new-password" /><input type="password" class="oar-pw2 grow" placeholder="한 번 더" autocomplete="new-password" hidden /></div>
      <span class="oar-old-k" hidden></span><div class="row oar-old-row" hidden><label class="chk"><input type="checkbox" class="oar-old" /> 윈도우 탐색기로 풀 수 있는 옛 방식 암호</label></div>
      ${native ? `<label class="k" for="oar-split">나누기</label><div class="row"><select id="oar-split" class="grow">${opts(SPLITS, '0')}</select><label class="chk oar-own" hidden><input type="number" class="oar-mb" min="1" max="100000" value="50" /> MB씩</label></div>
      <span class="k">${either('확인', 'Verify')}</span><div class="row"><label class="chk"><input type="checkbox" class="oar-test" ${o.test ? 'checked' : ''} /> 압축한 뒤 검사하기</label></div>` : ''}
    </div>
    <p class="odt-hint oar-say"></p>
    <footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="close">닫기</button><button class="primary" data-act="go" data-icon="archive">압축하기</button></footer>`);
  d.box.classList.add('oar-pack');
  d.onclose = () => ctx.onclose?.();
  applyIcons(d.box);
  let named = false;
  const files = () => items.filter((x) => !x.dir), total = () => files().reduce((n, x) => n + x.size, 0), val = (s) => d.$(s)?.value;
  const draw = () => {
    d.$('.odc-empty').hidden = items.length > 0; d.$('.odc-listbar').hidden = !items.length;
    d.$('.odc-count').textContent = `${files().length.toLocaleString('ko-KR')}개 · ${sizeText(total())}`;
    d.$('ul').innerHTML = files().slice(0, 300).map((x) => `<li data-id="${x.id}"><span class="nm" title="${esc(x.path || x.name)}">${esc(x.name)}</span><span class="mt">${sizeText(x.size)}</span><button data-rm aria-label="빼기" title="목록에서 빼기">✕</button></li>`).join('') + (files().length > 300 ? `<li><span class="mt">그 밖에 ${(files().length - 300).toLocaleString('ko-KR')}개</span></li>` : '');
    if (!named) d.$('#oar-name').value = guessName(items);
    if (native) { const src = items.find((x) => x.path && !x.name.includes('/')); if (!dir && src) dir = parentOf(src.path) || src.path; d.$('.oar-dir').textContent = dir || '고른 파일과 같은 폴더'; d.$('.oar-dir').title = dir; }
    drawPw();
  };
  const drawPw = () => {
    const pw = !!val('#oar-pw'), kind = val('#oar-kind'), old = pw && kind === 'zip', can = kind === 'zip' || kind === '7z';
    d.$('#oar-pw').disabled = !can; d.$('#oar-level').disabled = kind === 'tar'; d.$('.oar-pw2').hidden = !pw || !can; d.$('.oar-old-k').hidden = d.$('.oar-old-row').hidden = !old;
    if (native) d.$('.oar-own').hidden = val('#oar-split') !== 'own';
    d.$('.oar-say').textContent = !can ? '이 형식에는 암호를 걸 수 없습니다.' : !pw ? '' : kind === '7z' ? '' : d.$('.oar-old').checked ? '옛 방식 암호는 쉽게 풀릴 수 있습니다.' : '파일 이름은 암호 없이도 보입니다.';
  };
  const add = (list) => {
    const have = new Set(items.map((x) => x.name.toLowerCase()));
    for (const f of list) {
      let name = f.name; const dot = name.lastIndexOf('.');
      if (items.some((x) => x.path && x.path === f.path)) continue;
      if (have.has(name.toLowerCase())) { if (f.dir) continue; for (let n = 2; have.has(name.toLowerCase()); n++) name = dot > 0 ? `${f.name.slice(0, dot)} (${n})${f.name.slice(dot)}` : `${f.name} (${n})`; }
      have.add(name.toLowerCase()); items.push({ ...f, name, id: ++seq });
    }
    draw();
  };
  const addPaths = async (paths) => {
    try {
      const r = await listPaths(paths, o);
      if (r.more) ctx.notify('파일이 너무 많아 일부만 넣었습니다.');
      const no = native ? [] : r.items.filter((x) => isProgram(x.name)); // 휴대 전화 앱의 화면은 프로그램 파일을 읽지 못한다
      if (no.length) ctx.notify(`읽지 못한 ${no.length}개를 뺐습니다.\n${no.slice(0, 5).map((x) => `· ${x.name}`).join('\n')}`);
      add(r.items.filter((x) => !no.includes(x)));
    } catch (e) { ctx.notify(`파일을 읽지 못했습니다.\n${e?.message || e}`); }
  };
  const addFiles = (list, folders) => add([...list].map((f, i) => ({ name: f.name, size: f.size, time: f.lastModified, file: f, folder: folders?.[i] })));
  d.dropPaths = (paths) => { if (!d.busy) addPaths(paths); };
  d.back.addEventListener('dragover', (e) => e.preventDefault());
  d.back.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (!d.busy && !isApp()) addFiles(e.dataTransfer?.files || []); });

  async function go() {
    const list = [...items], kind = val('#oar-kind'), level = val('#oar-level'), pw = d.$('#oar-pw').disabled ? '' : val('#oar-pw');
    if (!list.length) { ctx.notify('압축할 파일을 고르십시오.'); return; }
    if (pw && pw !== val('.oar-pw2')) { ctx.notify('두 암호가 다릅니다.'); d.$('.oar-pw2').focus(); return; }
    const split = !native ? 0 : (val('#oar-split') === 'own' ? Number(val('.oar-mb')) || 0 : Number(val('#oar-split'))) * 1048576;
    if (!native && total() > MOST) { ctx.notify(`한 번에 ${sizeText(MOST)}까지 압축할 수 있습니다.`); return; }
    const name = `${safePart(val('#oar-name')) || guessName(list)}${d.$('.oar-date').checked ? `_${dateTag()}` : ''}`, oldLock = !!pw && kind === 'zip' && d.$('.oar-old').checked, all = total() || 1;
    await d.work(async (job) => {
      const stop = {}; job.signal.addEventListener('abort', () => stop.now?.()); // 엔진이 멈추면 쓰던 파일은 엔진이 지운다
      const step = (frac, text) => { if (!job.stopped) d.progress(frac, text); };
      if (native) {
        const r = await packTo({ dir, name, kind, level, password: pw || null, oldLock, split, items: list, test: d.$('.oar-test').checked }, (s) => step(s.total ? s.at / s.total : 0, `${s.total ? Math.floor((s.at / s.total) * 100) : 0}% ${s.name.split('/').pop()}`), stop);
        if (!r) { step(0, ''); return; }
        const file = r.out.split(/[\\/]/).pop(), say = `${file}${r.parts.length > 1 ? ` 등 조각 ${r.parts.length}개` : ''}(${sizeText(r.size)})로 압축했습니다`;
        ctx.status?.(say); if (r.failed.length) ctx.notify(`${say}.\n${r.failed.length}개는 읽지 못해 뺐습니다.\n${r.failed.slice(0, 5).map(([n, c]) => `· ${n}: ${whyText({ code: 'disk', message: c })}`).join('\n')}`);
        if (job.stopped) return; d.close(); if (o.openAfter) tauri().core.invoke('show_folder', { path: dir }).catch(() => {});
        return;
      }
      let n = 0, spent = 0;
      const bytes = await pack(async () => {
        job.check(); const f = list[n++]; if (!f) return null;
        step(spent / all, `${n} / ${list.length} 압축하는 중`);
        const b = f.dir ? null : f.file ? new Uint8Array(await f.file.arrayBuffer()) : await readPath(f.path);
        spent += f.size;
        return { name: f.dir ? `${f.name}/` : f.name, bytes: b, time: f.time };
      }, { kind, level, password: pw || null, oldLock, stop });
      job.check(); const src = list.find((f) => f.path && !f.name.includes('/'));
      step(1, `${sizeText(all)} → ${sizeText(bytes.length)}`);
      const saved = await saveBytes(bytes, `${name}.${kind}`, src ? { defaultPath: src.path.slice(0, src.path.length - src.path.split(/[\\/]/).pop().length) + `${name}.${kind}` } : {});
      if (saved) { ctx.status?.(`파일 ${list.filter((f) => !f.dir).length}개를 ${name}.${kind}(${sizeText(bytes.length)})으로 압축했습니다`); if (!job.stopped) d.close(); } else step(0, '');
    }, (e) => { if (e.code !== 'stopped') ctx.notify(`압축하지 못했습니다.\n${e.code === 'crash' && !native ? '파일이 너무 큽니다.' : e.code ? whyText(e) : e.message || e}`); });
    if (d.back.isConnected) drawPw();
  }
  d.box.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act, rm = e.target.closest('[data-rm]');
    if (d.busy && !rm && act !== 'clear') return;
    if (rm || act === 'clear') d.stop();
    if (rm) { const id = Number(rm.closest('li').dataset.id); items = items.filter((x) => x.id !== id); if (!files().length) items = []; draw(); }
    if (act === 'clear') { items = []; dir = ''; draw(); }
    if (act === 'go') go();
    if (act === 'dir') { const p = await tauri().dialog.open({ directory: true, multiple: false, title: '저장할 폴더 고르기', defaultPath: dir || undefined }); if (typeof p === 'string') { dir = p; draw(); } }
    if (act === 'files' || act === 'folder') {
      if (isApp()) { const r = await tauri().dialog.open({ multiple: true, directory: act === 'folder', title: act === 'folder' ? '압축할 폴더 고르기' : '압축할 파일 고르기' }); if (r) addPaths([].concat(r)); return; }
      const inp = Object.assign(document.createElement('input'), { type: 'file', multiple: true }); inp.onchange = () => addFiles(inp.files, inp.folders); inp.click();
    }
  });
  d.$('#oar-name').addEventListener('input', () => { named = true; });
  for (const s of ['#oar-pw', '#oar-kind', '.oar-old', '#oar-split']) d.$(s)?.addEventListener('input', drawPw);
  draw();
  if (first.length) addPaths(first);
  return d;
}
