// PC 화면의 코드(도구, 변환, 압축, 사진, 소리)를 안드로이드에서 그대로 쓰게, 파일을 고르고 내려받는 자리만 바꿔 끼운다.
// 안드로이드 웹 화면은 HWP 같은 종류를 파일 창에서 흐리게 막고, 내려받기(blob)는 아예 하지 않는다.
import { LANG } from '../i18n/index.js';
import { isAndroid, lookAt, NO_FOLDER, pickFiles, pickFolder, printPdf, saveAs, saveBeside, saveOver } from './native.js';

const isFile = (e) => e instanceof HTMLInputElement && e.type === 'file';

/** 끝난 일을 알리면서 이어서 할 일을 단추로 놓는다. 단추를 누를 틈이 있게 다른 알림보다 오래 둔다 */
export function did(text, label, run, ms = 10_000) {
  document.getElementById('m-did')?.remove();
  const box = document.createElement('div'), t = document.createElement('span'), b = document.createElement('button');
  box.id = 'm-did'; box.setAttribute('role', 'status'); t.textContent = text; b.type = 'button'; b.textContent = label; b.onclick = () => { box.remove(); run(); };
  box.append(t, b); document.body.append(box); setTimeout(() => box.remove(), ms); return box;
}

/** say(글): 알림. openInput: 문서를 여는 칸(#file-input)을 누르면 부를 것. 고른 문서를 최근 문서에 남기려고 따로 받는다 */
export function setupHost({ say, openInput = null }) {
  if (!isAndroid()) return;
  window.DuruAndroid?.useLang?.(LANG);
  window.duruSave = saveAs; // platform.js가 내려받기 대신 부른다
  window.duruOver = { save: saveOver, look: lookAt }; // 태블릿: 연 파일의 자리에 저장(src/main.js의 saveTab)
  if (window.DuruAndroid?.saveBeside) window.duruBeside = saveBeside; // 태블릿: HWPX를 연 문서 옆에 저장(saveEditedAsHwpx)
  window.duruFolder = pickFolder; // 압축 보기가 여럿을 풀 때 부른다(src/archive/view.js)
  const b = () => window.DuruAndroid || window.DuruApple; // iOS는 같은 이름의 DuruApple(#372)
  window.duruUnpacked = (text) => { b().unpacked(text.split('\n')[0]); did(text, '폴더 열기', async () => { if (!(await b().openFolder())) say(NO_FOLDER); }); };
  if (b().print) { window.duruPrint = printPdf; window.duruPrintView = (title) => b().printView(title); } // iOS의 다리에는 아직 없다
  window.duruLink = (url) => b().openLink(url);
  const choose = async (input) => {
    if (openInput && input.id === 'file-input') { openInput(); return; }
    try {
      const files = await pickFiles(input.accept, input.multiple);
      if (!files.length) { input.dispatchEvent(new Event('cancel')); return; }
      const box = new DataTransfer(); for (const f of files) box.items.add(f);
      input.files = box.files; input.folders = files.map((f) => f.folder); input.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) { console.error(e); say(/[가-힣]/.test(e.message) ? e.message : '파일을 읽지 못했습니다.'); input.dispatchEvent(new Event('cancel')); }
  };
  const click = HTMLElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (isFile(this)) choose(this); else click.call(this); };
  // 사용자가 칸이나 이름표를 바로 누른 때
  document.addEventListener('click', (e) => { if (!isFile(e.target)) return; e.preventDefault(); choose(e.target); }, true);
}
