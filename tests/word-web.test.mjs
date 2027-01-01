// 안드로이드와 웹의 워드 엔진(wasm)이 새 문서를 열고, 고치고, 저장한 것을 다시 여는가. 멈춘 일꾼을 새로 띄우는가.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initSync, Word } from '../vendor/openduru-word/word.js';
import { WordSession } from '../src/word/session.js';

let pass = 0; const ok = async (name, fn) => { await fn(); pass++; console.log('  통과', name); };
const root = new URL('../', import.meta.url), asked = []; let spawned = 0, die = false;
globalThis.duruFont = (n) => { asked.push(n); return new Uint8Array(fs.readFileSync(new URL(`public/fonts/subst/${n}.woff2`, root))); };
initSync({ module: fs.readFileSync(new URL('vendor/openduru-word/word_bg.wasm', root)) });
/** 화면의 일꾼 흉내(src/word/worker.js가 하는 일) */
class FakeWorker {
  constructor() { spawned++; }
  postMessage({ id, op, args }) { queueMicrotask(() => { try { if (die && op === 'call') { die = false; throw new Error('unreachable'); } if (op === 'start') this.word = new Word(args.name); this.onmessage({ data: { id, ok: op === 'start' ? true : this.word.ask(args.bytes) } }); } catch (e) { this.onmessage({ data: { id, error: { code: 'crash', message: e.message } } }); } }); }
  terminate() { this.word = null; }
}
globalThis.document = { baseURI: 'http://tauri.localhost/' };
const { webEngine } = await import('../src/word/web-engine.js'), session = () => new WordSession(() => webEngine(() => new FakeWorker()));
const a = session(), first = await a.open();
await ok('새 문서를 열면 한 쪽이고 PDF가 온다', () => { assert.equal(first.a.pages.length, 1); assert.equal(Buffer.from(first.bin.slice(0, 5)).toString(), '%PDF-'); });
await ok('문서가 부르는 글꼴만 읽는다', () => { assert.ok(asked.length > 0 && asked.length <= 4, asked.join()); });
const body = first.a.info.stories.findIndex((n) => /document/.test(n)) * 1e6;
await ok('글을 치고 저장한 것을 다시 연다', async () => {
  await a.ask({ op: 'edit', from: [body, 0], cmds: [{ t: 'insert', text: '두루두루 워드' }], view: [0] });
  const saved = await a.save(); assert.equal(saved[0], 0x50);
  const b = session(); await b.open(saved); const r = await b.ask({ op: 'text', from: [body, 0], to: [body, 7] }); assert.ok(JSON.stringify(r.a).includes('두루두루 워드'), JSON.stringify(r.a).slice(0, 300)); b.close();
});
await ok('일꾼이 멈추면 새로 띄워 고친 것을 되살린다', async () => { const n = spawned; die = true; await a.ask({ op: 'info' }); assert.equal(spawned, n + 1); assert.ok((await a.save()).length > 1000); });
await ok('깨진 문서는 까닭을 알린다', async () => { await assert.rejects(session().open(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), /DOCX/); });
a.close();
const vite = fs.readFileSync(new URL('vite.config.js', root), 'utf8');
await ok('윈도우 앱에는 화면 쪽 엔진을 담지 않는다', () => assert.ok(vite.includes("'/src/word/web-engine.js'") && vite.includes("=== 'windows'")));
console.log(`휴대폰과 웹의 워드 엔진 ${pass}가지 통과`);
