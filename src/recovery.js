import { isMobileApp, readPath } from './platform.js';
import { recoveryBox } from './recovery-box.js';
// 복구 사본: 저장하지 않은 고친 내용이 있으면 문서를 이 기기에 써 둔다. 설치한 PC 앱은 앱 데이터의 recovery 폴더, 안드로이드·iOS·웹은 브라우저 저장소(recovery-box.js).
// 때는 셋이다(앞의 둘은 설정에서 바꾼다): 조용한 지 30초가 지났을 때, 쉬지 않고 고치고 있으면 30초마다(만드는 데 오래 걸리는 문서는 10분마다), 앱이나 창이 뒤로 갈 때(recoverNow).
// 원본 파일과 저장 상태는 건드리지 않는다. 저장하거나, 고친 것을 버리고 닫으면 지운다.
// 앱을 켤 때 남은 사본이 있으면 되살릴지 묻고(목록은 list.json), 같은 파일을 다시 열 때도 묻는다. 암호·배포용 문서는 사본을 만들지 않는다.
// (이음오피스 결정 0061의 생각을 참고해 오픈두루에 맞게 새로 썼다.)

const disk = () => { const t = typeof window !== 'undefined' ? window.__TAURI__ : undefined; return t?.fs?.writeFile && t?.path?.appDataDir && t?.fs?.mkdir ? t : null; };
const tauri = () => disk() || recoveryBox();
const HOLD = 7 * 24 * 60 * 60_000; // 웹의 사본은 이만큼 지나면 지운다. 함께 쓰는 컴퓨터일 수 있다. 안드로이드와 iOS 앱은 지우지 않는다

const RUN = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); // 창이 여럿이어도 겹치지 않게
const mine = `openduru-run-${RUN}`;
/** 이 화면이 켜져 있다는 표시. 브라우저 창이 여럿일 때, 다른 창에서 아직 고치고 있는 문서를 되살리지 않게 한다. 화면이 꺼지면 저절로 풀린다 */
let held = false;
function hold() { if (held || disk() || !globalThis.navigator?.locks) return; held = true; navigator.locks.request(mine, () => new Promise(() => {})).catch(() => {}); }
const awake = async () => new Set([mine, ...((await globalThis.navigator?.locks?.query?.())?.held || []).map((l) => l.name)]);
const alone = (fn) => (navigator.locks ? navigator.locks.request('openduru-recovery', fn) : fn()); // 목록 파일은 모든 창이 함께 쓴다
 let made = 0;
