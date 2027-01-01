// 체크섬 창: 받은 파일이 보낸 것과 같은지 견주는 값을 보이고, 받은 값을 붙여 넣으면 맞는지 알려 준다.
import './view.css';
import { sizeText } from '../platform.js';
import { dialog, esc } from '../ui/dialog.js';
import { whyText } from './client.js';
import { nativeHash } from './native.js';

const KINDS = [['crc32', 'CRC32'], ['md5', 'MD5'], ['sha1', 'SHA-1'], ['sha256', 'SHA-256']];
export async function openHash(paths, { notify, onclose } = {}) {
  const d = dialog('체크섬', `<div class="oar-hash" tabindex="-1"><p>계산 중</p></div>
    <label class="oar-same">값 비교 <input type="text" spellcheck="false" autocomplete="off" placeholder="비교할 값" disabled /></label><p class="oar-verdict" role="status"></p>
    <footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="copy" disabled>모두 복사하기</button><button class="primary" data-act="close">닫기</button></footer>`, { wide: true });
  const stop = {}; let gone = false; d.onclose = () => { gone = true; stop.now?.(); onclose?.(); };
  let all;
  try { all = await nativeHash(paths, (s) => d.progress(s.total ? s.at / s.total : 0, s.name), stop); } catch (e) { if (!gone) { d.close(); notify(e.code ? whyText(e) : `계산하지 못했습니다.\n${e.message || e}`); } return; }
  if (gone) return;
  d.progress(0, '');
  const name = (p) => p.split(/[\\/]/).pop();
  d.$('.oar-hash').innerHTML = all.map((f) => `<section><h3>${esc(name(f.path))}${f.error ? '' : `<small>${sizeText(f.size)}</small>`}</h3>${f.error ? `<p>${esc(whyText({ code: 'disk', message: f.error }))}</p>` : `<dl>${KINDS.map(([k, t]) => `<dt>${t}</dt><dd><code>${f[k]}</code><button data-copy="${f[k]}">복사</button></dd>`).join('')}</dl>`}</section>`).join('');
  const copy = d.$('[data-act="copy"]'), same = d.$('.oar-same input'); copy.disabled = same.disabled = false;
  const put = async (text, b, back) => { await navigator.clipboard.writeText(text); b.textContent = '복사됨'; setTimeout(() => { b.textContent = back; }, 1200); };
  copy.onclick = () => put(all.filter((f) => !f.error).map((f) => [name(f.path), ...KINDS.map(([k, t]) => `${t}: ${f[k]}`)].join('\n')).join('\n\n'), copy, '모두 복사하기');
  d.box.addEventListener('click', (e) => { const b = e.target.closest('[data-copy]'); if (b) put(b.dataset.copy, b, '복사'); });
  same.addEventListener('input', () => {
    const q = same.value.replace(/[\s-]/g, '').toLowerCase(), hit = q && all.find((f) => KINDS.some(([k]) => f[k] === q)), say = d.$('.oar-verdict');
    say.className = `oar-verdict ${!q ? '' : hit ? 'good' : 'bad'}`; say.textContent = !q ? '' : hit ? `같습니다. (${name(hit.path)})` : '다릅니다.';
  });
}
