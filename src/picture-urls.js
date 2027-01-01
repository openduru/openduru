// 화면에 그리는 쪽 그림의 사진. 엔진은 사진 자리에 열쇠(odpic:…)만 적고 바이트는 한 번만 준다(엔진 패치 0045).
// 열쇠마다 blob 주소를 하나 두어, 쪽을 다시 그려도 사진을 다시 만들거나 옮기지 않는다. 문서를 닫으면 모두 푼다.
// 인쇄·PDF·그림 저장은 이 길을 쓰지 않는다(사진을 품은 그림이 필요하다).
const KEY = /href="odpic:([0-9a-f]{32}-[0-9a-f]+)"/g;
const URLS = /href="(blob:[^"]+)"/g;
const NONE = 'data:,'; // 엔진이 바이트를 주지 못한 사진

const SMALL = 40_000; // 이보다 작은 사진은 줄이지 않고 그대로 품는다
/** Blob → data 주소 */
async function embed(blob) {
  const b = new Uint8Array(await blob.arrayBuffer()); let s = '';
  for (let o = 0; o < b.length; o += 0x8000) s += String.fromCharCode(...b.subarray(o, o + 0x8000));
  return `data:${blob.type};base64,${btoa(s)}`;
}
/** 긴 쪽이 most 픽셀을 넘지 않게 줄인다 */
async function shrink(blob, most) {
  if (blob.size <= SMALL || blob.type === 'image/svg+xml') return embed(blob);
  const bmp = await createImageBitmap(blob);
  try {
    const k = Math.min(1, most / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise((r) => c.toBlob(r, 'image/webp', 0.9)); // 비치는 곳도 남는다
    return embed(out && out.size < blob.size ? out : blob);
  } finally { bmp.close?.(); }
}

export class PictureUrls {
  /** most: 들고 있을 사진의 크기 합. 넘으면 오래 안 쓴 것부터 푼다(사진을 되풀이해 보정하면 옛 사진이 쌓인다) */
  constructor(most = 256 * 1024 * 1024) { this.most = most; this.pics = new Map(); this.seen = new Set(); this.size = 0; }

  /** 열쇠를 주소로 바꾼 그림. dropped(주소들): 자리가 모자라 푼 사진. 그 주소가 든 그림은 다시 쓰면 안 된다. inUse(): 지금 쪽에 얹혀 있는 그림들. 그 사진은 풀지 않는다 */
  fill(svg, doc, dropped = () => {}, inUse = () => []) {
    const now = new Set();
    const out = svg.replace(KEY, (_, key) => { now.add(key); return `href="${this.#url(key, doc)}"`; });
    if (this.size > this.most) this.#trim(now, doc, dropped, inUse());
    return out;
  }
  #url(key, doc) {
    let pic = this.pics.get(key);
    if (!pic || !this.seen.has(key)) { // 문서를 다시 열었으면 엔진이 또 들고 있으니, 있는 사진이라도 가져와 엔진의 사본을 비운다
      const bytes = doc.takePicture(key), type = doc.pictureMime(key);
      this.seen.add(key);
      if (!pic) {
        if (!bytes) return NONE;
        const blob = new Blob([bytes], { type });
        pic = { blob, url: URL.createObjectURL(blob) };
        this.size += blob.size;
      }
    }
    this.pics.delete(key); this.pics.set(key, pic); // 맨 뒤가 가장 요즘에 쓴 것
    return pic.url;
  }
  /** 화면 그림을 <img>로도 볼 수 있게 한다. <img> 안의 SVG는 blob 주소를 읽지 못하므로 줄인 사진을 품는다. 사진마다 한 번만 줄인다 */
  async small(svg, most = 480) {
    const of = new Map([...this.pics.values()].map((p) => [p.url, p])), made = new Map();
    for (const [, url] of svg.matchAll(URLS)) if (!made.has(url)) {
      const pic = of.get(url);
      made.set(url, pic ? await (pic.small ||= shrink(pic.blob, most).catch(() => embed(pic.blob))) : NONE);
    }
    return made.size ? svg.replace(URLS, (_, url) => `href="${made.get(url)}"`) : svg;
  }
  #trim(now, doc, dropped, inUse) {
    const out = [], held = new Set(inUse.flatMap((s) => [...s.matchAll(URLS)].map((m) => m[1])));
    for (const [key, pic] of this.pics) {
      if (this.size <= this.most) break;
      if (now.has(key) || held.has(pic.url)) continue;
      URL.revokeObjectURL(pic.url); this.pics.delete(key); this.seen.delete(key); this.size -= pic.blob.size;
      doc.dropPicture(key); // 다시 그릴 때 엔진이 또 준다
      out.push(pic.url);
    }
    if (out.length) dropped(out);
  }
  /** 엔진의 문서가 새것으로 바뀌었다 */
  renew() { this.seen.clear(); }
  dispose() { for (const p of this.pics.values()) URL.revokeObjectURL(p.url); this.pics.clear(); this.seen.clear(); this.size = 0; }
}
