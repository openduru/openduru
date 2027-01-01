// 웹 묶음을 이 컴퓨터에서 보기: node tools/web/serve.mjs [포트]. Cloudflare처럼 _headers의 머리글을 붙인다
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../dist-web', import.meta.url)), port = Number(process.argv[2] || 5330);
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.bin': 'application/octet-stream' };
const rules = []; for (const l of readFileSync(join(root, '_headers'), 'utf8').split(/\r?\n/)) if (/^\S/.test(l)) rules.push([l.replace('*', ''), []]); else if (l.trim()) rules.at(-1)[1].push(l.trim().split(/:\s(.*)/).slice(0, 2));
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
  if (!file.startsWith(normalize(root)) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  for (const [at, list] of rules) if (path.startsWith(at)) for (const [k, v] of list) res.setHeader(k, v);
  res.setHeader('Content-Type', TYPE[extname(file)] || 'application/octet-stream'); res.end(readFileSync(file));
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
