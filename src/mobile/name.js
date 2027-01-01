// 메신저나 메일 앱은 이름 끝(.hwp)을 빼고 건네기도 한다. 그때는 파일 앞머리로 종류를 알아낸다.
import { groupOf } from '../formats.js';
export function withExt(name, b) {
  if (groupOf(name)) return name;
  const is = (...x) => x.every((v, i) => b[i] === v);
  if (is(0x25, 0x50, 0x44, 0x46)) return `${name}.pdf`;
  if (is(0xd0, 0xcf, 0x11, 0xe0)) return `${name}.hwp`;
  if (is(0x50, 0x4b) && new TextDecoder('latin1').decode(b.subarray(30, 120)).startsWith('mimetypeapplication/vnd.oasis.opendocument.text')) return `${name}.odt`;
  // ZIP이고 첫 파일이 mimetype(application/hwp+zip)이면 HWPX
  if (is(0x50, 0x4b) && new TextDecoder('latin1').decode(b.subarray(0, 120)).includes('application/hwp+zip')) return `${name}.hwpx`;
  return name;
}
