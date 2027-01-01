// 활동 사진첩 창: 사진 여러 장을 한 쪽에 모아 한글 문서나 PDF로.
import './photo.css';
import { isApp, saveBytes } from '../platform.js';
import { dialog, esc } from '../tools/tools-panel.js';
import { applyIcons } from '../ui/icons.js';
import { convertOne } from './batch-ui.js';
import { FOOT, LIST, openPhoto, photoList } from './files.js';

export function openAlbum(ctx) {
  const d = dialog('활동 사진첩', `${LIST('또는 여기에 끌어다 놓기')}
    <div class="odc-opts odt-grid">
      <label class="grow">제목 <input type="text" class="a-title" placeholder="예: 4월 현장 체험 학습" maxlength="60"></label>
      <label>한 쪽에 <select class="a-n"><option value="1">1장</option><option value="2">2장</option><option value="4" selected>4장</option><option value="6">6장</option><option value="9">9장</option></select></label>
      <label>용지 <select class="a-wide"><option value="">A4 세로</option><option value="1">A4 가로</option></select></label>
      <label>설명 <select class="a-cap"><option value="own">직접 적기</option><option value="name">파일 이름</option><option value="date">찍은 날짜</option><option value="none">없이</option></select></label>
    </div>
    <footer><div class="odc-progress"><div class="odc-bar"><i></i></div><div class="odc-ptext"></div></div><button data-act="close">닫기</button><button data-act="pdf" data-icon="topdf">PDF로 저장</button><button class="primary" data-act="go" data-icon="album">한글 문서로 열기</button></footer>`, { wide: true });
  applyIcons(d.box);
  const list = photoList(d, { notify: ctx.notify, most: 300, row: (f) => (d.$('.a-cap')?.value === 'own' ? `<input type="text" class="a-text" value="${esc(f.caption || '')}" placeholder="사진 설명" aria-label="사진 설명" maxlength="80">` : '') });
  d.box.addEventListener('input', (e) => { if (e.target.matches('.a-text')) list.items.find((f) => f.id === Number(e.target.closest('li').dataset.id)).caption = e.target.value; });
  d.$('.a-cap').addEventListener('change', () => list.draw());
  const day = (w) => (w ? `${Number(w.slice(0, 4))}. ${Number(w.slice(5, 7))}. ${Number(w.slice(8, 10))}.` : '');
  async function make(pdf) {
    const files = list.items.filter((f) => !f.bad);
    if (!files.length) { ctx.notify('사진을 고르십시오.'); return; }
    await d.work(async (job) => {
      const perPage = Number(d.$('.a-n').value), cap = d.$('.a-cap').value, title = d.$('.a-title').value.trim(), photos = [], bad = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i]; job.progress((i / files.length) * 0.8, `${i + 1} / ${files.length} 사진 준비하는 중`);
        try {
          const mime = /\.png$/i.test(f.name) ? 'image/png' : 'image/jpeg', bytes = await convertOne(f, { long: perPage === 1 ? 2000 : perPage <= 4 ? 1400 : 1000, mime, quality: 0.85 });
          const { bmp, info } = await openPhoto({ name: `x.${mime === 'image/png' ? 'png' : 'jpg'}` }, bytes), when = f.info?.when || info.when;
          photos.push({ bytes, ext: mime === 'image/png' ? 'png' : 'jpg', w: bmp.width, h: bmp.height, caption: cap === 'own' ? (f.caption || '').trim() : cap === 'name' ? f.name.replace(/\.[^.]+$/, '') : cap === 'date' ? day(when) : '' }); bmp.close();
        } catch (e) { job.check(); bad.push(`· ${f.name}: ${e.message || e}`); }
      }
      if (bad.length) ctx.notify(`${bad.length}장은 넣지 못했습니다.\n${bad.slice(0, 5).join('\n')}`);
      if (!photos.length) return;
      job.progress(0.85, '문서 만드는 중'); await job.wait(new Promise((r) => setTimeout(r)));
      const { initHwp } = await import('../hwp-doc.js'), { HwpDocument } = await import('@rhwp/core'), { buildAlbum } = await import('./album.js');
      await job.wait(initHwp());
      const doc = buildAlbum(HwpDocument, photos, { title, perPage, captions: cap !== 'none', wide: !!d.$('.a-wide').value });
      let bytes; try { bytes = doc.exportHwpx(); } finally { doc.free(); }
      const name = title.replace(/[\\/:*?"<>|]/g, '') || '활동 사진첩';
      if (pdf) {
        const a = await ctx.openHwp(bytes, `${name}.hwpx`); let out; try { job.progress(0.92, 'PDF 만드는 중'); out = await ctx.toPdf(a, name); } finally { a.dispose(); }
        job.check();
        if (await saveBytes(out, `${name}.pdf`)) { ctx.status(`사진 ${photos.length}장으로 ${name}.pdf를 만들었습니다`); job.progress(1, 'PDF로 저장했습니다'); } else job.progress(0, '');
      } else { job.check(); d.close(); await ctx.openResult(bytes, `${name}.hwpx`, null, { dirty: true }); ctx.status('사진첩을 만들었습니다'); }
    }, (e) => { console.error(e); ctx.notify(`사진첩을 만들지 못했습니다.\n${e?.message || e}`); });
  }
  d.$('[data-act=go]').onclick = () => make(false);
  d.$('[data-act=pdf]').onclick = () => make(true);
  if (ctx.files?.length) list.add(ctx.files);
  return d;
}
