// 복구 사본을 두는 상자: 설치한 PC 앱은 앱 폴더를 쓰고, 안드로이드·iOS·웹은 이 상자(브라우저의 IndexedDB)를 쓴다.
// recovery.js가 쓰는 파일 일(fs, path)과 같은 모양이라 사본을 쓰고 읽는 차례는 하나로 같다. 내용은 이 기기 안에만 있다.
const NAME = 'openduru-recovery', STORE = 'files';
let open = null;
const db = () => (open ??= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => { const d = r.result; d.onversionchange = () => { d.close(); open = null; }; d.onclose = () => { open = null; }; ok(d); };
  r.onerror = () => no(r.error); r.onblocked = () => no(new Error('복구 상자를 열지 못했습니다.'));
}).catch((e) => { open = null; throw e; }));
/** 한 묶음으로 한다. 끝까지 되어야 남고, 하다 멈추면 하나도 바뀌지 않는다. strict: 기기에 다 적힌 뒤에 끝난 것으로 본다(앱이 바로 꺼져도 남게) */
async function run(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(STORE, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined); let out;
    t.oncomplete = () => ok(out); t.onabort = t.onerror = () => no(t.error || new Error('복구 상자에 쓰지 못했습니다.'));
    fn(t.objectStore(STORE), (v) => { out = v; });
  });
}
const path = { appDataDir: async () => '', join: async (...a) => a.filter(Boolean).join('/') };
const fs = {
  mkdir: async () => {},
  exists: (p) => run('readonly', (s, out) => { const r = s.count(p); r.onsuccess = () => out(r.result > 0); }),
  writeFile: (p, bytes) => run('readwrite', (s) => { s.put(bytes.slice(), p); }), // 큰 버퍼의 일부만 가리키는 바이트면 그 부분만 담는다
  remove: (p) => run('readwrite', (s) => { s.delete(p); }),
  rename: (a, b) => run('readwrite', (s) => { const r = s.get(a); r.onsuccess = () => { s.put(r.result, b); s.delete(a); }; }),
};
const get = async (p) => { const b = await run('readonly', (s, out) => { const r = s.get(p); r.onsuccess = () => out(r.result); }); if (!b) throw new Error('사본이 없습니다.'); return b; };
/** 이 기기에서 상자를 쓸 수 있으면 상자(box: 읽는 함수), 아니면 null */
export const recoveryBox = () => (typeof indexedDB === 'undefined' ? null : { box: get, path, fs });
