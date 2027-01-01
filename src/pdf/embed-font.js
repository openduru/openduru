// 쓴 글자만 골라 PDF에 글꼴을 넣는다.
import fontkit from '@pdf-lib/fontkit';

/** fontkit은 글자 윤곽의 길이가 홀수일 때 짝수로 맞추지 않아, 짧은 자리표를 쓰면 뒤 글자들이 깨진다. 넣을 때마다 맞춘다 */
function even(font) {
  const make = font.createSubset.bind(font);
  font.createSubset = () => {
    const s = make(), add = s._addGlyph;
    // WOFF2는 글자 모양이 바뀐 꼴로 들어 있어 그대로 옮길 수 없다. 읽은 윤곽을 다시 적는다
    if (font.directory.tag === 'wOF2') {
      s._addGlyph = function (gid) {
        const g = font.getGlyph(gid), path = g.path; let b = path.commands.length ? this.glyphEncoder.encodeSimple(path, []) : font.stream.buffer.slice(0, 0); // 빈칸도 fontkit의 Buffer여야 한다. 그냥 Uint8Array는 저장할 때 막힌다
        if (b.length % 2) { const p = new b.constructor(b.length + 1); p.set(b); p[b.length] = 0; b = p; }
        this.glyf.push(b); this.loca.offsets.push(this.offset); this.hmtx.metrics.push({ advance: g.advanceWidth, bearing: path.commands.length ? Math.round(path.bbox.minX) : 0 }); this.offset += b.length; return this.glyf.length - 1;
      };
      return s;
    }
    if (add) s._addGlyph = function (gid) {
      const at = this.glyf.length, r = add.call(this, gid);
      for (let i = at; i < this.glyf.length; i++) { const b = this.glyf[i]; if (b.length % 2) { const p = new b.constructor(b.length + 1); p.set(b); p[b.length] = 0; this.glyf[i] = p; this.offset += 1; } }
      return r;
    };
    return s;
  };
  return font;
}
/** 글꼴에 든 글자와 폭(글자 크기 1일 때). 없는 글자는 null */
export function widthsOf(bytes) { const f = fontkit.create(bytes); return (ch) => { const c = ch.codePointAt(0); return f.hasGlyphForCodePoint(c) ? f.glyphForCodePoint(c).advanceWidth / f.unitsPerEm : null; }; }
export async function embedFont(doc, bytes) {
  doc.registerFontkit({ create: (b, name) => even(fontkit.create(b, name)) });
  return doc.embedFont(bytes, { subset: true });
}
