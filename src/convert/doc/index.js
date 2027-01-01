// 문서끼리 바꾸기: 한글(HWP·HWPX)·워드·PDF → 한글·워드·웹 문서·텍스트
export const DOC_EXTS = ['docx', 'hwp', 'hwpx', 'odt', 'html', 'epub', 'txt'];

/**
 * from: 'hwpx'(HWP는 엔진으로 HWPX로 바꿔 준다) | 'docx'
 * blank(): 빈 HWPX — 한글 문서로 바꿀 때만 쓴다
 * → { bytes, lost: ['묶은 도형(하나씩 풀어서) 3곳', …] }
 */
export async function convertDoc(bytes, from, to, { title, blank } = {}) {
  const doc = from === 'docx' ? await (await import('./read-docx.js')).readDocx(bytes) : await (await import('./read-hwpx.js')).readHwpx(bytes, { keep: to === 'odt' });
  let out;
  if (to === 'docx') out = await (await import('./write-docx.js')).writeDocx(doc);
  else if (to === 'hwpx') out = await (await import('./write-hwpx.js')).writeHwpx(doc, await blank());
  else if (to === 'odt') out = await (await import('./write-odt.js')).writeOdt(doc, { hancom: from !== 'docx' }); // 워드에서 온 것은 워드가 읽는 뜻으로
  else if (to === 'html') out = (await import('./write-html.js')).writeHtml(doc, title);
  else if (to === 'epub') out = await (await import('./write-epub.js')).writeEpub(doc, title);
  else if (to === 'txt') out = (await import('./write-text.js')).writeText(doc);
  else throw new Error(`바꿀 수 없는 형식입니다: ${to}`);
  // 글만 남기는 텍스트에서는 모양이 빠지는 것이 당연하므로 글이 빠진 것만 알린다
  const list = to === 'txt' ? doc.lost.list.filter((x) => /글자|수식|머리말|지운|메모/.test(x)) : doc.lost.list;
  return { bytes: out, lost: list };
}