/** 저장한 적 없는 문서의 새 사본 이름. '새 문서 1'처럼 이름이 겹치므로 문서마다 따로 짓는다 */
export const newKey = () => keyOf(null, `${++made}`);
/** 그 탭의 사본 이름. 경로가 있으면 경로로 정하므로 null */
export const copyKey = (tab) => (tab.path ? null : tab.recoveryKey ||= newKey());
/** 경로(없으면 이름)로 사본 파일 이름을 정한다. */
function keyOf(path, name) {
  const s = (path || `untitled:${RUN}:${name}`).toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

async function dir(t) {
  const d = await t.path.join(await t.path.appDataDir(), 'recovery');
  await t.fs.mkdir(d, { recursive: true });
  return d;
}

const enc = (v) => new TextEncoder().encode(JSON.stringify(v));
const bytesAt = (t, p) => (t.box ? t.box(p) : readPath(p)); // PC의 파일은 크기를 먼저 보고 읽는다
const read = async (p) => JSON.parse(new TextDecoder().decode(await bytesAt(tauri(), p)));
/** 작은 정보 파일을 통째로 바꾼다. 쓰다 멈춰도 앞의 것이 남는다 */
async function swap(t, p, v) {
  const tmp = `${p}.openduru-tmp`;
  await t.fs.writeFile(tmp, enc(v)); await t.fs.rename(tmp, p);
}
/** 폴더를 고치는 일은 부른 차례대로 하나씩 한다. 쓰던 사본이 지우기보다 늦게 끝나 되살아나지 않게 */
let line = Promise.resolve();
const inLine = (fn) => { const now = line.then(() => alone(fn)); line = now.catch(() => {}); return now; };
/** 하던 일이 끝나기를 기다린다(앱을 닫기 전) */
export const recoveryIdle = () => Promise.race([line, new Promise((ok) => setTimeout(ok, 3000))]);

/** 남은 사본의 목록 { 사본 이름: { path, name, ext, at, file } } */
const readList = async (t, d) => {
  const p = await t.path.join(d, 'list.json');
  try { return (await t.fs.exists(p)) ? await read(p) : {}; } catch { return {}; }
};
async function changeList(t, d, fn) {
  const list = await readList(t, d); fn(list);
  await swap(t, await t.path.join(d, 'list.json'), list);
}
const KINDS = ['hwp', 'hwpx', 'odt', 'docx', 'pdf', 'xlsx', 'xlsm', 'pptx', 'pptm', 'ppsx', 'ppsm', 'potx', 'txt', 'md', 'markdown'];
/** 사본 하나가 쓰는 자리는 둘이다. 새 사본은 지금 것이 아닌 자리에 쓴다 */
const spots = (k, ext) => [`${k}.${ext}`, `${k}-2.${ext}`];
const fileOf = (k, meta) => (meta.file === spots(k, meta.ext)[1] ? meta.file : spots(k, meta.ext)[0]);

export const recoveryAvailable = () => !!tauri();
/** 사본을 브라우저 저장소에 두는가(안드로이드·iOS·웹) */
export const recoveryBoxed = () => !disk() && !!recoveryBox();

/** 사본 쓰기. meta: { path, name, ext }. 다 쓴 뒤에야 새것을 가리키므로 실패하면 앞의 사본이 남는다. still: 차례가 왔을 때도 써야 하는가. key: 저장한 적 없는 문서의 사본 이름 */
export function writeRecovery(bytes, meta, still = () => true, key = null) {
  const t = tauri();
  if (!recoveryAvailable()) return Promise.resolve();
  return inLine(async () => {
    if (!still()) return;
    const d = await dir(t), k = key || keyOf(meta.path, meta.name), mp = await t.path.join(d, `${k}.json`);
    let old = null; try { if (await t.fs.exists(mp)) old = await read(mp); } catch { /* 깨진 정보는 새로 쓴다 */ }
    const was = old?.ext ? fileOf(k, old) : null, file = spots(k, meta.ext).find((f) => f !== was);
    const full = { ...meta, at: Date.now(), file, ...(t.box ? { run: mine } : {}) }; hold();
    await t.fs.writeFile(await t.path.join(d, file), bytes);
    await swap(t, mp, full);
    await changeList(t, d, (list) => { list[k] = full; });
    if (was) try { await t.fs.remove?.(await t.path.join(d, was)); } catch { /* 다음 사본이 그 자리를 쓴다 */ }
  });
}

/** 앱이 갑자기 꺼져 남은 사본들 [{ key, path, name, ext, at }], 새것부터 */
export async function listRecovery() {
  const t = tauri();
  if (!recoveryAvailable() || !t.fs.exists) return [];
  try {
    await line;
    const d = await dir(t), out = [], on = t.box ? await awake() : null;
    for (const [key, meta] of Object.entries(await readList(t, d))) if (on?.has(meta.run)) continue;
    else if (t.box && !isMobileApp() && !(Date.now() - meta.at < HOLD)) await dropRecovery(null, null, key);
    else if (await t.fs.exists(await t.path.join(d, fileOf(key, meta)))) out.push({ ...meta, key });
    return out.sort((a, b) => b.at - a.at);
  } catch { return []; }
}

/** 그 파일의 사본이 있으면 { meta, bytes }. key: 목록에서 고른 사본 */
export async function findRecovery(path, name, key = null) {
  const t = tauri();
  if (!recoveryAvailable() || !t.fs.exists) return null;
  try {
    await line;
    const d = await dir(t);
    const k = key || keyOf(path, name);
    const mp = await t.path.join(d, `${k}.json`);
    if (!(await t.fs.exists(mp))) return null;
    const meta = await read(mp);
    const fp = await t.path.join(d, fileOf(k, meta));
    if (!(await t.fs.exists(fp))) return null;
    return { meta, bytes: await bytesAt(t, fp) };
  } catch { return null; }
}

/** 사본 지우기(저장했거나 버렸을 때). */
export function dropRecovery(path, name, key = null) {
  const t = tauri();
  if (!recoveryAvailable() || !t.fs.remove) return Promise.resolve();
  return inLine(async () => {
    const d = await dir(t), k = key || keyOf(path, name);
    await Promise.all([`${k}.json`, ...KINDS.flatMap((ext) => spots(k, ext))].map(async (f) => { const p = await t.path.join(d, f); if (await t.fs.exists(p)) await t.fs.remove(p); }));
    if (await t.fs.exists(await t.path.join(d, 'list.json'))) await changeList(t, d, (list) => { delete list[k]; });
  }).catch(() => { /* 다음에 다시 */ });
}

/** 기다리던 사본 쓰기를 그만둔다(저장했거나 닫을 때). 이미 만들고 있던 것도 쓰지 않는다 */
export function stopRecovery(tab) {
  clearTimeout(tab.recoveryTimer); clearTimeout(tab.recoveryEvery);
  tab.recoveryTimer = tab.recoveryEvery = tab.recoveryRun = tab.recoveryWrite = null;
}
/** 기다리던 사본을 지금 쓴다(앱이나 창이 뒤로 갈 때). 손가락 기기는 뒤에 있는 앱을 말없이 끈다 */
export const recoverNow = (tab) => tab?.recoveryWrite?.();
const QUICK = 200; // 사본을 만드는 데 이보다 짧게 걸리는(ms) 문서는 쉬지 않고 고쳐도 30초마다 남긴다. 글을 치는 데 걸리지 않는다
/** 문서의 사본 → { bytes, ext }. PDF만 고치던 모습 그대로 담는다(워드도 PDF 화면을 물려받아 snapshot이 있으므로 종류로 가른다) */
export async function copyOf(kind, a) { const ext = a.defaultExt(); return { bytes: await (kind === 'pdf' ? a.snapshot() : a.export(ext)), ext }; }
/** 고칠 때마다 부른다. idle: 조용해지고 몇 초 뒤, every: 마지막 사본 뒤로 몇 분마다('auto'면 문서에 맞춰, 0이면 그 방식은 쓰지 않음). onFail: 사본을 남기지 못했을 때(이어서 실패하면 한 번만) */
export function scheduleRecovery(tab, makeBytes, { idle = 30, every = 'auto', onFail = null } = {}) {
  if (!recoveryAvailable() || !tab?.adapter?.dirty || tab.noRecovery) return;
  const write = async () => {
    stopRecovery(tab);
    if (!tab.adapter?.dirty || tab.noRecovery) return;
    const run = tab.recoveryRun = {}, still = () => tab.recoveryRun === run && !tab.noRecovery;
    try {
      const t0 = performance.now(), { bytes, ext } = await makeBytes(tab); tab.recoveryCost = performance.now() - t0;
      await writeRecovery(bytes, { path: tab.path || null, name: tab.name, ext }, still, copyKey(tab)); tab.recoveryKept = true;
      tab.recoveryFailed = false;
    } catch (e) {
      console.warn('복구 사본', e);
      if (!still()) return;
      if (!tab.recoveryFailed) onFail?.(e);
      tab.recoveryFailed = true;
      tab.recoveryTimer ??= setTimeout(write, 60_000); tab.recoveryWrite = write;
    }
  };
  clearTimeout(tab.recoveryTimer);
  tab.recoveryTimer = idle > 0 ? setTimeout(write, idle * 1000) : null;
  tab.recoveryWrite = idle > 0 || every ? write : null;
  const min = every === 'auto' ? ((tab.recoveryCost ?? 0) < QUICK ? 0.5 : 10) : Number(every);
  if (min > 0) tab.recoveryEvery ??= setTimeout(write, min * 60_000);
}
