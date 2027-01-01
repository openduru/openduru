// 앱에서 ODT를 한글 문서처럼 다룬다: 열 때 HWPX로 바꾸고, 저장할 때 다시 ODT로 적는다(src/hwp-doc.js가 부른다)
import { HwpDocument } from '@rhwp/core';
import { blankBytes } from '../../sample-content.js';
import { readOdt } from './read-odt.js';
import { readHwpx } from './read-hwpx.js';
import { writeHwpx } from './write-hwpx.js';
import { writeOdt } from './write-odt.js';

/** → { bytes: HWPX, hancom: 한컴이 적은 파일인가, lost } */
export async function fromOdt(bytes) {
  const doc = await readOdt(bytes), hwpx = await writeHwpx(doc, blankBytes(HwpDocument, 'hwpx'));
  return { bytes: hwpx, hancom: doc.hancom, lost: doc.lost.list };
}
/** HWPX → { bytes: ODT, lost }. hancom: 줄 간격을 한글의 뜻으로 적는다(공문의 ODT). 아니면 리브레오피스·워드의 뜻으로 */
export async function toOdt(hwpx, { hancom = true } = {}) {
  const doc = await readHwpx(hwpx, { keep: true }), bytes = await writeOdt(doc, { hancom });
  return { bytes, lost: doc.lost.list };
}
