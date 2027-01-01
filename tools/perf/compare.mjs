// 커밋 여럿을 차례로 만들어 속도와 그림을 견준다: node tools/perf/compare.mjs <앞 커밋> <뒤 커밋>... [--times 10] [--rounds 3] [--docs heavy,photos] [--no-shots]
// 저장소 밖 임시 폴더에 커밋마다 받아(git worktree) npm ci와 vite build를 하고, 커밋을 번갈아 가며 잰다. 저장소의 파일은 바꾸지 않는다.
// 마지막에 이슈나 PR에 그대로 붙일 표를 내고 같은 것을 <임시 폴더>/result.md에 둔다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { findBrowser } from './browser.mjs';
import { KINDS, measure, memory, middle } from './measure.mjs';
import { compareShots } from './shots.mjs';

const args = process.argv.slice(2), take = (name, base) => { const i = args.indexOf(name); return i < 0 ? base : args.splice(i, 2)[1]; };
const times = Number(take('--times', 10)), rounds = Number(take('--rounds', 3)), names = take('--docs', 'heavy,photos').split(','), noShots = args.includes('--no-shots'), commits = args.filter((a) => !a.startsWith('--'));
if (!commits.length) { console.log('node tools/perf/compare.mjs <앞 커밋> <뒤 커밋>... [--times 10] [--rounds 3] [--docs heavy,photos] [--no-shots]'); process.exit(1); }
const repo = path.resolve(import.meta.dirname, '../..'), home = path.join(os.tmpdir(), 'openduru-perf');
const run = (cmd, list, cwd, shell = false) => { const r = spawnSync(cmd, list, { cwd, shell, encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`${cmd} ${list.join(' ')}\n${(r.stderr || r.stdout || r.error?.message || '').slice(-2000)}`); return r.stdout.trim(); };
findBrowser(); fs.mkdirSync(home, { recursive: true });

const apps = commits.map((c) => {
  const sha = run('git', ['rev-parse', '--verify', `${c}^{commit}`], repo), title = run('git', ['log', '-1', '--format=%s', sha], repo), dir = path.join(home, sha.slice(0, 12));
  if (!fs.existsSync(path.join(dir, 'dist/index.html'))) {
    console.log(`만드는 중: ${sha.slice(0, 7)} ${title}`);
    if (!fs.existsSync(path.join(dir, 'package.json'))) { run('git', ['worktree', 'prune'], repo); run('git', ['worktree', 'add', '--detach', dir, sha], repo); }
    run('npm', ['ci'], dir, true); run('npx', ['vite', 'build'], dir, true);
  }
  return { sha, title, dist: path.join(dir, 'dist'), got: Object.fromEntries(names.map((n) => [n, { one: { type: [], undo: [] }, many: { type: [], undo: [] } }])) };
});
const docs = path.join(home, 'docs');
console.log(run('node', [path.join(import.meta.dirname, 'make-doc.mjs'), docs], repo));
const file = (n) => path.join(docs, `${n}.hwpx`);
for (let r = 0; r < rounds; r++) for (const n of names) for (const a of r % 2 ? [...apps].reverse() : apps) {
  const got = await measure(a.dist, file(n), times);
  for (const [k] of KINDS) { a.got[n][k].type.push(...got[k].type); a.got[n][k].undo.push(...got[k].undo); }
  const say = (list) => `${Math.round(middle(list.map((x) => x.shown)))} / ${Math.round(middle(list.map((x) => x.blocked)))}ms`;
  console.log(`${r + 1}번째 ${n} ${a.sha.slice(0, 7)}: ${KINDS.map(([k, t]) => `${t} 글자 ${say(got[k].type)}, 되돌리기 ${say(got[k].undo)}`).join(' · ')}${got.errors.length ? `, 오류 ${got.errors.length}개: ${got.errors[0].split('\n')[0]}` : ''}`);
}
const spread = (list, k) => { const s = list.map((x) => x[k]).sort((a, b) => a - b), at = (q) => Math.round(s[Math.round((s.length - 1) * q)]); return `${Math.round(middle(s))} (${at(0.25)}~${at(0.75)}, 가장 길 때 ${at(1)})`; };
const most = (list, k) => Math.max(...list.map((x) => x[k]));
const out = [`사진 30MB 문서(heavy: 6쪽, 표 안의 큰 사진 24장 / photos: 8쪽, 사진 12장), 두 쪽 나란히, 커밋마다 ${times}번씩 ${rounds}차례(번갈아). 가운뎃값(가운데 절반의 폭, 가장 길 때), ms.`, '', '| 문서 | 문단 | 커밋 | 글자: 보일 때까지 | 글자: 뒤에 막는 시간 | 되돌리기: 보일 때까지 | 되돌리기: 뒤에 막는 시간 | 그리기(글자/되돌리기) | 하얘진 화면(쪽/목록) |', '|---|---|---|---|---|---|---|---|---|'];
for (const n of names) for (const [k, t] of KINDS) for (const app of apps) { const a = app.got[n][k]; out.push(`| ${n} | ${t} | ${app.sha.slice(0, 7)} ${app.title} | ${spread(a.type, 'shown')} | ${spread(a.type, 'blocked')} | ${spread(a.undo, 'shown')} | ${spread(a.undo, 'blocked')} | ${middle(a.type.map((x) => x.draws))} / ${middle(a.undo.map((x) => x.draws))} | ${most([...a.type, ...a.undo], 'blankPages')} / ${most([...a.type, ...a.undo], 'blankThumbs')} |`); }
out.push('', '문서를 8번 여닫은 뒤(남은 blob 주소, 자바스크립트 메모리):');
for (const a of apps) { const m = await memory(a.dist, file(names[0])); out.push(`- ${a.sha.slice(0, 7)}: 주소 ${m.map((x) => x.urls).join(' → ')}개, ${m.map((x) => x.heapMB).join(' → ')}MB`); }
if (!noShots && apps.length > 1) {
  const r = await compareShots(apps[0].dist, apps.at(-1).dist, path.join(home, 'shots'), [...names, 'looks'].map(file));
  out.push('', `그림 견주기(${apps[0].sha.slice(0, 7)}과 ${apps.at(-1).sha.slice(0, 7)}): ${r.same ? '화면과 인쇄·PDF의 그림이 모두 같다' : '다른 것이 있다'}`, ...r.lines);
}
out.push('', `컴퓨터: ${os.type()} ${os.release()}, ${os.cpus()[0]?.model.trim()}, 메모리 ${Math.round(os.totalmem() / 2 ** 30)}GB, 브라우저 ${path.basename(findBrowser())}`);
fs.writeFileSync(path.join(home, 'result.md'), out.join('\n'));
console.log(`\n${out.join('\n')}\n\n같은 글: ${path.join(home, 'result.md')}`);
