// 사진 여러 장: 크기 줄이기, 형식 바꾸기, 이름 바꾸기, 돌리기.
import './photo.css';
import { sizeText } from '../platform.js';
import { dialog } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';
import { base, shrinkTo } from './draw.js';
import { jpegOrientation, stripJpeg, withDate } from './exif.js';
import { FOOT, LIST, extOfMime, folderOf, openPhoto, outFolder, photoList, readPhoto, sameMime, toBytes } from './files.js';
import { newNames } from './model.js';

/** 사진 하나를 바꾼 파일로. long: 긴 쪽 px(0이면 그대로) */
export async function convertOne(f, { long, mime, quality, keepDate }) {
  const bytes = await readPhoto(f), { bmp, info } = await openPhoto(f, bytes), k = long ? Math.min(1, long / Math.max(bmp.width, bmp.height)) : 1;
  f.info ||= info; let c = null; // 목록 그림을 만들기 전이어도 찍은 날짜를 알게
  try {
    c = f.turn ? base(bmp, { turn: f.turn, marks: [] }, k) : shrinkTo(bmp, Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    let out = await toBytes(c, mime, quality);
    // 크기도 방향도 그대로인 JPG가 오히려 커지면 화소는 두고 숨은 정보만 뺀다
    if (mime === 'image/jpeg' && k === 1 && !f.turn && out.length > bytes.length && jpegOrientation(bytes) <= 1) out = stripJpeg(bytes) || out;
    return keepDate && mime === 'image/jpeg' ? withDate(out, info.when) : out;
  } finally { bmp.close?.(); if (c) c.width = 0; }
}

export function openBatch(ctx) {
  const d = dialog('사진 줄이기·바꾸기', `${LIST('또는 여기에 끌어다 놓기')}
    <div class="odc-opts odt-grid">
      <label>긴 쪽 <select class="b-size"><option value="1280">1280px (누리집·문서)</option><option value="1920" selected>1920px (화면·메신저)</option><option value="3000">3000px (인쇄)</option><option value="0">그대로</option><option value="x">직접</option></select></label>
      <label class="b-own" hidden><input type="number" min="16" max="12000" value="1600" aria-label="긴 쪽 px"> px</label>
      <label>형식 <select class="b-type"><option value="">원래대로</option><option value="image/jpeg" selected>JPG</option><option value="image/png">PNG</option><option value="image/webp">WEBP</option></select></label>
      <label>화질 <select class="b-q"><option value="0.92">높게</option><option value="0.82" selected>보통</option><option value="0.68">낮게</option></select></label>
      <label>이름 <select class="b-name"><option value="keep">그대로</option><option value="number">앞글과 번호</option><option value="date">찍은 날짜</option></select></label>
      <label class="b-word" hidden>앞글 <input type="text" value="" placeholder="예: 현장학습" maxlength="40"></label>
      <label class="chk"><input type="checkbox" class="b-date" checked> 찍은 날짜 남기기</label>
    </div>
    <p class="odt-hint">찍은 곳 정보는 저장되지 않습니다.</p>${FOOT('폴더에 저장')}`, { wide: true });
  applyIcons(d.box);
  const list = photoList(d, { notify: ctx.notify });
  const draw = () => {
    d.$('.b-own').hidden = d.$('.b-size').value !== 'x'; d.$('.b-word').hidden = d.$('.b-name').value === 'keep';
    const t = d.$('.b-type').value; d.$('.b-q').disabled = t === 'image/png'; d.$('.b-date').disabled = t === 'image/png' || t === 'image/webp';
  };
  for (const s of ['.b-size', '.b-name', '.b-type']) d.$(s).addEventListener('change', draw);
  d.$('[data-act=go]').onclick = async () => {
    const files = list.items.filter((f) => !f.bad);
    if (!files.length) { ctx.notify('사진을 고르십시오.'); return; }
    const own = d.$('.b-size').value === 'x', long = Number(own ? d.$('.b-own input').value : d.$('.b-size').value), type = d.$('.b-type').value;
    if (own && !(long >= 16 && long <= 12000)) { ctx.notify('긴 쪽은 16부터 12000까지 넣을 수 있습니다.'); return; }
    const opts = { long, quality: Number(d.$('.b-q').value), keepDate: d.$('.b-date').checked }, how = d.$('.b-name').value, word = d.$('.b-word input').value.replace(/[\\/:*?"<>|]/g, '');
    await d.work(async (job) => {
      const out = await outFolder(`${word || '사진'}.zip`, folderOf(files[0])).catch((e) => { ctx.notify(`폴더를 열지 못했습니다.\n${e?.message || e}`); return null; }); if (!out) return; job.check();
      // 날짜로 이름을 지으려면 먼저 읽어 둔 정보가 있어야 한다(아직 목록 그림을 만드는 중일 수 있다)
      if (how === 'date') for (const f of files) if (!job.stopped && !f.info) try { const { photoInfo } = await import('./exif.js'); f.info = photoInfo(await readPhoto(f)); } catch { /* 이름 그대로 */ }
      const mimes = files.map((f) => type || sameMime(f.name)), names = newNames(files.map((f) => ({ name: f.name, when: f.info?.when })), how, word, mimes.map((m) => extOfMime[m])), bad = [];
      let was = 0, now = 0;
      for (let i = 0; i < files.length; i++) {
        job.progress(i / files.length, `${i + 1} / ${files.length} 바꾸는 중`);
        try { const b = await job.wait(convertOne(files[i], { ...opts, mime: mimes[i] })); await out.put(names[i], b); was += files[i].size; now += b.length; } catch (e) { job.check(); bad.push(`· ${files[i].name}: ${e.message || e}`); }
      }
      job.check(); const n = files.length - bad.length, where = n ? await out.done() : null;
      job.progress(n ? 1 : 0, where ? `${n}장 저장: ${sizeText(was)} → ${sizeText(now)}` : '');
      if (where) ctx.status(`사진 ${n}장을 ${where}에 저장했습니다 (${sizeText(was)} → ${sizeText(now)})`);
      if (bad.length) ctx.notify(`${bad.length}장은 바꾸지 못했습니다.\n${bad.slice(0, 5).join('\n')}`);
    }, (e) => ctx.notify(`저장하지 못했습니다.\n${e?.message || e}`));
  };
  draw(); if (ctx.files?.length) list.add(ctx.files);
  return d;
}
