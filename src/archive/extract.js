// 풀기의 차례: 무엇을 어디에 풀지 정하고, 암호와 같은 이름을 묻고, 디스크에 푼다. 앱의 압축 탭과 탐색기 메뉴의 작은 창이 함께 쓴다.
import { sizeText } from '../platform.js';
import { askChoice, askPassword } from '../ui/dialog.js';
import { whyText } from './client.js';
import { planExtract, showName, stemOf, safePart } from './names.js';

/** 풀 폴더 안에 새로 만들 폴더의 이름. 만들지 않으면 '' */
export function subFolder(name, plan, where, oneFolder = true) {
  if (where === 'here' || (plan.top && oneFolder)) return '';
  if (where === 'smart' && !plan.dirs.length && plan.files.length === 1) return '';
  return safePart(stemOf(name)) || '풀기';
}
/** 끝의 빗금을 뗀 자리. 드라이브 맨 위(C:\\)와 '/'는 그대로 둔다. 'C:'만으로는 다른 자리가 된다 */
export const trimEnd = (p) => { const s = p.replace(/[\\/]+$/, ''); return !s ? p : /^[a-z]:$/i.test(s) ? `${s}\\` : s; };
/** 뺀 것을 알리는 글 */
export function leftText(plan) {
  const by = (w) => plan.skipped.filter((s) => s.why === w).length;
  return [by('program') && `프로그램·바로 가기 ${by('program')}개는 풀지 않았습니다.`, by('link') && `다른 파일을 가리키는 것 ${by('link')}개는 뺐습니다.`, by('name') && `이름을 쓸 수 없는 것 ${by('name')}개는 뺐습니다.`].filter(Boolean);
}

/** 암호가 걸린 것이 있으면 맞을 때까지 묻는다. 그만두면 false */
export async function unlock(arc, want, { password = askPassword, wait = () => {} } = {}) {
  const locked = want.filter((i) => arc.entries[i]?.locked);
  if (!locked.length || arc.password != null) return true;
  const small = locked.sort((a, b) => arc.entries[a].size - arc.entries[b].size)[0]; // 가장 작은 것으로 맞는지 본다
  for (let wrong = false; ; wrong = true) {
    const pw = await password(arc.name, wrong);
    if (pw == null) return false;
    arc.password = pw; wait(true);
    try {
      if (arc.native) { const r = await arc.check([small]); if (r.failed.some((f) => f[1] === 'wrong-password')) throw Object.assign(new Error(), { code: 'wrong-password' }); } else await arc.read(small);
      return true;
    } catch (e) { if (e.code !== 'wrong-password') return true; arc.password = null; } finally { wait(false); }
  }
}
/** 터무니없이 커지는 파일은 한 번 묻는다 */
export async function sizeOk(arc, total, ask = askChoice) {
  const packed = arc.bytes || arc.entries.reduce((n, e) => n + e.packed, 0);
  if (total < 1024 ** 3 || total < packed * 100) return true;
  return (await ask({ title: '풀면 아주 커지는 파일', text: `풀면 압축 파일의 100배가 넘는 ${sizeText(total)}가 됩니다. 푸시겠습니까?`, buttons: [{ a: 'cancel', label: '취소', primary: true }, { a: 'go', label: '풀기' }] })) === 'go';
}

/**
 * 앱에서 디스크로 푼다. base: 풀 폴더, where: smart · folder · here, opts: options.js의 값
 * 그만두면 null, 아니면 { done, failed: ['이름: 까닭'], skipped, renamed, root, lines }
 */
