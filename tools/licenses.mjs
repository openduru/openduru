// 쓰는 오픈소스의 고지와 원문을 한 파일(licenses.txt)로 모은다. 설정과 앱 정보의 '오픈소스 고지'가 연다. 빠진 것이 있으면 멈춘다
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const walk = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])) : []);
export function licenses(root) {
  const named = /(^|[-_])(licen[sc]es?|notices?|ofl|copying)([-_.]|$)/i, deep = (d) => walk(join(root, d)).filter((f) => named.test(f.split(/[\\/]/).pop()) && !/\.(pdf|json)$/.test(f));
  const mit = (who) => `MIT License\n\nCopyright (c) ${who}\n\n${readFileSync(join(root, 'node_modules/pdf-lib/LICENSE.md'), 'utf8').replace(/^[\s\S]*?(?=Permission is hereby granted)/, '')}`;
  const texts = [join(root, 'LICENSE'), join(root, 'NOTICE.md'), join(root, 'src-tauri/NOTICES.txt'), ...['vendor', 'public', 'engines/vendor', ...['pdf-lib', '@pdf-lib/standard-fonts', '@pdf-lib/upng', 'pdfjs-dist', 'pako', 'utif', 'tslib', 'pretendard'].map((n) => `node_modules/${n}`)].flatMap(deep)];
  for (const need of ['ieumoffice/LICENSE', 'ieumoffice/NOTICE', 'rhwp-core/LICENSE', 'pdfjs-dist/LICENSE', 'pretendard/dist/LICENSE.txt', 'subst/OFL.txt', 'word/NOTICES.txt', 'YuNet-LICENSE.txt', 'utif/LICENSE', 'standard-fonts/LICENSE.md', 'upng/LICENSE', 'src-tauri/NOTICES.txt']) if (!texts.some((f) => f.replace(/\\/g, '/').endsWith(need))) fail(`고지에 빠진 원문: ${need}`);
  const seen = new Set(), parts = [];
  for (const f of texts) { const body = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim(); if (seen.has(body)) continue; seen.add(body); parts.push([relative(root, f).replace(/\\/g, '/').replace(/^(node_modules|vendor|public)\//, ''), body]); }
  parts.push(['@pdf-lib/fontkit', mit('Andrew Dillon, Devon Govett')]);
  return `\uFEFF${parts.map(([n, b]) => `${'='.repeat(72)}\n${n}\n${'='.repeat(72)}\n\n${b}\n`).join('\n')}`;
}
const fail = (m) => { throw new Error(m); };
/** vite 플러그인: 묶음 옆에 둔다 */
export const licenseFile = (root) => ({ name: 'license-file', apply: 'build', generateBundle() { this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: licenses(root) }); } });
