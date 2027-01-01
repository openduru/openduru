// 상용구와 내 서식을 이 PC에 담아 둔다(IndexedDB). 못 쓰는 곳(웹 틀 안 등)에서는 앱을 끌 때까지만 기억한다.
import { APP_NAME } from '../app-name.js';
const memory = new Map();
let opening = null;
function open() {
  opening ??= new Promise((resolve) => {
    try {
      const r = indexedDB.open('openduru-repeat', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return opening;
}
async function store(mode, work) {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const t = db.transaction('items', mode), r = work(t.objectStore('items'));
    t.oncomplete = () => resolve(r?.result ?? true);
    t.onerror = t.onabort = () => reject(t.error || new Error('저장하지 못했습니다.'));
  });
}
/** type: 'phrase' | 'template'. 차례(order)대로 */
export async function items(type) {
  const all = (await store('readonly', (s) => s.getAll())) || [...memory.values()];
  return all.filter((x) => x.type === type).sort((a, b) => a.order - b.order);
}
export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export async function put(...list) { if (!(await store('readwrite', (s) => { for (const x of list) s.put(x); }))) for (const x of list) memory.set(x.id, x); }
export async function remove(id) { if (!(await store('readwrite', (s) => { s.delete(id); }))) memory.delete(id); }

// ---------------- 상용구 파일(JSON) ----------------
const to64 = (b) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const from64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export function phrasesToFile(list) {
  return new TextEncoder().encode(JSON.stringify({ openduru: 'phrases', version: 1, items: list.map(({ kind, key, desc, text, bytes }) => ({ kind, key, desc, text, ...(bytes ? { hwpx: to64(bytes) } : {}) })) }, null, 1));
}
export function phrasesFromFile(bytes) {
  let d = null;
  try { d = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* 아래에서 알린다 */ }
  if (d?.openduru !== 'phrases' || !Array.isArray(d.items)) throw new Error(`${APP_NAME} 상용구 파일이 아닙니다.`);
  return d.items.filter((x) => typeof x.key === 'string' && typeof x.text === 'string' && (x.kind === 'text' || typeof x.hwpx === 'string'))
    .map((x) => ({ kind: x.kind === 'text' ? 'text' : 'body', key: x.key.slice(0, 10), desc: String(x.desc || ''), text: x.text, ...(x.kind === 'text' ? {} : { bytes: from64(x.hwpx) }) }));
}
