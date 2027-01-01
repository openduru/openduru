// vite 플러그인: 만들 때와 개발 서버에서 한국어 글을 영어 표를 거치는 꼴로 바꾼다(core.mjs)
import { fileURLToPath } from 'node:url';
import { SKIP, transform } from './core.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)).replace(/\\/g, '/');
export const koreanToTable = () => ({
  name: 'korean-to-table', enforce: 'pre',
  transform(code, id) {
    const f = id.split('?')[0].replace(/\\/g, '/');
    if (!f.startsWith(`${ROOT}src/`) || !f.endsWith('.js') || SKIP.test(f.slice(ROOT.length))) return null;
    const r = transform(code, f.slice(ROOT.length));
    return r?.keys.length ? { code: `import { __t, fromApp as __e } from '/src/i18n/index.js';${r.code}`, map: null } : null; // 줄 번호가 밀리지 않게 첫 줄에 붙인다
  },
});
