// pdf.js가 필요할 때 따로 읽는 자료를 앱에 함께 넣는다.
//  cmaps: 글꼴이 들어 있지 않은 옛 한글 PDF(KSC-EUC-H, UniKS-UCS2-H …)의 글자 표
//  standard_fonts: 글꼴을 넣지 않은 PDF의 기본 14종 글꼴 / wasm: JPEG2000·JBIG2(스캔 문서)·색 프로필 풀개
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PICK = { cmaps: /\.bcmap$|^LICENSE/, standard_fonts: /./, wasm: /\.wasm$|^LICENSE/, iccs: /./ };
const TYPE = { wasm: 'application/wasm' };

export function pdfjsAssets(root) {
  const dir = join(root, 'node_modules/pdfjs-dist');
  const files = () => Object.entries(PICK).flatMap(([d, re]) => readdirSync(join(dir, d)).filter((f) => re.test(f) && !/quickjs/i.test(f)).map((f) => `${d}/${f}`));
  return {
    name: 'openduru-pdfjs-assets',
    configureServer(server) {
      const known = new Set(files());
      server.middlewares.use((req, res, next) => {
        const path = /\/pdfjs\/([^?#]+)/.exec(req.url || '')?.[1];
        if (!path || !known.has(decodeURIComponent(path))) return next();
        res.setHeader('Content-Type', TYPE[path.split('.').pop()] || 'application/octet-stream');
        res.end(readFileSync(join(dir, decodeURIComponent(path))));
      });
    },
    generateBundle() { for (const f of files()) this.emitFile({ type: 'asset', fileName: `pdfjs/${f}`, source: readFileSync(join(dir, f)) }); },
  };
}
