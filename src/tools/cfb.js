// 복합 파일(CFB, HWP 5.x의 겉 상자) 읽기·다시 쓰기.
// 다시 쓸 때는 디렉터리 항목(이름·색·형제·자식 연결·CLSID·시각)을 원래 순서 그대로 두고,
// 스트림 내용만 바꿔 섹터를 새로 배치한다. 그래서 디렉터리 나무의 모양은 원본과 같다.
// 4096바이트보다 작은 스트림은 표준대로 미니 스트림에 넣는다. 섹터는 512바이트(버전 3)로 쓴다.

const FREE = 0xffffffff, END = 0xfffffffe, FATSECT = 0xfffffffd, DIFSECT = 0xfffffffc, NOSTREAM = 0xffffffff;
const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export function isCfb(bytes) { return bytes.length >= 512 && SIG.every((b, i) => bytes[i] === b); }

/** CFB 바이트 → { entries: [{ id, name, type, raw(128바이트), data?(스트림), path }], byId } */
export function readCfb(bytes) {
  if (!isCfb(bytes)) throw new Error('복합 파일(CFB)이 아닙니다.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sectorSize = 1 << dv.getUint16(30, true);
  const miniSize = 1 << dv.getUint16(32, true);
  // 깨지거나 꾸민 파일: 칸 크기는 정해져 있고, 표와 스트림은 파일보다 클 수 없다(적힌 대로 메모리를 잡으면 앱이 멈춘다)
  const most = Math.ceil(bytes.length / 512);
  if (![512, 4096].includes(sectorSize) || miniSize !== 64) throw new Error('파일이 깨졌습니다.');
  const nFat = Math.min(dv.getUint32(44, true), most);
  const firstDir = dv.getUint32(48, true);
  const cutoff = dv.getUint32(56, true);
  const firstMiniFat = dv.getUint32(60, true);
  const firstDifat = dv.getUint32(68, true);
  const sectorOff = (s) => sectorSize + s * sectorSize;
  // DIFAT → FAT 섹터 목록
  const fatSectors = [];
  for (let i = 0; i < 109 && fatSectors.length < nFat; i++) fatSectors.push(dv.getUint32(76 + i * 4, true));
  let d = firstDifat;
  const seen = new Set();
  while (d !== END && d !== FREE && fatSectors.length < nFat && !seen.has(d)) {
    seen.add(d);
    const o = sectorOff(d);
    for (let i = 0; i < sectorSize / 4 - 1 && fatSectors.length < nFat; i++) fatSectors.push(dv.getUint32(o + i * 4, true));
    d = dv.getUint32(o + sectorSize - 4, true);
  }
  const per = sectorSize / 4;
  const fat = new Uint32Array(fatSectors.length * per);
  fatSectors.forEach((s, k) => { const o = sectorOff(s); for (let i = 0; i < per; i++) fat[k * per + i] = dv.getUint32(o + i * 4, true); });
  const chain = (start, table) => {
    const out = [];
    const guard = new Set();
    for (let s = start; s !== END && s !== FREE && s < table.length && !guard.has(s); s = table[s]) { guard.add(s); out.push(s); }
    return out;
  };
  const readBig = (start, size) => {
    const out = new Uint8Array(size);
    let o = 0;
    for (const s of chain(start, fat)) {
      if (o >= size) break;
      const n = Math.min(sectorSize, size - o);
      out.set(bytes.subarray(sectorOff(s), sectorOff(s) + n), o);
      o += n;
    }
    return out;
  };
  // 디렉터리
  const dirSecs = chain(firstDir, fat);
  const dirBytes = new Uint8Array(dirSecs.length * sectorSize);
  dirSecs.forEach((s, k) => dirBytes.set(bytes.subarray(sectorOff(s), sectorOff(s) + sectorSize), k * sectorSize));
  const ddv = new DataView(dirBytes.buffer);
  const entries = [];
  for (let i = 0; i * 128 < dirBytes.length; i++) {
    const o = i * 128;
    const nlen = ddv.getUint16(o + 64, true);
    let name = '';
    for (let j = 0; j + 2 < nlen; j += 2) name += String.fromCharCode(ddv.getUint16(o + j, true));
    entries.push({
      id: i, name, type: dirBytes[o + 66],
      left: ddv.getUint32(o + 68, true), right: ddv.getUint32(o + 72, true), child: ddv.getUint32(o + 76, true),
      start: ddv.getUint32(o + 116, true), size: Math.min(ddv.getUint32(o + 120, true), bytes.length),
      raw: dirBytes.slice(o, o + 128),
    });
  }
  const root = entries[0];
  const ministream = readBig(root.start, root.size);
  const miniFatBytes = readBig(firstMiniFat, chain(firstMiniFat, fat).length * sectorSize);
  const miniFat = new Uint32Array(miniFatBytes.length / 4);
  const mdv = new DataView(miniFatBytes.buffer);
  for (let i = 0; i < miniFat.length; i++) miniFat[i] = mdv.getUint32(i * 4, true);
  for (const e of entries) {
    if (e.type !== 2) continue;
    if (e.size < cutoff) {
      const out = new Uint8Array(e.size);
      let o = 0;
      for (const s of chain(e.start, miniFat)) {
        if (o >= e.size) break;
        const n = Math.min(miniSize, e.size - o);
        out.set(ministream.subarray(s * miniSize, s * miniSize + n), o);
        o += n;
      }
      e.data = out;
    } else e.data = readBig(e.start, e.size);
  }
  // 경로 (예: "BinData/BIN0001.jpg")
  const walk = (id, prefix) => {
    if (id === NOSTREAM || !entries[id] || entries[id].path !== undefined) return;
    const e = entries[id];
    e.path = prefix + e.name;
    walk(e.left, prefix); walk(e.right, prefix);
    if (e.type === 1 || e.type === 5) walk(e.child, e.type === 5 ? '' : `${e.path}/`);
  };
  walk(root.child, '');
  root.path = '';
  return { entries, cutoff };
}

/** readCfb 결과(스트림 data를 바꿔도 됨)를 새 CFB 바이트로 쓴다 */
export function writeCfb({ entries }) {
  const SS = 512, MS = 64, CUT = 4096, per = SS / 4;
  const ents = entries.map((e) => ({ ...e }));
  // 1) 미니 스트림
  const minis = ents.filter((e) => e.type === 2 && e.data.length > 0 && e.data.length < CUT);
  let miniCount = 0;
  for (const e of minis) { e.newStart = miniCount; miniCount += Math.ceil(e.data.length / MS); }
  const miniStream = new Uint8Array(miniCount * MS);
  const miniFat = new Uint32Array(Math.max(1, Math.ceil(miniCount / per)) * per).fill(FREE);
  for (const e of minis) {
    miniStream.set(e.data, e.newStart * MS);
    const n = Math.ceil(e.data.length / MS);
    for (let i = 0; i < n; i++) miniFat[e.newStart + i] = i === n - 1 ? END : e.newStart + i + 1;
  }
  const miniFatSectors = miniCount ? Math.ceil(miniCount / per) : 0;
  // 2) 큰 스트림 + 미니 스트림 그릇 + 디렉터리 + 미니 FAT
  const bigs = ents.filter((e) => e.type === 2 && e.data.length >= CUT);
  const runs = []; // { kind, entry?, sectors, bytes }
  let next = 0;
  const alloc = (n) => { const s = next; next += n; return s; };
  for (const e of bigs) { const n = Math.ceil(e.data.length / SS); e.newStart = alloc(n); runs.push({ start: e.newStart, n, bytes: e.data }); }
  const rootStart = miniStream.length ? alloc(Math.ceil(miniStream.length / SS)) : END;
  if (miniStream.length) runs.push({ start: rootStart, n: Math.ceil(miniStream.length / SS), bytes: miniStream });
  const dirCount = Math.ceil(ents.length / 4);
  const dirStart = alloc(dirCount);
  const miniFatStart = miniFatSectors ? alloc(miniFatSectors) : END;
  // 3) FAT·DIFAT 섹터 수
  let nFat = 1, nDifat = 0;
  for (;;) {
    const total = next + nFat + nDifat;
    const needFat = Math.ceil(total / per);
    const needDifat = needFat > 109 ? Math.ceil((needFat - 109) / (per - 1)) : 0;
    if (needFat === nFat && needDifat === nDifat) break;
    nFat = needFat; nDifat = needDifat;
  }
  const fatStart = alloc(nFat);
  const difatStart = nDifat ? alloc(nDifat) : END;
  const total = next;
  const fat = new Uint32Array(nFat * per).fill(FREE);
  const link = (start, n) => { for (let i = 0; i < n; i++) fat[start + i] = i === n - 1 ? END : start + i + 1; };
  for (const r of runs) link(r.start, r.n);
  link(dirStart, dirCount);
  if (miniFatSectors) link(miniFatStart, miniFatSectors);
  for (let i = 0; i < nFat; i++) fat[fatStart + i] = FATSECT;
  for (let i = 0; i < nDifat; i++) fat[difatStart + i] = DIFSECT;
  // 4) 쓰기
  const out = new Uint8Array(SS + total * SS);
  const dv = new DataView(out.buffer);
  out.set(SIG, 0);
  dv.setUint16(24, 0x3e, true); dv.setUint16(26, 3, true); dv.setUint16(28, 0xfffe, true);
  dv.setUint16(30, 9, true); dv.setUint16(32, 6, true);
  dv.setUint32(40, 0, true); dv.setUint32(44, nFat, true); dv.setUint32(48, dirStart, true);
  dv.setUint32(56, CUT, true); dv.setUint32(60, miniFatStart, true); dv.setUint32(64, miniFatSectors, true);
  dv.setUint32(68, difatStart, true); dv.setUint32(72, nDifat, true);
  for (let i = 0; i < 109; i++) dv.setUint32(76 + i * 4, i < nFat ? fatStart + i : FREE, true);
  const off = (s) => SS + s * SS;
  for (const r of runs) out.set(r.bytes, off(r.start));
  // 디렉터리
  for (let i = 0; i < dirCount * 4; i++) {
    const o = off(dirStart) + i * 128;
    const e = ents[i];
    if (!e) { dv.setUint32(o + 68, NOSTREAM, true); dv.setUint32(o + 72, NOSTREAM, true); dv.setUint32(o + 76, NOSTREAM, true); continue; }
    out.set(e.raw, o);
    let start = 0, size = 0;
    if (e.type === 5) { start = rootStart; size = miniStream.length; }
    else if (e.type === 2) { size = e.data.length; start = size === 0 ? END : e.newStart; }
    dv.setUint32(o + 116, start, true);
    dv.setUint32(o + 120, size, true);
    dv.setUint32(o + 124, 0, true);
  }
  if (miniFatSectors) for (let i = 0; i < miniFatSectors * per; i++) dv.setUint32(off(miniFatStart) + i * 4, miniFat[i], true);
  for (let i = 0; i < fat.length; i++) dv.setUint32(off(fatStart) + i * 4, fat[i], true);
  for (let k = 0; k < nDifat; k++) {
    const o = off(difatStart + k);
    for (let i = 0; i < per - 1; i++) {
      const idx = 109 + k * (per - 1) + i;
      dv.setUint32(o + i * 4, idx < nFat ? fatStart + idx : FREE, true);
    }
    dv.setUint32(o + SS - 4, k === nDifat - 1 ? END : difatStart + k + 1, true);
  }
  return out;
}
