// 수식과 한자: 창을 열고, 고른 대로 문서를 고친다
import * as E from './equation-ops.js';
import * as H from './hanja-ops.js';
import { Radicals } from './radicals.js';
import * as D from './word-dialogs.js';
import { at } from './doc-ops.js';
import { walk } from './find-ops.js';
import { pairs } from '../type-fix.js';
import { results, show } from './calc-text.js';
import { equationFallback } from '../equation-fonts.js';

let dict = null, book = null;
const MINE = 'openduru-hanja-mine';
const mine = () => { try { const l = JSON.parse(localStorage.getItem(MINE) || '[]'); return Array.isArray(l) ? l.filter((x) => x?.ko && x?.han) : []; } catch { return []; } };
/** 한자 자료는 처음 쓸 때 한 번 읽는다 */
export const hanja = () => (dict ||= fetch(new URL('hanja/hanja.txt', document.baseURI)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); }).then((t) => { const d = new H.Hanja(t); d.setMine(mine()); return d; }).catch((e) => { dict = null; throw e; }));
const radicals = () => (book ||= fetch(new URL('hanja/radicals.txt', document.baseURI)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.text(); }).then((t) => new Radicals(t)).catch((e) => { book = null; throw e; }));

export function setupWords({ editor, notify, dialog, get = () => null }) {
  async function equation(hit = null) {
    if (!editor.onlyBody('수식을 넣을')) return;
    const { ops } = editor, p = editor.caret, now = hit || (editor.selection() ? null : E.equationAt(ops, p));
    const draw = (s, size, color) => { try { return equationFallback(E.preview(ops, s, size, color)); } catch { return ''; } };
    const r = await D.equationDialog(dialog, now, Math.round((ops.charProps(p)?.fontSize || 1000)), draw);
    if (!r) return;
    if (now) editor.edit((c) => { E.setEquation(ops, p, now.control, r); return c; });
    else { const s = editor.selection(); editor.edit((c) => E.addEquation(ops, s ? ops.deleteRange(...s) : c, r)); }
  }
  async function toHanja() {
    const { ops } = editor, d = await hanja(), sel = editor.selection();
    if (sel) {
      if (sel[0].para !== sel[1].para && sel[0].box) { notify('한 문단 안에서만 고를 수 있습니다.'); return; }
      let n = 0, found = 0;
      for (let para = sel[0].para; para <= sel[1].para; para++) {
        let from = para === sel[0].para ? sel[0].off : 0, end = para === sel[1].para ? sel[1].off : ops.text(at(sel[0], para, 0)).length;
        for (;;) {
          const p = at(sel[0], para, 0), text = ops.text(p), w = H.nextWord(d, text, from, end);
          if (!w) break;
          found++;
          editor.select(at(p, para, w[0]), at(p, para, w[1]));
          const ko = text.slice(...w), r = await D.hanjaDialog(dialog, d, [ko], true);
          if (!r) { editor.go(at(p, para, w[1])); return; }
          if (r.skip) { from = w[1]; continue; }
          const put = H.shaped(r.form, r.han, ko);
          editor.edit(() => H.swapText(ops, p, w[0], w[1], put));
          from = w[0] + put.length; end += put.length - ko.length; n++;
        }
      }
      notify(n ? `${n}곳을 한자로 바꿨습니다.` : found ? '바꾼 곳이 없습니다.' : '고른 글에 한자로 바꿀 낱말이 없습니다.');
      return;
    }
    const p = editor.caret, text = ops.text(p), w = H.wordsAt(d, text, p.off);
    if (!w) { notify('커서 앞에 한자로 바꿀 한글이 없습니다.'); return; }
    const [s, e] = w.words[0];
    if (w.kind === 'han') {
      const han = text.slice(s, e), list = [...han].length === 1 ? d.sounds(han, true) : null;
      const ko = list?.length > 1 ? await D.soundDialog(dialog, han, list) : d.toHangul(han);
      if (ko === han) notify('소리를 모르는 한자입니다.'); else if (ko) editor.edit(() => H.swapText(ops, p, s, e, ko));
      return;
    }
    const r = await D.hanjaDialog(dialog, d, w.words.map((x) => text.slice(...x)));
    if (r?.han) { const [a, b] = w.words[r.word]; editor.edit(() => H.swapText(ops, p, a, b, H.shaped(r.form, r.han, text.slice(a, b)))); }
  }
  async function toHangul() {
    const { ops } = editor, sel = editor.selection();
    if (!sel) { notify('한글로 바꿀 곳을 고르십시오.'); return; }
    const d = await hanja(), form = await D.toHangulDialog(dialog);
    if (!form) return;
    let n = 0;
    editor.edit(() => { n = H.allToHangul(ops, d, sel[0], sel[1], form); return n ? at(sel[0], sel[0].para, sel[0].off) : false; });
    notify(n ? `${n}곳을 한글로 바꿨습니다.` : '고른 글에 한자가 없습니다.');
  }
  async function meaning() { const t = await D.meaningDialog(dialog, await hanja(), radicals); if (t) editor.typeText(t); }

  async function myHanja() {
    const d = await hanja(), s = editor.selection(), t = s && s[0].para === s[1].para ? editor.ops.text(s[0], s[0].off, s[1].off - s[0].off) : '';
    const list = await D.myHanjaDialog(dialog, d, mine(), /^[가-힣]{1,10}$/.test(t) ? t : '');
    if (!list) return;
    try { localStorage.setItem(MINE, JSON.stringify(list)); } catch { notify('저장하지 못했습니다.'); }
    d.setMine(list);
  }
  async function roman() {
    if (!editor.onlyBody('로마자를 넣을')) return;
    const s = editor.selection();
    if (s && s[0].para !== s[1].para) { notify('한 문단 안에서만 고를 수 있습니다.'); return; }
    const [R, { LOAN }] = await Promise.all([import('./romanize.js'), import('../spell/rules/tables.js')]);
    const t = await D.romanDialog(dialog, s ? editor.ops.text(s[0], s[0].off, s[1].off - s[0].off).replace(/\uFFFC/g, '') : '', { ...R, table: LOAN, mine: pairs(get('spell.roman')) });
    if (t) editor.typeText(t);
  }
  /** 고른 글 속 숫자의 합계·평균, 또는 셈식의 답 */
  async function calcText() {
    if (!editor.onlyBody('셈을 할')) return;
    const { ops } = editor, s = editor.selection();
    if (!s) { notify('숫자나 셈식을 고르십시오. (예: 3 × (4 + 5))'); return; }
    const L = []; for (let k = s[0].para; k <= s[1].para; k++) { const t = ops.text(at(s[0], k, 0)); L.push(t.slice(k === s[0].para ? s[0].off : 0, k === s[1].para ? s[1].off : t.length)); }
    const list = results(L.join('\n').replace(/\uFFFC/g, ' '));
    if (!list.length) { notify('셈할 숫자가 없습니다.'); return; }
    const r = await D.calcTextDialog(dialog, list, show);
    if (!r) return;
    if (r.replace) { editor.typeText(r.text); return; }
    editor.select(s[1], s[1]); editor.typeText((/\s$/.test(L.at(-1)) ? '' : ' ') + r.text);
  }
  /** 옛 코드(한양 PUA)로 적힌 옛한글을 유니코드 자모로 */
  function oldHangul() {
    const { ops } = editor, make = (t) => ops.doc.constructor.expandOldHangul(t), JAMO = /^[\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]+$/;
    let n = 0, more = 0; // more: 커서 앞에서 늘어난 글자
    editor.edit((c) => {
      const jobs = [];
      for (const { p } of walk(ops)) { const t = ops.text(p); for (let i = t.length - 1; i >= 0; i--) if (t[i] >= '\ue000' && t[i] <= '\uf8ff') { const w = make(t[i]); if (JAMO.test(w)) jobs.push([at(p, p.para, i), w]); } }
      for (const [p, w] of jobs) { const shape = ops.charShape(p); ops.replaceShort(p, 1, w); ops.applyCharShape(p, at(p, p.para, p.off + w.length), shape); n++; if (p.sec === c.sec && p.para === c.para && p.off < c.off && JSON.stringify(p.cell || null) === JSON.stringify(c.cell || null) && !p.box === !c.box) more += w.length - 1; }
      return n ? at(c, c.para, Math.min(c.off + more, ops.len(c))) : false;
    }, { table: true, batch: true });
    notify(n ? `옛한글 ${n}글자의 코드를 바꿨습니다.` : '바꿀 옛한글이 없습니다.');
  }
  const RUN = { 'old-hangul': oldHangul, 'calc-text': calcText, 'hanja-mine': myHanja, romanize: roman, equation: () => equation(), hanja: toHanja, 'to-hangul': toHangul, 'hanja-mean': meaning };
  return {
    async command(cmd) {
      if (!Object.hasOwn(RUN, cmd)) return false;
      try { await RUN[cmd](); } catch (e) { if (cmd === 'equation') throw e; console.error(e); notify('한자 자료를 읽지 못했습니다.'); }
      if (!document.querySelector('.od-dlg')) editor.focus();
      return true;
    },
    /** 두 번 누른 자리의 수식을 고친다. side: 수식의 왼쪽 반(1)·오른쪽 반(-1) */
    openAt(p, side) { const now = E.equationAt(editor.ops, p, side); if (!now) return false; equation(now); return true; },
  };
}
