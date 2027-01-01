// 화면의 한국어 글을 모은다: node tools/i18n/extract.mjs [아직 없는 것만 적을 파일.json]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SKIP, appKeys, htmlKeys, pairBad, transform } from './core.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const walk = (d) => readdirSync(ROOT + d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
export const PAGES = ['index.html', 'mobile.html', 'job.html', 'menu.html', 'playlist.html'];
/** → Map(글 → 나온 곳들), odd: 견주는 데 쓴 글 */
export function gather() {
  const all = new Map(), odd = new Map(), add = (m, k, at) => { if (!m.has(k)) m.set(k, []); m.get(k).push(at); };
  for (const f of PAGES) for (const k of htmlKeys(readFileSync(ROOT + f, 'utf8'))) add(all, k, f);
  for (const f of walk('src').filter((x) => x.endsWith('.js') && !SKIP.test(x))) {
    const code = readFileSync(ROOT + f, 'utf8'), r = transform(code, f), line = (at) => `${f}:${code.slice(0, at).split('\n').length}`;
    if (r) { for (const k of r.keys) add(all, k.key, line(k.at)); for (const k of r.odd) add(odd, k.key, line(k.at)); }
  }
  for (const g of JSON.parse(readFileSync(`${ROOT}src/formats.json`, 'utf8')).groups) for (const k of [g.title, g.does, ...g.exts.map((e) => e.name)]) if (/[가-힣]/.test(k)) add(all, k, 'src/formats.json');
  for (const f of walk('src-tauri/src').filter((x) => /\.rs$/.test(x) && !/(rights|mac_menu)\.rs$/.test(x))) for (const k of appKeys(readFileSync(ROOT + f, 'utf8'), true)) add(all, k, f);
  for (const f of walk('src-tauri/crates/pdfconvert/src').filter((x) => /\.rs$/.test(x) && !/cli\.rs$/.test(x))) for (const k of appKeys(readFileSync(ROOT + f, 'utf8'), true)) add(all, k, f);
  for (const f of walk('src-tauri/android').filter((x) => /\.kt$/.test(x))) for (const k of appKeys(readFileSync(ROOT + f, 'utf8').replace(/say\("[^"]*", /g, '('), false)) add(all, k, f); // say(한국어, 영어)는 코틀린이 스스로 고른다
  return { all, odd };
}
export const table = () => JSON.parse(readFileSync(`${ROOT}src/i18n/en.json`, 'utf8'));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { all, odd } = gather(), en = table(), left = [...all].filter(([k]) => !(k in en)), bad = [...all].filter(([k]) => k in en && pairBad(k, en[k]));
  console.log(`글 ${all.size}개, 아직 없는 것 ${left.length}개, 짝이 틀린 것 ${bad.length}개, 쓰지 않는 것 ${Object.keys(en).filter((k) => !all.has(k)).length}개, 견주는 글 ${odd.size}개`);
  for (const [k] of bad.slice(0, 20)) console.log(`  ${pairBad(k, en[k])}: ${k} → ${en[k]}`);
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(left.map(([ko, at]) => ({ ko, at: at.slice(0, 3) })), null, 1));
  if (process.argv[3]) writeFileSync(process.argv[3], [...odd].map(([k, at]) => `${all.has(k) ? '*' : ' '} ${k}\t${at.join(' ')}`).join('\n'));
}
