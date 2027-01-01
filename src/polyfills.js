// 오래된 WebView2(크로미움)에서도 pdf.js 6이 돌도록 최신 내장 함수를 채운다. 이미 있으면 아무것도 하지 않는다.
for (const C of [Map, WeakMap]) {
  if (!C.prototype.getOrInsertComputed) {
    Object.defineProperty(C.prototype, 'getOrInsertComputed', {
      configurable: true, writable: true,
      value(key, fn) { if (!this.has(key)) this.set(key, fn(key)); return this.get(key); },
    });
  }
  if (!C.prototype.getOrInsert) {
    Object.defineProperty(C.prototype, 'getOrInsert', {
      configurable: true, writable: true,
      value(key, v) { if (!this.has(key)) this.set(key, v); return this.get(key); },
    });
  }
}
if (!Uint8Array.prototype.toHex) {
  Object.defineProperty(Uint8Array.prototype, 'toHex', {
    configurable: true, writable: true,
    value() { let s = ''; for (const b of this) s += b.toString(16).padStart(2, '0'); return s; },
  });
}
// 넓이·길이 합을 구할 때 pdf.js가 쓴다(크로미움 147 이전에는 없음). 오차를 줄인 더하기(Neumaier).
if (!Math.sumPrecise) {
  Object.defineProperty(Math, 'sumPrecise', {
    configurable: true, writable: true,
    value(items) {
      let sum = 0, c = 0, any = false;
      for (const x of items) {
        if (typeof x !== 'number') throw new TypeError('sumPrecise: 숫자가 아님');
        any = true;
        const t = sum + x;
        c += Math.abs(sum) >= Math.abs(x) ? (sum - t) + x : (x - t) + sum;
        sum = t;
      }
      return any ? sum + c : -0;
    },
  });
}
if (!Promise.withResolvers) {
  Promise.withResolvers = function withResolvers() { let resolve, reject; const promise = new this((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
}
if (!Promise.try) {
  Promise.try = function (fn, ...args) { return new this((r) => r(fn(...args))); };
}
if (!Uint8Array.prototype.toBase64) {
  Object.defineProperty(Uint8Array.prototype, 'toBase64', {
    configurable: true, writable: true,
    value() { let s = ''; for (let i = 0; i < this.length; i += 0x8000) s += String.fromCharCode.apply(null, this.subarray(i, i + 0x8000)); return btoa(s); },
  });
}
if (!Uint8Array.fromBase64) {
  Object.defineProperty(Uint8Array, 'fromBase64', {
    configurable: true, writable: true,
    value(str) { const s = atob(String(str).replace(/[\s]/g, '')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; },
  });
}
// pdf.js 6이 읽히자마자 Iterator를 찾고, 양식과 책갈피를 읽을 때 .values().some/find를 쓴다(크로미움 122 이전에는 없음)
const G = globalThis, iter = Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]()));
if (!G.Iterator) { G.Iterator = function Iterator() {}; Object.defineProperty(G.Iterator, 'prototype', { value: iter }); }
const helper = (name, fn) => { if (!iter[name]) Object.defineProperty(iter, name, { configurable: true, writable: true, value: fn }); };
helper('some', function (fn) { let i = 0; for (const x of this) if (fn(x, i++)) return true; return false; });
helper('find', function (fn) { let i = 0; for (const x of this) if (fn(x, i++)) return x; return undefined; });
if (!Set.prototype.intersection) {
  Object.defineProperty(Set.prototype, 'intersection', { configurable: true, writable: true, value(other) { return new Set([...this].filter((x) => other.has(x))); } });
}
if (!URL.parse) URL.parse = (url, base) => { try { return new URL(url, base); } catch { return null; } };
if (G.Response && !Response.prototype.bytes) Response.prototype.bytes = async function bytes() { return new Uint8Array(await this.arrayBuffer()); };
