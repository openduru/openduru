// 되풀이하는 일(문서 끼워 넣기·상용구·메일 머지·라벨·문서마당): 창을 열고, 고른 대로 한다. 창은 repeat-dialogs.js, 엔진 쪽은 repeat-ops.js
import * as D from './repeat-dialogs.js';
import * as R from './repeat-ops.js';
import * as S from './repeat-store.js';
import { at } from './doc-ops.js';
import { pickFiles } from '../tools/tools-panel.js';
import { openLocked } from './protect-ui.js';
import { saveBytes, isApp, pickSavePath, writeToPath, downloadBytes } from '../platform.js';
import { pageDef } from './page-ops.js';
import { trimBlock, keepRange } from './block-ops.js';
import { lock } from '../doc-password.js';
import { APP_NAME } from '../app-name.js';

/** openDoc(bytes, 이름): 새 탭에 새 문서로 연다, busy(켬, 글): 도는 표시 */
export function setupRepeat({ editor, notify, dialog, openDoc, busy }) {
  const engine = async () => { const [{ HwpDocument }, { initHwp }, { makeBlank }] = await Promise.all([import('@rhwp/core'), import('../hwp-doc.js'), import('../sample.js')]); await initHwp(); return { HwpDocument, blank: await makeBlank('hwpx') }; };
  const why = (e) => String(e?.message || e).slice(0, 200);
  const pause = () => new Promise((r) => setTimeout(r));
  let data = null; // 마지막으로 읽은 자료 파일 { name, sheets }

  // ---------------- 문서 끼워 넣기 ----------------
  async function insertFile() {
    if (!editor.onlyBody('문서를 끼워 넣을')) return;
    const pick = () => pickFiles({ exts: ['hwp', 'hwpx'], title: '끼워 넣을 문서 고르기', label: '한글 문서' });
    const files = await pick();
    if (!files.length) return;
    const r = await D.insertFileDialog(dialog, files, pick, { page: !editor.caret.cell });
    if (!r) return;
    const { HwpDocument } = await engine(), docs = [], failed = [];
    try {
      for (const f of r.files) {
        try { const d = await openLocked(HwpDocument, f); if (d) docs.push([d, f.name.replace(/\.[^.]+$/, '')]); } catch (e) { console.warn('끼워 넣기', e); failed.push(f.name); }
      }
      if (docs.length) {
        busy(true, '문서를 끼워 넣는 중'); await pause();
        const { ops } = editor, sel = editor.selection();
        editor.edit((c) => {
          let p = sel ? ops.deleteRange(...sel) || sel[0] : c;
          for (const [d, name] of docs) p = R.insertDocument(ops, p, d, r.how, r.mark ? name : '');
          return p;
        });
      }
    } finally { busy(false); for (const [d] of docs) d.free(); }
    if (failed.length) notify(`열지 못한 문서: ${failed.join(', ')}`);
  }

  // ---------------- 상용구 ----------------
  async function register() {
    if (editor.caret?.box) { editor.onlyBody('상용구를 등록할'); return; }
    if (editor.objects.more.length) { notify('여러 개체는 하나로 묶은 뒤 등록하십시오.'); return; }
    const { ops } = editor, sel = editor.selection(), object = !!(editor.objects.sel || editor.cells.block?.object);
    if (!object && editor.cells.block) { notify('셀 블록은 상용구로 담을 수 없습니다.'); return; }
    let bytes = null, text = '';
    if (object || sel) {
      text = object ? editor.objects.copy()?.text || '' : ops.copy(...sel);
      const { HwpDocument, blank } = await engine();
      try { bytes = R.clipToBytes(HwpDocument, ops, blank); } catch (e) { console.warn('상용구', e); }
      editor.lastCopy = null; editor.lastObject = null; // 엔진 클립보드가 바뀌었다. 앞서 복사한 것은 시스템 클립보드에서 붙인다
    }
    if (object && !bytes) { notify('상용구로 담을 수 없는 개체입니다.'); return; }
    const list = await S.items('phrase');
    const r = await D.phraseDialog(dialog, { text: text.trim() ? text : object ? '(개체)' : '', plain: !object, body: !!bytes, taken: (k) => list.some((x) => x.key === k) });
    if (!r) return;
    await S.put({ id: S.newId(), type: 'phrase', order: (list.at(-1)?.order ?? 0) + 1, kind: r.kind, key: r.key, desc: r.desc, text: r.text, ...(r.kind === 'body' ? { bytes } : {}) });
    notify(`'${r.key}'을(를) 상용구에 담았습니다. (넣기: 준말 뒤에서 Alt+I)`);
  }
  // ---------------- 블록 저장 ----------------
  /** 고른 글·표·개체만 새 파일로. 용지·머리말·바탕쪽은 이 문서의 것을 따른다(구역이 여럿이면 용지만) */
  async function saveBlock() {
    const { ops } = editor, object = !!(editor.objects.sel || editor.cells.block?.object), sel = editor.selection();
    if (editor.caret?.box) { editor.onlyBody('블록을 저장할'); return; }
    if (editor.objects.more.length) { notify('여러 개체는 하나로 묶은 뒤 저장하십시오.'); return; }
    if (!object && !sel) { notify(editor.cells.block ? '셀 블록은 저장할 수 없습니다.' : '저장할 글을 고르십시오.'); return; }
    const locked = editor.adapter.password, exts = locked != null ? ['hwpx'] : ['hwpx', 'hwp', 'docx', 'html', 'txt'], text = object ? editor.objects.copy()?.text || '' : ops.copy(...sel);
    const name = text.trim().split('\n')[0].replace(/\s+/g, ' ').replace(/[\\/:*?"<>|\u0000-\u001f\ufffc]/g, '').trim().slice(0, 30) || '블록';
    const { HwpDocument, blank } = await engine();
    let bytes;
    try { bytes = (!object && keepRange(HwpDocument, ops, ...sel)) || R.clipToBytes(HwpDocument, ops, blank, (d) => { d.setPageDef(0, JSON.stringify(pageDef(ops, 0))); trimBlock(d, object); return d.exportHwpx(); }); } catch (e) { console.error(e); notify(`블록을 저장실행하지 못했습니다.\n${why(e)}`); return; }
    editor.lastCopy = null; editor.lastObject = null; // 엔진 클립보드가 바뀌었다
    let path = null, ext = 'hwpx';
    if (isApp()) { path = await pickSavePath(`${name}.hwpx`, exts); if (!path) return; ext = path.split('.').pop().toLowerCase().replace(/^htm$/, 'html'); }
    if (!exts.includes(ext)) { notify(`블록은 ${exts.map((x) => x.toUpperCase()).join('·')}로 저장할 수 있습니다.`); return; }
    busy(true, '저장하는 중');
    try {
      if (ext === 'hwp' || locked != null) { const d = new HwpDocument(bytes); try { bytes = locked != null ? lock(d, locked) : d.exportHwp(); } finally { d.free(); } } else if (ext !== 'hwpx') bytes = (await (await import('../convert/doc/index.js')).convertDoc(bytes, 'hwpx', ext, { title: name })).bytes;
      if (path) await writeToPath(path, bytes); else await downloadBytes(bytes, `${name}.${ext}`);
      notify(`블록을 ${path ? path.split(/[\\/]/).pop() : `${name}.${ext}`}로 저장했습니다.`);
    } catch (e) { console.error(e); notify(`블록을 저장실행하지 못했습니다.\n${why(e)}`); } finally { busy(false); }
  }
  /** 상용구를 넣는다. from: 준말이 시작하는 자리(준말을 지우고 넣는다) */
  async function put(x, from = null) {
    if (x.kind === 'text') {
      editor.edit((c) => { let p = from ? editor.ops.deleteRange(from, c) || from : c; const sel = !from && editor.selection(); if (sel) p = editor.ops.deleteRange(...sel) || sel[0]; return editor.ops.insert(p, x.text); });
      return;
    }
    if (!editor.onlyBody('본문 상용구를 넣을')) return;
    const { HwpDocument } = await engine(), d = new HwpDocument(x.bytes);
    try { editor.edit((c) => { const sel = !from && editor.selection(), p = from ? editor.ops.deleteRange(from, c) || from : sel ? editor.ops.deleteRange(...sel) || sel[0] : c; return R.insertDocument(editor.ops, p, d); }); } finally { d.free(); }
  }
  async function phrase() {
    if (editor.selection() || editor.objects.sel || editor.cells.block) { await register(); return; }
    const list = (await S.items('phrase')).sort((a, b) => (a.kind === 'text' ? 0 : 1) - (b.kind === 'text' ? 0 : 1)), c = editor.caret;
    const hit = R.findAbbr(list, editor.ops.text(c), c.off);
    if (hit) await put(hit.entry, at(c, c.para, hit.start)); else await phrases();
  }
  async function phrases() {
    for (let id = null; ;) {
      const list = await S.items('phrase'), r = await D.phraseListDialog(dialog, list, id), i = list.findIndex((x) => x.id === r?.id), x = list[i];
      if (!r) return;
      id = r.id;
      if (r.act === 'put') { if (x) await put(x); return; }
      if (r.act === 'add') { await register(); return; }
      if (r.act === 'edit' && x) { const v = await D.phraseDialog(dialog, { now: x }); if (v) await S.put({ ...x, key: v.key, desc: v.desc, ...(x.kind === 'text' ? { text: v.text } : {}) }); }
      if (r.act === 'del' && x) { await S.remove(x.id); id = (list[i + 1] || list[i - 1])?.id ?? null; }
      const other = r.act === 'up' ? list[i - 1] : r.act === 'down' ? list[i + 1] : null;
      if (x && other) await S.put({ ...x, order: other.order }, { ...other, order: x.order });
      if (r.act === 'save') { const f = S.phrasesToFile(list); if (await saveBytes(f, `${APP_NAME} 상용구.json`)) notify(`상용구 ${list.length}개를 파일로 저장했습니다.`); }
      if (r.act === 'load') {
        const [f] = await pickFiles({ exts: ['json'], multiple: false, title: '상용구 파일 고르기', label: '상용구' });
        if (f) try {
          const add = S.phrasesFromFile(f.bytes).filter((n) => !list.some((o) => o.key === n.key && o.text === n.text && o.kind === n.kind)); let order = list.at(-1)?.order ?? 0;
          await S.put(...add.map((n) => ({ ...n, id: S.newId(), type: 'phrase', order: ++order })));
          notify(add.length ? `상용구 ${add.length}개를 불러왔습니다.` : '새로 불러올 상용구가 없습니다.');
        } catch (e) { notify(why(e)); }
      }
    }
  }

  // ---------------- 메일 머지 ----------------
  async function loadData() {
    const [f] = await pickFiles({ exts: ['xlsx', 'xlsm', 'csv', 'txt', 'tsv', 'dbf'], multiple: false, title: '자료 파일 고르기', label: '엑셀·CSV·DBF' });
    if (!f) return null;
    try {
      const { readData } = await import('./records.js'), sheets = (await readData(f.bytes, f.name)).filter((s) => s.names.length);
      if (!sheets.some((s) => s.list.length)) { notify('자료가 없는 파일입니다.'); return null; }
      data = { name: f.name, sheets };
      return data;
    } catch (e) { console.warn('자료 파일', e); notify(`자료 파일을 읽지 못했습니다. ${/[가-힣]/.test(why(e)) ? why(e) : ''}`); return null; }
  }
  async function mark() {
    for (;;) {
      const r = await D.markDialog(dialog, data ? [...new Set(data.sheets.flatMap((s) => s.names))] : []);
      if (r?.load) { await loadData(); continue; }
      if (r) editor.typeText(R.markText(r));
      return;
    }
  }
  async function book() { const d = await (await import('./address-book.js')).addressBook(dialog, notify, loadData); if (d) data = d; return d; }
  /** ready: 이미 고른 자료(주소록 창에서 바로 온 때) */
  async function merge(ready = null) {
    const { ops } = editor, fields = R.mergeNames(ops);
    if (!fields.length) { notify('메일 머지 표시를 먼저 다십시오.'); await mark(); return; }
    const from = !ready && await D.dataFromDialog(dialog), d = ready || (from && await (from === 'book' ? book() : loadData()));
    if (!d) return;
    const sheets = d.sheets.filter((s) => s.list.length), spots = R.labelSheet(ops), r = await D.mergeDialog(dialog, fields, sheets, d.name, spots?.cells.length || 0);
    if (!r) return;
    const s = sheets[r.sheet], records = r.rows.map((i) => Object.fromEntries(Object.entries(r.map).map(([f, k]) => [f, s.list[i][k]])));
    const { HwpDocument } = await engine();
    let out = null;
    busy(true, '메일 머지를 만드는 중'); await pause();
    try {
      out = await R.mergeDocuments(HwpDocument, ops.doc.exportHwpx(), records, { label: r.label, goOn: r.goOn, onStep: async (i, n) => { if (i % 5 === 0) { busy(true, `메일 머지를 만드는 중 ${i}/${n}`); await pause(); } } });
      const bytes = out.exportHwpx();
      busy(false);
      await openDoc(bytes, '메일 머지 결과.hwpx');
      notify(`${records.length}줄의 자료로 새 문서를 만들었습니다.`);
    } catch (e) { console.error(e); notify(`메일 머지를 만들지 못했습니다. ${why(e)}`); } finally { busy(false); out?.free(); }
  }

  // ---------------- 라벨·문서마당(문서가 없어도 된다) ----------------
  async function labels() {
    const r = await D.labelDialog(dialog);
    if (!r) return;
    const { HwpDocument, blank } = await engine(), { DocOps } = await import('./doc-ops.js'), d = new HwpDocument(blank);
    try { const first = R.makeLabels(new DocOps(d), r.label, r.line, r.pages); await openDoc(d.exportHwpx(), '라벨.hwpx'); editor.go(first); } finally { d.free(); }
    
  }
  async function manuscript() {
    const M = await import('./manuscript.js'), now = editor.enabled ? M.bodyLines(editor.ops) : [], r = await D.manuscriptDialog(dialog, M.SHEETS, M.INKS, now.some(Boolean));
    if (!r) return;
    const { HwpDocument } = await engine();
    let bytes = await M.manuscript(HwpDocument, r.sheet, r.ink);
    if (r.move) { busy(true, '원고지에 옮겨 담는 중'); await pause(); try { bytes = M.fillSheet(HwpDocument, bytes, now, r.indent); } finally { busy(false); } }
    await openDoc(bytes, '원고지.hwpx');
  }
  async function madang() {
    const M = await import('./madang.js');
    for (let tab = null; ;) {
      const mine = await S.items('template');
      const list = [...M.READY, ...mine.map((t) => ({ id: t.id, group: t.group || '내 서식', name: t.name, desc: t.desc || '내가 담은 서식', mine: t }))];
      const r = await D.madangDialog(dialog, list, { add: !!editor.enabled, tab }), x = list.find((t) => t.id === r?.id);
      if (!r) return;
      if (r.act === 'add') {
        const n = await D.nameDialog(dialog, '내 서식으로 담기', '', [...new Set(['내 서식', ...mine.map((t) => t.group).filter(Boolean)])]);
        if (n) await S.put({ id: S.newId(), type: 'template', order: (mine.at(-1)?.order ?? 0) + 1, ...n, bytes: editor.ops.doc.exportHwpx() });
        tab = n?.group || '내 서식'; continue;
      }
      if (r.act === 'del') { if (x?.mine) await S.remove(x.id); tab = null; continue; }
      if (!x) return;
      const { HwpDocument, blank } = await engine();
      await openDoc(x.mine ? x.mine.bytes : M.buildTemplate(HwpDocument, x, blank), `${x.name.replace(/[\\/:*?"<>|]/g, ' ')}.hwpx`);
      return;
    }
  }

  const FREE = { labels, madang, manuscript }, RUN = { 'insert-file': insertFile, 'save-block': saveBlock, phrase, phrases, 'merge-mark': mark, merge: () => merge(), 'address-book': async () => { const d = await book(); if (d) await merge(d); } };
  const go = async (list, cmd) => {
    if (!Object.hasOwn(list, cmd)) return false;
    try { await list[cmd](); } catch (e) { console.error(e); busy(false); notify(`실행하지 못했습니다. ${why(e)}`); }
    if (!document.querySelector('.od-dlg') && editor.enabled) editor.focus();
    return true;
  };
  return { command: (cmd) => go(RUN, cmd), /** 문서가 열려 있지 않아도 되는 일 */ free: (cmd) => go(FREE, cmd) };
}
