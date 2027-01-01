import { HwpDocument } from '@rhwp/core';
import { initHwp } from './hwp-doc.js';
import { buildSample, blankBytes } from './sample-content.js';

export async function makeSampleHwp() {
  await initHwp();
  const doc = buildSample(HwpDocument);
  try { return doc.exportHwp(); } finally { doc.free(); }
}

/** 새 문서의 편집 용지. page를 주지 않으면 한글과 같은 처음 값 */
export async function blankPage(page = null) {
  await initHwp();
  const doc = HwpDocument.createEmpty();
  try { doc.createBlankDocument(); return { ...JSON.parse(doc.getPageDef(0)), ...page }; } finally { doc.free(); }
}

/** 빈 한글 문서 한 쪽. ext: 'hwpx' | 'hwp', page: 편집 용지 */
export async function makeBlank(ext, page = null) {
  await initHwp();
  return blankBytes(HwpDocument, ext, page);
}