export async function extractTo(arc, want, { base, where, opts, strip = '', step = () => {}, wait = () => {}, ask = askChoice, password = askPassword }) {
  const plan = planExtract(arc.entries, want, { programs: opts.programs, strip });
  if (!plan.files.length && !plan.dirs.length) return { done: 0, failed: [], root: base, lines: ['풀 파일이 없습니다.', ...leftText(plan)] };
  const total = plan.files.reduce((n, f) => n + arc.entries[f.i].size, 0);
  if (!(await sizeOk(arc, total, ask))) return null;
  if (!(await unlock(arc, plan.files.map((f) => f.i), { password, wait }))) return null;
  const dest = trimEnd(base), sub = subFolder(arc.name, plan, where, opts.oneFolder), at = (p) => (sub ? `${sub}/${p}` : p);
  const { same: n, free } = await arc.look(dest, plan.files.map((f) => at(f.path)));
  if (free != null && free < total && (await ask({ title: '공간 부족', text: `디스크 공간이 부족합니다(필요 ${sizeText(total)}, 남음 ${sizeText(free)}). 푸시겠습니까?`, buttons: [{ a: 'cancel', label: '취소', primary: true }, { a: 'go', label: '풀기' }] })) !== 'go') return null;
  let same = opts.same;
  if (n && same === 'ask') {
    same = await ask({ title: '같은 이름의 파일', text: `풀 폴더에 같은 이름의 파일이 ${n}개 있습니다.`, focus: 'number', buttons: [{ a: 'number', label: '번호를 붙여 둘 다 두기', primary: true }, { a: 'over', label: '덮어쓰기', danger: true }, { a: 'skip', label: '건너뛰기' }, { a: 'cancel', label: '취소' }] });
    if (same === 'cancel') return null;
  }
  const slash = dest.includes('\\') ? '\\' : '/', inner = sub || (plan.top && where !== 'here' ? plan.top : ''), root = inner ? `${dest}${dest.endsWith(slash) ? '' : slash}${inner}` : dest;
  const r = await arc.extract({ dest: base, files: plan.files.map((f) => [f.i, at(f.path), Date.parse(arc.entries[f.i].time) || 0]), dirs: [...(sub ? [sub] : []), ...plan.dirs.map(at)], same: same === 'ask' ? 'number' : same, zone: opts.zone }, step);
  const failed = r.failed.map(([i, code, message]) => `${showName(arc.entries[i].name)}: ${whyText({ code, message })}`);
  const lines = [r.done ? `파일 ${r.done.toLocaleString('ko-KR')}개를 ${inner ? `'${inner.split('/').pop()}' 폴더에` : ''} 풀었습니다.`.replace('  ', ' ') : '푼 파일이 없습니다.'];
  if (r.renamed) lines.push(`같은 이름이 있던 ${r.renamed}개는 번호를 붙였습니다.`);
  if (r.skipped) lines.push(`같은 이름이 있던 ${r.skipped}개는 건너뛰었습니다.`);
  lines.push(...leftText(plan));
  if (failed.length) lines.push(`${failed.length}개는 풀지 못했습니다.`, ...failed.slice(0, 5).map((x) => `· ${x}`));
  return { ...r, failed, root, lines };
}
/** 검사하고 결과를 글로. 그만두면 null */
export async function checkAll(arc, want, { step, wait, password } = {}) {
  const all = want.filter((i) => !arc.entries[i].dir && !arc.entries[i].link);
  if (!(await unlock(arc, all, { password, wait }))) return null;
  let r;
  if (arc.native) r = await arc.check(all, step);
  else { r = { done: 0, failed: [] }; let n = 0; await arc.each(all, (i, b, e) => { step?.({ at: ++n, total: all.length, name: arc.entries[i].name }); if (e) r.failed.push([i, e.code, e.message]); else r.done++; }); }
  if (!r.failed.length) return { ok: true, text: `파일 ${r.done.toLocaleString('ko-KR')}개에 이상이 없습니다.` };
  return { ok: false, text: [`${r.failed.length}개에 문제가 있습니다. (이상 없음 ${r.done}개)`, ...r.failed.slice(0, 8).map(([i, code, message]) => `· ${showName(arc.entries[i].name)}: ${whyText({ code, message })}`)].join('\n') };
}
