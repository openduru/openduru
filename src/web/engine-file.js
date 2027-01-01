// 웹 서버(Cloudflare Pages)는 25MB가 넘는 파일을 받지 않는다. 한글 엔진은 눌러서 올리고(tools/web/build.mjs) 여기서 푼다.
/** 눌러 둔 wasm을 받아 푼다 → WebAssembly에 넘길 Response */
export async function fetchPacked(url) {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error('한글 엔진을 내려받지 못했습니다. 인터넷 연결을 확인하십시오.');
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': 'application/wasm' } });
}
