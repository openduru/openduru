// 끌어다 놓은 파일을 무엇으로 받을지 정한다: 문서와 압축 파일은 열고, 그림·동영상·소리는 고치던 문서에 넣거나 보기로 열고, 폴더는 'PDF로 변환'으로 보낸다.
import { isArchive, isLaterVolume } from './archive/names.js';
import { isMedia } from './media/formats.js';
export const DOC_RE = /\.(hwpx?|odt|hml|pdf|docx|pptx|pptm|ppsx|ppsm|potx|ppt|xlsx|xlsm|xls|xlsb|ods|txt|md|markdown|csv|tsv|dbf)$/i;
const PICTURE_RE = /\.(png|jpe?g|gif|bmp)$/i, MEDIA_RE = /\.(mp4|m4v|webm|mov|avi|mkv|wmv|mp3|wav|m4a|wma|ogg|flac|aac)$/i;
export const isPicture = (name) => PICTURE_RE.test(name);
/** 압축 탭에서 파일을 끌어내는 중인가. 그동안은 우리 창에 놓는 표시를 하지 않는다 */
export const outing = { on: false };
/** '열기'로 열 수 없는 파일의 안내 */
export const cannotOpen = (name) => (/\.(psd|ai|eps|raw|cr2|cr3|nef|arw|dng|jp2)$/i.test(name) ? '열 수 없는 사진 형식입니다. JPG나 PNG로 바꾼 뒤 여십시오.' : '열 수 없는 파일 형식입니다.');

/** list: [{ name, dir }], kind: 지금 탭('hwp' | 'word' | 'pdf' | 'home' …) → { act: 'open' | 'insert' | 'convert' | 'no', open, insert, media, say? }. media: 넣을 문서가 없어 보기로 열 것 */
export function dropPlan(list, kind) {
  if (list.some((f) => f.dir)) return { act: 'convert', open: [], insert: [], media: [] };
  const zips = list.filter((f) => isArchive(f.name)), open = list.filter((f) => DOC_RE.test(f.name) || (zips.includes(f) && !isLaterVolume(f.name))), docs = kind === 'hwp' || kind === 'word', things = list.filter((f) => PICTURE_RE.test(f.name) || MEDIA_RE.test(f.name)), media = docs ? [] : list.filter((f) => isMedia(f.name));
  if (!open.length && zips.length) open.push(zips[0]); // 뒤쪽 조각만 놓았으면 첫 조각을 찾아 연다(openArchive)
  const can = kind === 'hwp' ? things : kind === 'word' ? things.filter((f) => PICTURE_RE.test(f.name)) : [];
  let say = '';
  if (kind === 'word' && can.length < things.length) say = '워드 문서에는 그림만 넣을 수 있습니다.';
  else { const no = list.find((f) => !open.includes(f) && !things.includes(f) && !media.includes(f) && !(isLaterVolume(f.name) && (open.length || zips.includes(f)))); if (no) say = `열거나 넣을 수 없는 파일입니다: ${no.name}`; }
  // 문서와 그림을 함께 놓으면 문서만 연다(어느 문서에 넣을지 알 수 없다)
  const insert = open.length ? [] : can;
  return { act: open.length || media.length ? 'open' : insert.length ? 'insert' : 'no', open, insert, media, say };
}
