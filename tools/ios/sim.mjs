// iOS 시뮬레이터에서 손으로 확인할 때 쓰는 것을 한데 모았다(docs/APPLE.md 2-4). 켜진 시뮬레이터 하나를 쓴다.
//   node tools/ios/sim.mjs put <파일…>   '나의 iPhone'(파일 앱)에 넣는다(그 시뮬레이터에서 파일 앱을 한 번은 열어 두어야 한다)
//   node tools/ios/sim.mjs tap <x> <y> [기다릴 초]   웹 화면을 누른다(점 단위. XcodeBuildMCP의 tap은 웹뷰가 받지 않는다)
//   node tools/ios/sim.mjs shot <이름>   화면을 찍어 작게 줄인다 → 그 자리와, 그림 좌표를 tap 좌표로 바꾸는 수를 알린다
//   node tools/ios/sim.mjs left   앱 임시 폴더에 남은 사본 수(탭을 모두 닫거나 앱을 다시 켠 뒤 0이어야 한다)
//   node tools/ios/sim.mjs fresh   웹뷰 캐시를 지우고 앱을 다시 켠다(npm install 뒤 꾸밈 없는 화면이 뜰 때)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const APP = 'com.openduru.app';
const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const sim = (...a) => run('xcrun', ['simctl', ...a]);

function booted() {
  const all = Object.values(JSON.parse(sim('list', 'devices', 'booted', '-j')).devices).flat();
  if (all.length !== 1) { console.error(all.length ? '켜진 시뮬레이터가 여럿입니다. 하나만 켜 두십시오.' : '켜진 시뮬레이터가 없습니다. npm run tauri ios dev 로 켜십시오.'); process.exit(1); }
  return all[0].udid;
}
/** XcodeBuildMCP에 들어 있는 axe. 따로 깔지 않는다 */
function axe() {
  const npx = path.join(os.homedir(), '.npm/_npx');
  for (const d of fs.existsSync(npx) ? fs.readdirSync(npx) : []) {
    const f = path.join(npx, d, 'node_modules/xcodebuildmcp/bundled/axe');
    if (fs.existsSync(f)) return f;
  }
  console.error('axe가 없습니다. XcodeBuildMCP를 한 번 켜면 생깁니다(npx xcodebuildmcp).'); process.exit(1);
}
/** 파일 앱의 '나의 iPhone' 폴더 */
function myIphone(udid) {
  const groups = path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices', udid, 'data/Containers/Shared/AppGroup');
  for (const g of fs.readdirSync(groups)) {
    const meta = path.join(groups, g, '.com.apple.mobile_container_manager.metadata.plist');
    if (fs.existsSync(meta) && run('plutil', ['-extract', 'MCMMetadataIdentifier', 'raw', '-o', '-', meta]) === 'group.com.apple.FileProvider.LocalStorage') return path.join(groups, g, 'File Provider Storage');
  }
  console.error('나의 iPhone 폴더를 찾지 못했습니다. 시뮬레이터에서 파일 앱을 한 번 여십시오.'); process.exit(1);
}
const data = (udid) => sim('get_app_container', udid, APP, 'data');
const count = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).length : 0);

const [what, ...args] = process.argv.slice(2), udid = booted();
if (what === 'put') {
  const to = myIphone(udid);
  for (const f of args) { fs.copyFileSync(f, path.join(to, path.basename(f))); console.log(`넣음: ${path.basename(f)}`); }
} else if (what === 'tap') {
  const [x, y, wait = '2'] = args;
  run(axe(), ['touch', '-x', x, '-y', y, '--down', '--up', '--delay', '0.15', '--udid', udid]);
  execFileSync('sleep', [wait]);
} else if (what === 'shot') {
  const out = path.join(os.tmpdir(), `duru-${args[0] || 'shot'}.png`);
  sim('io', udid, 'screenshot', out); run('sips', ['-Z', '600', out]);
  // tap은 점 단위다. 줄인 그림의 좌표에 이 수를 곱하면 점이 된다
  const px = Number(run('sips', ['-g', 'pixelWidth', out]).match(/pixelWidth: (\d+)/)[1]);
  const pt = JSON.parse(run(axe(), ['describe-ui', '--udid', udid]))[0].frame.width;
  console.log(`${out}\n그림 좌표 × ${(pt / px).toFixed(3)} = tap 좌표(점)`);
} else if (what === 'left') {
  const tmp = path.join(data(udid), 'tmp'), docs = path.join(data(udid), 'Documents/Inbox');
  for (const d of ['inbox', 'out', 'media', 'given']) console.log(`${d}: ${count(path.join(tmp, d))}`);
  console.log(`Documents/Inbox: ${count(docs)}`);
} else if (what === 'fresh') {
  const d = data(udid);
  try { sim('terminate', udid, APP); } catch { /* 꺼져 있음 */ }
  // com.apple.WebKit.Networking: 웹뷰가 받은 화면 파일을 둔다. 남으면 옛 화면이 그대로 뜬다(iPad에서 봄)
  for (const c of ['Library/Caches/WebKit', 'Library/Caches/com.apple.WebKit.Networking', `Library/Caches/${APP}`]) fs.rmSync(path.join(d, c), { recursive: true, force: true });
  sim('launch', udid, APP); console.log('캐시를 지우고 다시 켰습니다');
} else {
  console.error('쓰는 법: node tools/ios/sim.mjs put|tap|shot|left|fresh (파일 맨 위 설명)'); process.exit(1);
}
