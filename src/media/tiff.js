// TIFF(스캔·팩스에 흔함)를 읽는다. 브라우저 엔진은 TIFF를 열지 못한다. 여러 쪽이면 쪽마다 따로 푼다.
import UTIF from 'utif';

const MOST = 1e8; // 화소 1억 개(400MB)를 넘으면 읽지 않는다
/** → { pages, page(i) → ImageData } */
export function openTiff(bytes) {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  let all; try { all = UTIF.decode(buf); } catch { throw new Error('깨졌거나 읽을 수 없는 TIFF 파일입니다.'); }
  const one = (d, k) => d[k]?.[0] || 0, list = all.filter((d) => one(d, 't256') > 0 && one(d, 't257') > 0 && !(one(d, 't254') & 1)); // 줄인 그림(미리 보기)은 뺀다
  if (!list.length) throw new Error('그림이 들어 있지 않은 TIFF 파일입니다.');
  return {
    pages: list.length,
    page(i) {
      const d = list[i]; if (one(d, 't256') * one(d, 't257') > MOST) throw new Error('사진이 너무 커서 열 수 없습니다.');
      try {
        UTIF.decodeImage(buf, d); const px = UTIF.toRGBA8(d); d.data = null;
        if (px.length !== d.width * d.height * 4) throw new Error('size');
        return { width: d.width, height: d.height, data: new Uint8ClampedArray(px.buffer, px.byteOffset, px.length) };
      } catch { throw new Error('지원하지 않는 TIFF 압축 방식입니다.'); }
    },
  };
}
