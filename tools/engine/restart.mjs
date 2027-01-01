// 엔진의 rhwp.js에 '새 엔진으로 갈아타기'를 붙인다: node tools/engine/restart.mjs <rhwp.js> [rhwp.d.ts]
// wasm-bindgen이 만든 rhwp.js는 엔진을 한 번만 띄울 수 있다. 엔진이 멈추면(패닉, 시간 초과, 메모리 부족) 그 엔진은 다시 쓸 수 없어
// 새로 띄운 것으로 갈아타야 한다. build.sh가 wasm-bindgen 다음에 부른다. 이미 붙어 있으면 그대로 둔다.
import fs from 'node:fs';

const [file, types] = process.argv.slice(2), MARK = '// ---- OPENDURU 새 엔진으로 갈아타기 ----';
let s = fs.readFileSync(file, 'utf8');
if (s.includes(MARK)) { console.log('이미 붙어 있음'); process.exit(0); }
const swap = (from, to, want) => { let n = 0; s = s.replace(from, (...a) => { n++; return typeof to === 'function' ? to(...a) : to; }); if (want ? n !== want : !n) throw new Error(`rhwp.js의 모양이 바뀌었어요: ${from}`); };
// 옛 엔진의 문서를 치우는 일이 새 엔진에서 돌지 않게, 띄운 차례를 함께 적는다
swap(/: new FinalizationRegistry\((ptr => wasm\.__wbg_\w+_free\(ptr, 1\))\);/g, (_, free) => `: odRegistry(${free});`);
swap(/    wasm = instance\.exports;\n/g, '    wasm = odGuard(instance.exports);\n', 1);
s += `
${MARK}
let odEpoch = 0, odSpares = [], odReady = true, odBreak = null, odLimits = [0, 0];
const odRefs = new WeakMap(), odAll = new Set(), odStops = [], odStarts = [];
function odForget(o) { const r = odRefs.get(o); if (r) { odAll.delete(r); odRefs.delete(o); } }
function odRegistry(free) {
    const reg = new FinalizationRegistry(([ptr, epoch, ref]) => { odAll.delete(ref); if (epoch === odEpoch) free(ptr); });
    return {
        register(o, ptr, key) { const ref = new WeakRef(o); odRefs.set(o, ref); odAll.add(ref); reg.register(o, [ptr, odEpoch, ref], key); },
        unregister(key) { odForget(key); reg.unregister(key); },
    };
}
/** 엔진 함수가 던지는 것은 모두 멈춤이다. 엔진이 돌려준 오류는 이 바깥에서 던져진다 */
function odGuard(exports) {
    const out = { ...exports };
    const watch = exports.odWatch; // 엔진 패치 0049부터 있다
    for (const [name, f] of Object.entries(exports)) {
        if (typeof f !== 'function' || name.startsWith('__') || name === 'odWatch') continue;
        const long = /open|import|prepare|_new$|trackedChanges/i.test(name) ? 0 : 1; // 문서를 읽는 일은 더 기다린다
        out[name] = (...a) => { try { if (odBreak?.(name)) throw new WebAssembly.RuntimeError('unreachable'); watch?.(odLimits[long]); return f(...a); } catch (e) { odStop(e); throw e; } };
    }
    return out;
}
function odStop(e) {
    if (!odStops.length) return; // 앱이 되살릴 준비를 하지 않았으면 전과 같다
    try { e.odStopped = true; } catch { /* 얼린 오류 */ }
    odEpoch += 1; odReady = false;
    for (const ref of odAll) { const o = ref.deref(); if (o) o.__wbg_ptr = 0; } // 옛 엔진의 자리는 새 엔진에서 뜻이 없다
    odAll.clear();
    let next = odSpares.pop();
    if (!next) try { next = new WebAssembly.Instance(wasmModule, __wbg_get_imports()); } catch { /* 화면에서는 큰 엔진을 그 자리에서 띄울 수 없다 */ }
    if (next) odStart(next);
    else { wasm = { __wbindgen_free() {} }; odPrepare(1).then(() => { if (!odReady) odStart(odSpares.pop()); }); }
    for (const f of odStops) f(e);
}
function odStart(instance) { __wbg_finalize_init(instance, wasmModule); odReady = true; for (const f of odStarts) f(); }
async function odPrepare(n = 2) { while (odSpares.length < n) odSpares.push(await WebAssembly.instantiate(wasmModule, __wbg_get_imports())); }
export const odEngine = {
    /** 몇 번째 엔진인가. 바뀌었으면 앞에 연 문서는 모두 쓸 수 없다 */
    get epoch() { return odEpoch; },
    get ready() { return odReady; },
    /** 멈췄을 때 · 새 엔진이 떴을 때 부를 것 */
    onStop(f) { odStops.push(f); }, onStart(f) { odStarts.push(f); },
    /** 이보다 오래 도는 일은 멈춘다(밀리초, 0이면 재지 않는다). 문서를 읽는 일과 그 밖의 일 */
    limits(open, rest) { odLimits = [open, rest]; },
    /** 시험용: f(함수 이름)이 참이면 그 부름에서 멈춘다 */
    breakWhen(f) { odBreak = f; },
    /** 갈아탈 엔진을 미리 띄워 둔다 */
    prepare: odPrepare,
    /** source의 엔진 문서를 target이 넘겨받는다 */
    adopt(target, source) { target.__wbg_ptr = source.__destroy_into_raw(); HwpDocumentFinalization.register(target, target.__wbg_ptr, target); },
};
`;
fs.writeFileSync(file, s);
if (types) {
  const t = fs.readFileSync(types, 'utf8');
  fs.writeFileSync(types, `${t}\n${MARK}\nexport const odEngine: {\n    readonly epoch: number;\n    readonly ready: boolean;\n    onStop(f: (e: unknown) => void): void;\n    onStart(f: () => void): void;\n    limits(open: number, rest: number): void;\n    breakWhen(f: ((name: string) => boolean) | null): void;\n    prepare(n?: number): Promise<void>;\n    adopt(target: HwpDocument, source: HwpDocument): void;\n};\n`);
}
console.log('붙임');
