// 맞춤법 큰 모드의 모델 파일(98MB): 받아 두기, 고르기, 읽기, 지우기. 공식 배포처에서 한 번만 받고 그 뒤로는 인터넷을 쓰지 않는다.
import { readPath } from '../platform.js';
import { MODEL } from './client.js';

const app = () => window.__TAURI__?.core?.invoke;
const place = () => window.__TAURI__.core.invoke('spell_model_path');
const matches = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('') === MODEL.sha;

export const canBig = () => !!app();
export const haveModel = async () => !!app() && (await place())[1];
export async function readModel() {
  if (!app()) return null;
  const [path, have] = await place();
  if (!have) return null;
  const b = await readPath(path);
  return b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer;
}
export const removeModel = () => window.__TAURI__.core.invoke('spell_model_remove');

/** 모델이 없으면 받을지 묻고 받는다 → 쓸 수 있게 되었는가 */
export async function offerModel({ askChoice, notify }) {
  if (!canBig()) { notify('큰 모드는 설치한 앱에서만 쓸 수 있습니다.'); return false; }
  if (await haveModel()) return true;
  const a = await askChoice({
    title: '맞춤법 큰 모드',
    text: `모델 파일 ${MODEL.mb}MB를 GitHub에서 내려받습니다. 메모리를 약 800MB 더 씁니다.`,
    buttons: [{ a: 'cancel', label: '취소' }, { a: 'file', label: '받아 둔 파일 고르기' }, { a: 'get', label: `내려받기 (${MODEL.mb}MB)`, primary: true }],
  });
  if (a === 'get') return download(notify);
  if (a !== 'file') return false;
  const from = await window.__TAURI__.dialog.open({ multiple: false, title: 'Kiwi 모델 파일 고르기', filters: [{ name: 'Kiwi 모델 (kiwi_model_v0.26.0_base.tgz)', extensions: ['tgz', 'gz'] }] });
  if (typeof from !== 'string') return false;
  try { await window.__TAURI__.core.invoke('spell_model_take', { from }); } catch (e) { notify(String(e)); return false; }
  return check(notify);
}
async function check(notify) {
  const b = await readModel();
  if (b && await matches(b)) return true;
  await removeModel();
  notify('받은 파일이 올바르지 않습니다. 다시 받으십시오.');
  return false;
}
async function download(notify) {
  const box = document.createElement('div');
  box.className = 'od-spell-get'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '맞춤법 모델 내려받기');
  box.innerHTML = '<p>맞춤법 큰 모드 받는 중</p><progress max="100" value="0" aria-label="받은 정도"></progress><div><span></span><button type="button">취소</button></div>';
  document.body.append(box);
  const bar = box.querySelector('progress'), said = box.querySelector('span'), mb = (n) => Math.round(n / 1e6);
  const off = await window.__TAURI__.event.listen('spell-model', ({ payload: [got, all] }) => { bar.value = (got / all) * 100; said.textContent = `${mb(got)} / ${mb(all)}MB`; });
  box.querySelector('button').onclick = () => { window.__TAURI__.core.invoke('spell_model_stop'); said.textContent = '그만두는 중…'; };
  try {
    await window.__TAURI__.core.invoke('spell_model_get');
    box.querySelector('p').textContent = '받은 파일 확인 중'; box.querySelector('button').hidden = true;
    return await check(notify);
  } catch (e) { notify(String(e) === 'STOP' ? '내려받기를 취소했습니다.' : String(e)); return false; } finally { off(); box.remove(); }
}
