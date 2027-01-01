// 압축 파일 탭: 탐색기처럼 폴더로 들어가며 안을 보고, 바로 열고, 고른 것만 푼다. 단추는 도구 모음의 '압축' 탭(index.html의 data-arc)에 있다.
import { either } from '../i18n/index.js';
import './view.css';
import { isApp, readPath, sizeText, downloadBytes } from '../platform.js';
import { askChoice, askPassword, dialog, esc } from '../ui/dialog.js';
import { DOC_RE, outing } from '../drop.js';
import { icon, kindIcon, applyIcons } from '../ui/icons.js';
import { taskbar } from '../ui/taskbar.js';
import { kindArt } from '../ui/kind-art.js';
import { isMedia, mediaKind } from '../media/formats.js';
import { ArchiveClient, LIMIT, pack, whyText } from './client.js';
import { entryName, hasNative, NativeArchive, whenOf } from './native.js';
import { checkAll, extractTo, leftText, sizeOk, unlock } from './extract.js';
import { readOptions } from './options.js';
import { crumbs, extOfName, makeTree, rowsOf, under, upOf } from './tree.js';
import { formatOf, isArchive, isJunk, isProgram, planExtract, safePart, showName, stemOf, volumeName } from './names.js';

const tauri = () => window.__TAURI__;
const ROW = globalThis.matchMedia?.('(pointer: coarse)').matches ? 48 : 32; // 손가락으로 누르는 화면은 줄을 높인다
const WINDOWS = /Windows/.test(globalThis.navigator?.userAgent || '');
const NUM = (n) => n.toLocaleString('ko-KR');
const two = (n) => String(n).padStart(2, '0');
const timeText = (t) => { if (!t) return ''; const d = new Date(t); return isNaN(d) ? '' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
export const canOpen = (name) => DOC_RE.test(name) || isMedia(name) || isArchive(name);
const KIND = { hwp: '한글 문서', hwpx: '한글 문서', hml: '한글 문서', pdf: 'PDF 문서', doc: '워드 문서', docx: '워드 문서', xls: '엑셀 문서', xlsx: '엑셀 문서', xlsm: '엑셀 문서', csv: '표 자료', ppt: '파워포인트', pptx: '파워포인트', txt: '텍스트', show: '한쇼 문서', cell: '한셀 문서' };
export const kindText = (r) => { if (r.dir) return '폴더'; if (r.link) return '바로 가기'; const e = extOfName(r.name), m = mediaKind(r.name); return KIND[e] || (m ? { picture: either('사진', 'Photo'), video: '영상', audio: '소리' }[m] : isArchive(r.name) ? '압축 파일' : isProgram(r.name) ? '프로그램' : e ? `${esc(e.toUpperCase())} 파일` : '파일'); };
const artOf = (r) => {
  if (r.dir) return `<span class="oar-art fold">${icon('open', 18)}</span>`;
  const e = extOfName(r.name); if (kindArt(e)) return kindIcon(e.toUpperCase(), true);
  const m = mediaKind(r.name);
  if (m || isArchive(r.name)) return `<span class="oar-art">${icon(m ? { picture: 'picture', video: 'video', audio: 'sound' }[m] : 'archive', 18)}</span>`;
  return `<span class="ext">${esc((e || '파일').slice(0, 4).toUpperCase())}</span>`;
};

/** 나뉜 압축 파일의 조각을 같은 폴더에서 찾는다 → 자리의 목록 */
async function partsOf(at, name) {
  const dir = at.slice(0, at.length - name.length), parts = [at];
  for (let n = 2; volumeName(name, n) && n < 1000 && (await tauri().fs.exists(dir + volumeName(name, n))); n++) parts.push(dir + volumeName(name, n));
  return parts;
}
/** 압축 파일을 연다(암호가 있으면 묻는다). 열기를 그만뒀으면 null. bytes가 없으면 path에서 읽는다. ask·wait는 작은 창이 제 것을 준다 */
export async function openArchive({ bytes, name, path, busy, password = askPassword }) {
  const first = path && volumeName(name, 1); let at = path;
  if (first && first !== name) { // 뒤쪽 조각을 골랐으면 첫 조각부터
    const p = path.slice(0, path.length - name.length) + first;
    if (await tauri().fs.exists(p)) { name = first; at = p; bytes = null; }
  }
  const dir = at ? at.slice(0, at.length - name.length) : '';
  const load = async () => {
    if (!at) return [bytes.slice()];
    const all = await partsOf(at, name), parts = []; let left = LIMIT.one * 2;
    for (const p of all) { const b = await readPath(p, left); left -= b.length; parts.push(b); }
    return parts;
  };
  const arc = at && hasNative() ? new NativeArchive(await partsOf(at, name), name) : new ArchiveClient(load, name);
  for (let pw = null, wrong = false; ;) {
    try { await arc.open(pw); break; } catch (e) {
      if (!['password', 'wrong-password'].includes(e.code)) { arc.close(); throw e.code ? new Error(whyText(e)) : e; }
      wrong = e.code === 'wrong-password';
      busy(false);
      pw = await password(name, wrong);
      if (pw == null) { arc.close(); return null; }
      busy(true, `${name} 여는 중`);
    }
  }
  if (at) bytes = null; // 파일에서 다시 읽을 수 있으면 들고 있지 않는다
  return Object.assign(arc, { dir, path: at, at: '', picked: new Set(), cursor: 0, anchor: 0, query: '', flat: false, by: 'name', down: false, scroll: 0, tree: makeTree(arc.entries) });
}

/**
 * ctx: openBytes, openMedia, notify, status, busy, menu(줄, x, y), options() → 압축 설정, setOption(이름, 값), openPack(처음 넣을 것), openHash(자리)
 * changed(): 도구 모음의 단추를 다시 맞춘다. 주지 않으면 도구 모음이 없는 화면(휴대 전화)으로 보고 풀기 단추를 목록 아래에 둔다
 */
export function setupArchivePage({ box, openBytes, openMedia, notify, status, busy, menu = () => {}, options = readOptions, setOption = () => {}, openPack = () => {}, openHash = () => {}, changed = null }) {
  const plain = !changed; changed ||= () => { for (const b of box.querySelectorAll('.oar-acts [data-c]')) b.disabled = can(b.dataset.c) !== true; };
  let arc = null, rows = [], drawn = '';
  box.innerHTML = `<div class="oar"><div class="oar-bar">
      <button class="oar-up rb-icon" data-icon="folderup" title="위 폴더로 (Backspace)" aria-label="위 폴더로"></button><nav class="oar-path" aria-label="지금 폴더"></nav>
      <span class="oar-find">${icon('find', 16)}<input type="search" placeholder="이름으로 찾기${plain ? '' : ' (Ctrl+F)'}" aria-label="이름으로 찾기" spellcheck="false" autocomplete="off" /></span></div>
    <p class="oar-warn" hidden></p>
    <div class="oar-body"><div class="oar-side" role="tree" aria-label="폴더 목록" tabindex="0" hidden></div>
      <div class="oar-main"><div class="oar-head" role="row"><span class="c"><input type="checkbox" class="oar-every" aria-label="모두 고르기" /></span>${[['name', '이름'], ['size', '크기'], ['packed', '압축된 크기'], ['kind', '종류'], ['time', '고친 때']].map(([k, t]) => `<button class="h-${k}" data-by="${k}">${t}<i></i></button>`).join('')}</div>
        <div class="oar-list" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="압축 파일 안의 파일"><div class="oar-tall"></div></div></div></div>
    <footer class="oar-foot"><span class="oar-info"></span><span class="grow"></span><span class="oar-sum" aria-live="polite"></span></footer>
    <div class="oar-work" role="status" hidden><div class="oar-gauge"><i></i></div><span class="oar-say"></span><button data-w="open" hidden>폴더 열기</button><button data-w="stop" hidden>멈추기</button><button data-w="x" class="rb-icon" aria-label="닫기" hidden>✕</button></div>
    ${plain ? '<div class="oar-acts"><button data-c="open">열기</button><button data-c="some">고른 것 풀기</button><button class="primary" data-c="all">모두 풀기</button></div>' : ''}</div>`;
  box.style.setProperty('--oar-row', `${ROW}px`);
  applyIcons(box);
  const $ = (s) => box.querySelector(s), list = $('.oar-list'), tall = $('.oar-tall'), find = $('input[type=search]'), side = $('.oar-side');

  // ---------------- 그리기 ----------------
  const keyOf = (r) => (r.dir ? `d${r.path}` : `f${r.i}`);
  const chosen = () => rows.filter((r) => arc.picked.has(keyOf(r)));
  /** 고른 줄이 가리키는 파일과 폴더 번호. 폴더는 그 안의 것까지 */
  const wanted = (from = chosen()) => [...new Set(from.flatMap((r) => (r.dir ? under(arc.tree, r.path) : [r.i])))];
  const every = () => arc.entries.map((_, i) => i);
  const editable = () => !!arc?.native && arc.format === 'ZIP' && arc.parts.length === 1 && !arc.cut;

  function draw(keep = false) {
    rows = rowsOf(arc.tree, { ...arc, dir: arc.at });
    if (!keep) { arc.cursor = Math.max(0, Math.min(arc.cursor, rows.length - 1)); }
    const top = arc.tree.get('');
    $('.oar-path').innerHTML = [[arc.name, ''], ...crumbs(arc.at)].map(([n, p], k, all) => `<button data-to="${esc(p)}" ${k === all.length - 1 ? 'aria-current="true"' : ''}>${k ? '' : icon('archive', 16)}<span>${esc(n)}</span></button>`).join('<i aria-hidden="true">›</i>');
    $('.oar-up').disabled = !arc.at;
    const lock = arc.entries.some((e) => e.locked);
    $('.oar-info').textContent = [arc.format, `파일 ${NUM(top.count)}개`, `풀면 ${sizeText(top.size)}`, arc.bytes ? `압축 파일 ${sizeText(arc.bytes)}` : '', lock ? '암호 있음' : '', arc.parts?.length > 1 ? `조각 ${arc.parts.length}개` : ''].filter(Boolean).join(' · ');
    $('.oar-warn').hidden = !arc.cut; $('.oar-warn').textContent = arc.cut ? '파일의 일부가 없습니다. 나뉜 압축 파일의 조각을 모두 같은 폴더에 두고 다시 여십시오.' : '';
    for (const b of box.querySelectorAll('[data-by]')) { const on = b.dataset.by === arc.by; b.setAttribute('aria-sort', on ? (arc.down ? 'descending' : 'ascending') : 'none'); b.querySelector('i').textContent = on ? (arc.down ? '▾' : '▴') : ''; }
    $('.oar-head').style.paddingRight = `${list.offsetWidth - list.clientWidth}px`; // 스크롤 막대 자리만큼
    tall.style.height = `${Math.max(rows.length, 1) * ROW}px`;
    drawn = ''; paint(); drawSide(); sums();
  }
  /** 보이는 줄만 그린다. 파일이 몇만 개여도 느려지지 않게 */
  function paint() {
    if (!arc) return;
    const from = Math.max(0, Math.floor(list.scrollTop / ROW) - 6), to = Math.min(rows.length, from + Math.ceil(list.clientHeight / ROW) + 14), id = `${from}-${to}`;
    if (drawn === id) return;
    drawn = id;
    tall.innerHTML = rows.length ? rows.slice(from, to).map((r, k) => rowHtml(r, from + k)).join('') : `<p class="oar-none">${arc.query ? '찾는 이름의 파일이 없습니다.' : '빈 폴더입니다.'}</p>`;
    if (document.activeElement === list || rows.length) list.setAttribute('aria-activedescendant', rows.length ? `oar-r${arc.cursor}` : '');
  }
  function rowHtml(r, n) {
    const on = arc.picked.has(keyOf(r));
    return `<div class="oar-row${n === arc.cursor ? ' cur' : ''}" role="option" id="oar-r${n}" data-n="${n}" aria-selected="${on}" style="top:${n * ROW}px"><span class="c"><input type="checkbox" tabindex="-1" ${on ? 'checked' : ''} aria-label="${esc(r.name)} 고르기" /></span>
      <span class="n" title="${esc(r.path)}">${artOf(r)}<span class="nm">${esc(r.name)}</span>${r.locked ? '<span class="lk">암호</span>' : ''}${r.from ? `<span class="fr">${esc(r.from)}</span>` : ''}</span>
      <span class="s">${r.dir ? `${NUM(r.count)}개` : sizeText(r.size)}</span><span class="p">${r.dir || r.packed ? sizeText(r.packed) : ''}</span><span class="k">${kindText(r)}</span><span class="t">${timeText(r.time)}</span></div>`;
  }
  function drawSide() {
    const show = !plain && options().tree === true; side.hidden = !show;
    if (!show) return;
    const html = (d, depth) => `<button role="treeitem" tabindex="-1" data-to="${esc(d.path)}" aria-selected="${d.path === arc.at}" style="padding-left:${10 + depth * 14}px">${icon(depth ? 'open' : 'archive', 16)}<span>${esc(d.name || arc.name)}</span></button>${depth === 0 || arc.at === d.path || arc.at.startsWith(`${d.path}/`) ? d.dirs.map((x) => html(x, depth + 1)).join('') : ''}`;
    side.innerHTML = html(arc.tree.get(''), 0);
  }
  function sums() {
    const got = chosen(), files = wanted(got).filter((i) => !arc.entries[i].dir);
    $('.oar-sum').textContent = got.length ? `${NUM(files.length)}개 고름 · ${sizeText(files.reduce((n, i) => n + arc.entries[i].size, 0))}` : '';
    const box0 = $('.oar-every'); box0.checked = rows.length > 0 && got.length === rows.length; box0.indeterminate = got.length > 0 && got.length < rows.length;
    changed();
  }
  const redraw = () => { drawn = ''; paint(); sums(); };
  function reveal(n) { const y = n * ROW; if (y < list.scrollTop) list.scrollTop = y; else if (y + ROW > list.scrollTop + list.clientHeight) list.scrollTop = y + ROW - list.clientHeight; }
  function goTo(path, from = null) {
    if (!arc.tree.has(path)) path = '';
    Object.assign(arc, { at: path, query: '', cursor: 0, anchor: 0 }); find.value = ''; arc.picked.clear();
    list.scrollTop = 0; draw();
    const n = from == null ? 0 : rows.findIndex((r) => r.dir && r.path === from); // 위로 가면 있던 폴더에 커서를 둔다
    if (n > 0) { arc.cursor = arc.anchor = n; reveal(n); redraw(); }
  }
  /** 줄 고르기. how: only(그것만) · toggle(더하고 빼기) · range(이어서) */
  function pick(n, how) {
    if (!rows[n]) return;
    if (how === 'range') { const [a, b] = [arc.anchor, n].sort((x, y) => x - y); arc.picked.clear(); for (const r of rows.slice(a, b + 1)) arc.picked.add(keyOf(r)); } else {
      const k = keyOf(rows[n]);
      if (how === 'only') { arc.picked.clear(); arc.picked.add(k); } else if (!arc.picked.delete(k)) arc.picked.add(k);
      arc.anchor = n;
    }
    arc.cursor = n; reveal(n); redraw();
  }

  // ---------------- 일하는 중 ----------------
  function work(me, w) { me.work = w; taskbar(w && !w.done ? w.frac || 0 : null); if (me === arc) drawWork(); changed(); }
  function drawWork() {
    const w = arc?.work; $('.oar-work').hidden = !w; if (!w) return;
    $('.oar-gauge').hidden = w.done; $('.oar-gauge i').style.width = `${Math.round((w.frac || 0) * 100)}%`; $('.oar-say').textContent = w.text;
    $('[data-w="stop"]').hidden = !!w.done; $('[data-w="open"]').hidden = !w.root; $('[data-w="x"]').hidden = !w.done;
  }
  const stepper = (me, text) => (s) => work(me, { text: `${text} ${s.total ? `${Math.floor((s.at / s.total) * 100)}%` : ''} ${showName(s.name || '').split('/').pop()}`, frac: s.total ? s.at / s.total : 0 });
  /** 디스크에서 하는 일 하나. 하는 동안 다른 탭을 써도 된다. run(step)이 돌려준 것을 그대로 준다 */
  async function doing(me, text, run) {
    if (me.work && !me.work.done) { notify('작업이 끝난 뒤에 할 수 있습니다.'); return null; }
    work(me, { text, frac: 0 });
    try { return await run(stepper(me, text)); } catch (e) {
      work(me, null);
      if (e.code === 'stopped') status('작업을 멈췄습니다'); else notify(e.code ? whyText(e) : `하지 못했습니다.\n${e.message || e}`);
      return null;
    } finally { if (me.work && !me.work.done) work(me, null); }
  }

  // ---------------- 열기 ----------------
  async function openRow(r) {
    if (r.dir) { goTo(r.path); return; }
    if (r.link) { notify('바로 가기는 열 수 없습니다.'); return; }
    const me = arc, i = r.i, name = r.name;
    if (isMedia(name)) { await openMediaIn(me, i, name); return; }
    if (!canOpen(name)) { await openOutside(me, r); return; }
    try {
      if (!(await unlock(me, [i]))) return;
      busy(true, `${name} 꺼내는 중`);
      const bytes = await me.read(i);
      busy(false);
      await openBytes(bytes, name, null);
    } catch (err) { notify(`${name} 파일을 꺼내지 못했습니다.\n${whyText(err)}`); } finally { busy(false); }
  }
  /** 앱이 모르는 형식은 임시 폴더에 꺼내 이 PC의 기본 앱으로 연다. 프로그램은 바로 실행하지 않는다 */
  async function openOutside(me, r) {
    if (isProgram(r.name)) { notify('프로그램은 압축을 푼 뒤 실행하십시오.'); return; }
    if (!me.native) { notify('열 수 없는 형식입니다.'); return; }
    const t = tauri(), dir = await t.core.invoke('arc_peek_dir');
    const got = await doing(me, '꺼내는 중', (step) => extractTo(me, [r.i], { base: dir, where: 'here', opts: { ...options(), same: 'number' }, strip: upOf(r.path), step }));
    if (!got?.done) return;
    if (await t.core.invoke('arc_open_outside', { path: `${dir}${dir.includes('\\') ? '\\' : '/'}${safePart(r.name)}` })) status(`${r.name}을(를) 기본 앱으로 열었습니다. 고친 내용은 압축 파일에 저장되지 않습니다`);
    else notify('파일을 열 프로그램이 없습니다.');
  }
  /** 사진·영상·소리는 보기 탭으로. 압축 파일 안의 다른 것도 넘겨 볼 수 있게 함께 준다 */
  async function openMediaIn(me, i, name) {
    try {
      if (!(await unlock(me, [i]))) return;
      const audio = mediaKind(name) === 'audio', here = rows.filter((f) => !f.dir && !f.link && isMedia(f.name) && (mediaKind(f.name) === 'audio') === audio);
      const all = here.map((f) => ({ name: f.name, size: f.size, i: f.i, read: () => me.read(f.i).catch((e) => { throw e.code ? new Error(whyText(e)) : e; }) }));
      await openMedia(all, Math.max(0, all.findIndex((x) => x.i === i)));
    } finally { busy(false); }
  }
  async function openPicked() {
    const got = chosen().filter((r) => !r.link);
    if (got.length === 1) { await openRow(got[0]); return; }
    const docs = got.filter((r) => !r.dir && DOC_RE.test(r.name));
    if (!docs.length) { notify('여러 개를 함께 열 수 없는 형식입니다.'); return; }
    if (docs.length > 10 && (await askChoice({ title: '문서 열기', text: `문서 ${docs.length}개를 모두 여시겠습니까?`, buttons: [{ a: 'go', label: '모두 열기', primary: true }, { a: 'cancel', label: '취소' }], focus: 'go' })) !== 'go') return;
    const me = arc; for (const r of docs) { arc = me; await openRow(r); }
  }

  // ---------------- 풀기 ----------------
  async function pickFolder() { const d = await tauri().dialog.open({ directory: true, multiple: false, title: '풀 폴더 고르기' }); return typeof d === 'string' ? d : null; }
  /** 고른 것을 창 밖(탐색기)으로 끌어낸다. 놓은 때에 임시 폴더에 풀고 탐색기가 베껴 간다(src-tauri/src/drag.rs) */
  async function dragOut(got) {
    const me = arc, o = options(), plan = planExtract(me.entries, wanted(got), { programs: o.programs, strip: me.query || me.flat ? '' : me.at });
    if (!plan.files.length && !plan.dirs.length) { notify(['끌어낼 파일이 없습니다.', ...leftText(plan)].join('\n')); return; }
    const total = plan.files.reduce((n, f) => n + me.entries[f.i].size, 0), asked = me.password == null && plan.files.some((f) => me.entries[f.i].locked);
    if (!(await unlock(me, plan.files.map((f) => f.i))) || !(await sizeOk(me, total))) return;
    if (asked) { status('이제 끌어낼 수 있습니다'); return; } // 암호를 묻는 동안 단추를 놓았다
    const dir = await tauri().core.invoke('arc_peek_dir'), names = [...new Set([...plan.files.map((f) => f.path), ...plan.dirs].map((p) => p.split('/')[0]))];
    const r = await doing(me, '끌어내는 중', () => me.drag({ dest: dir, files: plan.files.map((f) => [f.i, f.path, Date.parse(me.entries[f.i].time) || 0]), dirs: plan.dirs, same: 'number', zone: o.zone }, { dir, names }));
    if (!r) return;
    const failed = r.failed.map(([i, code, message]) => `· ${showName(me.entries[i].name)}: ${whyText({ code, message })}`), lines = [...leftText(plan), ...(failed.length ? [`${failed.length}개는 풀지 못했습니다.`, ...failed.slice(0, 5)] : [])];
    if (lines.length) notify(lines.join('\n')); else status(`파일 ${r.done}개를 꺼냈습니다`);
  }
  /** where: 설정값(ask 포함) 또는 pick(폴더를 고른다) */
  async function extract(want, where, strip = '') {
    const me = arc, o = options();
    if (!want.length) { notify('풀 파일을 고르십시오.'); return; }
    if (!me.native) { await download(me, want, strip); return; }
    let base = me.dir;
    if (where === 'ask') where = await askChoice({ title: '압축 풀기', text: '풀 자리를 고르십시오.', focus: 'smart', buttons: [{ a: 'smart', label: '필요할 때만 새 폴더', primary: true }, { a: 'folder', label: '파일 이름 폴더' }, { a: 'here', label: '압축 파일 옆' }, { a: 'pick', label: '폴더 고르기' }, { a: 'cancel', label: '취소' }] });
    if (where === 'cancel') return;
    if (where === 'pick') { base = await pickFolder(); where = 'smart'; }
    if (!base) return;
    const r = await doing(me, '푸는 중', (step) => extractTo(me, want, { base, where, opts: o, strip, step }));
    if (!r) return;
    work(me, { done: true, text: r.lines[0], root: r.root });
    if (r.done && o.openAfter) tauri().core.invoke('show_folder', { path: r.root }).catch(() => {});
    if (r.lines.length > 1 || !r.done) notify(r.lines.join('\n'));
  }
  /** 브라우저: 하나면 그대로, 여럿이면 ZIP으로 묶어 내려받는다 */
  async function download(me, want, strip) {
    const plan = planExtract(me.entries, want, { strip }), total = plan.files.reduce((n, f) => n + me.entries[f.i].size, 0);
    if (!plan.files.length) { notify(['풀 파일이 없습니다.', ...leftText(plan)].join('\n')); return; }
    if (total > LIMIT.all) { notify(whyText({ code: 'too-big' })); return; }
    if (!(await sizeOk(me, total)) || !(await unlock(me, plan.files.map((f) => f.i)))) return;
    // 안드로이드: 여럿이면 고른 폴더에 바로 푼다. 맨 위 폴더가 하나가 아니면 새 폴더에 담아 흩어지지 않게 한다
    const folder = plan.files.length > 1 && window.duruFolder, put = folder ? await folder() : null, top = plan.top ? '' : `${stemOf(me.name)}/`;
    if (folder && !put) return;
    busy(true, '압축 푸는 중');
    try {
      let laid = 0; const zip = [], failed = [], where = new Map(plan.files.map((f) => [f.i, f.path])); let n = 0;
      await me.each([...where.keys()], async (i, bytes, e) => {
        if (!e && put) try { await put(top + where.get(i), bytes); laid++; } catch (x) { e = x; }
        if (e) failed.push(`${showName(me.entries[i].name)}: ${whyText(e)}`); else if (!put) zip.push({ name: where.get(i), bytes, time: Date.parse(me.entries[i].time) || 0 });
        busy(true, `압축 푸는 중 ${++n} / ${where.size}`);
      });
      const done = put ? laid : zip.length;
      if (put) { /* 이미 풀었다 */ } else if (done === 1) await downloadBytes(zip[0].bytes, zip[0].name.split('/').pop()); else if (done) await downloadBytes(await pack(async () => zip.shift() || null), `${stemOf(me.name)}.zip`);
      const lines = [done ? (put ? `파일 ${done}개를 풀었습니다.` : `파일 ${done}개를 내려받았습니다.`) : '', ...leftText(plan), ...(failed.length ? [`${failed.length}개는 풀지 못했습니다.`, ...failed.slice(0, 5).map((x) => `· ${x}`)] : [])].filter(Boolean);
      busy(false); if (put && done && window.duruUnpacked) window.duruUnpacked(lines.join('\n'), done); else if (lines.length > 1 || !done) notify(lines.join('\n')); else status(lines[0]);
    } catch (e) { if (e.code !== 'stopped') notify(`압축을 풀지 못했습니다.\n${e.code ? whyText(e) : e.message || e}`); } finally { busy(false); }
  }

  // ---------------- 고치기(ZIP) ----------------
  async function edit(what, said) {
    const me = arc, failed = await doing(me, '압축 파일을 고치는 중', (step) => me.edit({ level: options().level, ...what }, step));
    if (!failed) return;
    me.tree = makeTree(me.entries); me.picked.clear();
    while (me.at && !me.tree.has(me.at)) me.at = upOf(me.at);
    if (me === arc) draw();
    status(said);
    if (failed.length) notify(`${failed.length}개는 넣지 못했습니다.\n${failed.slice(0, 5).map(([n, code]) => `· ${n}: ${whyText({ code: 'disk', message: code })}`).join('\n')}`);
  }
  /** 파일과 폴더를 지금 폴더에 넣는다 */
  async function addPaths(paths) {
    const me = arc, at = me.at, r = await tauri().core.invoke('pack_list', { paths });
    const items = r.items.filter((x) => x.path !== me.path && !(options().skipJunk && isJunk(x.name))).map((x) => ({ name: entryName(at ? `${at}/${x.name}` : x.name), path: x.path, size: x.size, dir: x.dir, when: whenOf(x.time * 1000) }));
    const files = items.filter((x) => !x.dir), have = new Set(me.entries.map((e) => showName(e.name)));
    if (!files.length && !items.length) { notify('넣을 파일이 없습니다.'); return; }
    const same = files.filter((x) => have.has(x.name.normalize('NFC')));
    if (same.length && (await askChoice({ title: '파일 넣기', text: `같은 이름의 파일이 ${same.length}개 있습니다. 바꾸시겠습니까?\n${same.slice(0, 4).map((x) => `· ${x.name}`).join('\n')}`, buttons: [{ a: 'go', label: '바꾸기', danger: true }, { a: 'cancel', label: '취소' }], focus: 'go' })) !== 'go') return;
    // 잠근 묶음에 넣는 것은 같은 암호로 잠근다. 목록은 암호 없이도 보이므로 아직 묻지 않았을 수 있다
    if (files.length && !(await unlock(me, me.entries.map((_, i) => i)))) return;
    await edit({ items: items.filter((x) => !x.dir || !have.has(`${x.name}/`)) }, `파일 ${files.length}개를 넣었습니다`);
  }
  async function add(folder) { const r = await tauri().dialog.open({ multiple: true, directory: folder, title: folder ? '넣을 폴더 고르기' : '넣을 파일 고르기' }); if (r) await addPaths([].concat(r)); }
  async function remove() {
    const want = wanted(), n = want.filter((i) => !arc.entries[i].dir).length;
    if (!want.length) return;
    if ((await askChoice({ title: '압축 파일에서 지우기', text: `고른 것(파일 ${n}개)을 압축 파일에서 지우시겠습니까? 되돌릴 수 없습니다.`, focus: 'cancel', buttons: [{ a: 'go', label: '지우기', danger: true }, { a: 'cancel', label: '취소', primary: true }] })) !== 'go') return;
    await edit({ drop: want }, `파일 ${n}개를 지웠습니다`);
  }
  function askName(old) {
    return new Promise((done) => {
      const d = dialog('이름 바꾸기', `<div class="odc-opts"><label>새 이름 <input type="text" class="oar-new" spellcheck="false" value="${esc(old)}" /></label></div><footer><button data-act="close">취소</button><button class="primary" data-act="go">${either('바꾸기', 'Rename')}</button></footer>`);
      const el = d.$('.oar-new'); let v = null; d.onclose = () => done(v);
      const go = () => { v = el.value.trim(); d.close(); };
      d.$('[data-act="go"]').onclick = go; el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      setTimeout(() => { el.focus(); const dot = old.lastIndexOf('.'); el.setSelectionRange(0, dot > 0 ? dot : old.length); }, 0);
    });
  }
  async function rename() {
    const [r] = chosen(); if (!r) return;
    const name = await askName(r.name); if (name == null || name === r.name) return;
    const to = upOf(r.path) ? `${upOf(r.path)}/${name}` : name;
    if (!name || name !== safePart(name)) { notify('이름에 \\ / : * ? " < > | 를 쓸 수 없습니다.'); return; }
    const now = arc.entries.map((e) => showName(e.name).replace(/\/+$/, ''));
    if (now.some((n) => n.toLowerCase() === to.toLowerCase() && n !== r.path) || (arc.tree.has(to) && !r.dir)) { notify('같은 이름이 있습니다.'); return; }
    const list0 = r.dir ? now.map((n, i) => (n === r.path || n.startsWith(`${r.path}/`) ? [i, `${to}${n.slice(r.path.length)}${arc.entries[i].dir ? '/' : ''}`] : null)).filter(Boolean) : [[r.i, to]];
    await edit({ rename: list0 }, `이름을 '${name}'(으)로 바꿨습니다`);
  }

  // ---------------- 검사·정보 ----------------
  async function test() {
    const me = arc, want = chosen().length ? wanted() : every();
    const r = await doing(me, '검사하는 중', (step) => checkAll(me, want, { step }));
    if (r) notify(r.text);
  }
  function info() {
    const top = arc.tree.get(''), packed = arc.bytes || top.packed, rate = top.size ? Math.round((1 - packed / top.size) * 100) : 0;
    const rows0 = [['이름', arc.name], ['형식', arc.format + (arc.solid ? ' (이어 압축)' : '')], ['파일', `${NUM(top.count)}개`], ['풀면', sizeText(top.size)], ['압축 파일', packed ? `${sizeText(packed)}${rate > 0 ? ` (${rate}% 줄임)` : ''}` : ''], ['암호', arc.entries.some((e) => e.locked) ? '있음' : '없음'], ['자리', arc.path || '']].filter((x) => x[1]);
    dialog('압축 파일 정보', `<div class="odt-info"><dl class="oar-dl">${rows0.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${arc.comment?.trim() ? `<h3>설명</h3><pre class="oar-note">${esc(arc.comment.split(/\r\n?|\n/).map(showName).join('\n').trim())}</pre>` : ''}</div><footer><button class="primary" data-act="close">닫기</button></footer>`);
  }
  async function charset(v) {
    const me = arc;
    busy(true, '이름을 다시 읽는 중');
    try { await me.open(me.password, v); me.tree = makeTree(me.entries); if (me === arc) goTo(''); } catch (e) { notify(whyText(e)); } finally { busy(false); }
  }

  const cmds = {
    all: () => extract(every(), options().where), some: () => extract(wanted(), options().where, arc.at),
    here: () => extract(chosen().length ? wanted() : every(), 'here', chosen().length ? arc.at : ''), folder: () => extract(chosen().length ? wanted() : every(), 'folder', chosen().length ? arc.at : ''), to: () => extract(chosen().length ? wanted() : every(), 'pick', chosen().length ? arc.at : ''),
    open: openPicked, add: () => add(false), 'add-folder': () => add(true), rename, remove, test, info,
    hash: () => openHash([arc.path]), pack: () => openPack(),
    tree: async () => { await setOption('tree', !options().tree); drawSide(); redraw(); }, flat: () => { arc.flat = !arc.flat; arc.picked.clear(); arc.cursor = 0; list.scrollTop = 0; draw(); },
  };
  /** 지금 쓸 수 있는 단추: { 이름: true | 까닭 } */
  function can(cmd) {
    if (cmd === 'pack') return true;
    if (!arc) return '열린 압축 파일 없음';
    const n = chosen().length, app = arc.native || '설치한 앱에서만 사용', working = arc.work && !arc.work.done;
    if (working && !['tree', 'flat', 'info'].includes(cmd)) return '작업 중';
    const zip = !arc.native ? '설치한 앱에서만 사용' : editable() || 'ZIP 파일만 고칠 수 있습니다.';
    switch (cmd) {
      case 'some': case 'open': return n > 0 || '파일을 고르십시오.';
      case 'here': case 'folder': case 'to': case 'hash': return app;
      case 'add': case 'add-folder': return zip;
      case 'remove': return zip !== true ? zip : n > 0 || '파일을 고르십시오.';
      case 'rename': return zip !== true ? zip : n === 1 || '파일 하나를 고르십시오.';
      default: return true;
    }
  }
  const run = (cmd) => { const ok = can(cmd); if (ok !== true) { if (ok) status(ok); return; } return cmds[cmd]?.(); };

  // ---------------- 손짓 ----------------
  const at = (e) => { const r = e.target.closest?.('.oar-row'); return r ? Number(r.dataset.n) : -1; };
  let touch = false, pressed = -1;
  let held = null; // 누른 채 있는 줄. 조금 움직이면 끌어내기다
  list.addEventListener('pointerdown', (e) => {
    touch = e.pointerType === 'touch'; const n = at(e);
    held = n >= 0 && e.button === 0 && e.pointerType === 'mouse' && !e.shiftKey && !e.ctrlKey && WINDOWS && arc.native && !outing.on && !e.target.closest('.c') && !(arc.work && !arc.work.done) ? { n, x: e.clientX, y: e.clientY } : null;
  });
  list.addEventListener('pointermove', (e) => {
    if (!held || !(e.buttons & 1) || Math.hypot(e.clientX - held.x, e.clientY - held.y) < 6) return;
    const { n } = held; held = null; if (!rows[n]) return;
    if (!arc.picked.has(keyOf(rows[n]))) pick(n, 'only');
    dragOut(chosen());
  });
  list.addEventListener('pointerup', () => { held = null; });
  list.addEventListener('click', (e) => {
    const n = at(e); if (n < 0) { if (arc.picked.size) { arc.picked.clear(); redraw(); } return; }
    if (e.target.type === 'checkbox' || e.target.closest('.c')) { e.preventDefault(); pick(n, e.shiftKey ? 'range' : 'toggle'); setTimeout(redraw, 0); return; }
    // 두 번 누르기는 dblclick이 아니라 둘째 누름으로 안다. 첫 누름에 줄을 새로 그려서, 크롬(윈도우 앱)은 없어진 줄의 dblclick을 보내지 않는다
    if (e.detail === 2 && n === pressed && !e.shiftKey && !e.ctrlKey && !e.metaKey) { pressed = -1; openRow(rows[n]); return; }
    pressed = n;
    if (touch && !arc.picked.size) { openRow(rows[n]); return; } // 손가락으로는 한 번에 연다. 여러 개는 네모 칸으로 고른다
    pick(n, e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'only');
  });
  list.addEventListener('contextmenu', (e) => {
    e.preventDefault(); const n = at(e);
    if (n >= 0 && !arc.picked.has(keyOf(rows[n]))) pick(n, 'only');
    popup(e.clientX, e.clientY);
  });
  function popup(x, y) {
    const item = (cmd, text, key, art) => [() => run(cmd), text, key || '', art || '', can(cmd) !== true], n = chosen().length;
    menu([...(n ? [item('open', '열기(O)', 'Enter', 'open'), null, item('some', '고른 것 풀기(E)', 'Ctrl+E', 'unpack')] : [item('all', '모두 풀기(E)', 'Ctrl+E', 'unpack')]), item('here', '압축 파일 옆에 풀기(H)'), item('folder', '파일 이름 폴더에 풀기(F)'), item('to', '다른 폴더에 풀기(T)…'), null,
      item('add', '파일 넣기(A)…', '', 'insertfile'), ...(n ? [item('rename', '이름 바꾸기(M)', 'F2', 'textedit'), item('remove', '지우기(D)', 'Delete', 'del')] : []), null, item('test', n ? '고른 것 검사(C)' : '압축 파일 검사(C)', '', 'checkmark'), [selectAll, '모두 고르기(L)', 'Ctrl+A', 'selectall']], x, y);
  }
  function selectAll() { arc.picked = new Set(rows.map(keyOf)); redraw(); }
  list.addEventListener('scroll', paint, { passive: true });
  new ResizeObserver(() => { drawn = ''; paint(); }).observe(list);
  list.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const page = Math.max(1, Math.floor(list.clientHeight / ROW) - 1), last = rows.length - 1, mod = e.ctrlKey || e.metaKey;
    const to = { ArrowDown: arc.cursor + 1, ArrowUp: arc.cursor - 1, PageDown: arc.cursor + page, PageUp: arc.cursor - page, Home: 0, End: last }[e.key];
    const take = () => { e.preventDefault(); e.stopPropagation(); };
    if (to != null) { take(); const n = Math.max(0, Math.min(last, arc.picked.size || e.key !== 'ArrowDown' ? to : arc.cursor)); if (mod) { arc.cursor = n; reveal(n); redraw(); } else pick(n, e.shiftKey ? 'range' : 'only'); return; }
    if (e.key === ' ') { take(); pick(arc.cursor, 'toggle'); } else if (e.key === 'Enter') { take(); if (chosen().length > 1) openPicked(); else if (rows[arc.cursor]) openRow(rows[arc.cursor]); } else if (e.key === 'Backspace' && arc.at) { take(); goTo(upOf(arc.at), arc.at); } else if (e.key === 'F2') { take(); run('rename'); } else if (e.key === 'Delete') { take(); run('remove'); } else if (e.key === 'Escape' && arc.picked.size) { take(); arc.picked.clear(); redraw(); } else if (mod && e.code === 'KeyA') { take(); selectAll(); } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { take(); const r = tall.querySelector('.cur')?.getBoundingClientRect() || list.getBoundingClientRect(); popup(r.left + 60, r.bottom); }
  });
  box.addEventListener('click', (e) => {
    if (!arc) return;
    const to = e.target.closest('[data-to]'), by = e.target.closest('[data-by]')?.dataset.by, w = e.target.closest('[data-w]')?.dataset.w;
    if (to) { goTo(to.dataset.to); if (!side.contains(to)) list.focus({ preventScroll: true }); }
    if (e.target.closest('.oar-up')) { goTo(upOf(arc.at), arc.at); list.focus({ preventScroll: true }); }
    if (by) { if (arc.by === by) arc.down = !arc.down; else Object.assign(arc, { by, down: ['size', 'packed', 'time'].includes(by) }); draw(); }
    if (w === 'stop') { $('.oar-say').textContent = '멈추는 중'; arc.stop(); }
    if (w === 'open') tauri().core.invoke('show_folder', { path: arc.work.root }).catch(() => {});
    if (w === 'x') work(arc, null);
    const c = e.target.closest('[data-c]')?.dataset.c; if (c) run(c);
  });
  side.addEventListener('keydown', (e) => {
    const all = [...side.querySelectorAll('button')], k = all.findIndex((b) => b.getAttribute('aria-selected') === 'true'), n = { ArrowDown: k + 1, ArrowUp: k - 1 }[e.key];
    if (n != null && all[n]) { e.preventDefault(); goTo(all[n].dataset.to); side.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }
  });
  box.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyE') { e.preventDefault(); e.stopPropagation(); run(arc.picked.size ? 'some' : 'all'); } });
  $('.oar-head .c').addEventListener('click', (e) => { if (e.target.type !== 'checkbox') $('.oar-every').click(); }); // 손가락으로는 칸 둘레를 눌러도 된다
  $('.oar-every').addEventListener('change', (e) => { if (e.target.checked) selectAll(); else { arc.picked.clear(); redraw(); } });
  find.addEventListener('input', () => { arc.query = find.value; arc.picked.clear(); arc.cursor = arc.anchor = 0; list.scrollTop = 0; draw(); });
  find.addEventListener('keydown', (e) => { if (e.key === 'Escape' && find.value) { e.stopPropagation(); find.value = ''; find.dispatchEvent(new Event('input')); } if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); list.focus(); if (rows.length) pick(0, 'only'); } });

  return {
    show(a) { if (arc && arc !== a) arc.scroll = list.scrollTop; arc = a; find.value = a.query; draw(); list.scrollTop = a.scroll || 0; drawn = ''; paint(); drawWork(); list.focus({ preventScroll: true }); },
    leave() { if (arc) arc.scroll = list.scrollTop; },
    run, can, charset, get charsetNow() { return arc?.charset || ''; }, pressed: (cmd) => (cmd === 'tree' ? options().tree === true : cmd === 'flat' ? !!arc?.flat : null),
    find() { find.focus(); find.select(); },
    /** 안드로이드의 뒤로 가기: 찾던 것을 지우고, 다음에는 위 폴더로. 맨 위면 deep()이 false */
    deep: () => !!arc && !box.hidden && !!(arc.query || arc.at),
    up() { if (arc.query) { find.value = ''; find.dispatchEvent(new Event('input')); } else goTo(upOf(arc.at), arc.at); },
    /** 끌어다 놓은 것: ZIP이면 넣을지 묻는다. 받았으면 true */
    async drop(files) {
      if (!arc || !files.every((f) => f.path) || editable() !== true || (arc.work && !arc.work.done)) return false;
      const some = files.some((f) => canOpen(f.name) && !f.dir);
      const a = await askChoice({ title: '파일 놓기', text: `${files.length === 1 ? files[0].name : `${files.length}개`}을(를) 놓을 곳을 고르십시오.`, focus: 'put', buttons: [{ a: 'put', label: `${arc.name}에 넣기`, primary: true }, ...(some ? [{ a: 'open', label: '새 탭으로 열기' }] : []), { a: 'cancel', label: '취소' }] });
      if (a === 'open') return false;
      if (a === 'put') await addPaths(files.map((f) => f.path));
      return true;
    },
    redraw: () => arc && draw(true),
  };
}
export { formatOf };
