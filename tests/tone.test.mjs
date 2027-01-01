// 화면에 보이는 글의 말투(docs/BRAND.md 3절): 해요체와 느낌표, 늘어진 설명을 쓰지 않는다.
// 맞춤법 검사 자료(보기로 드는 말)와 새 문서 본문(가정통신문 등)은 앱의 말이 아니라 뺀다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const walk = (dir) => readdirSync(ROOT + dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (/^(target|gen|node_modules|tests|examples|fixtures)$/.test(e.name) ? [] : walk(`${dir}/${e.name}`)) : [`${dir}/${e.name}`]));
const NOT_OURS = /^src\/(spell\/|edit\/madang\.js|sample|convert\/doc\/line-height\.js|edit\/(hanja|radicals|romanize))/;
// '중요', '필요', '개요'처럼 이름씨로 끝나는 말은 걸리지 않게 끝맺는 꼴만 본다
const HAEYO = /(?:[아어여해워와줘봐돼세셔예네군죠]요|[가-힣](?:에요|거든요|을게요|ㄹ게요|게요|까요|나요|지요)|이에요|하죠)(?=[\s.,!?)'"`<…\\]|$)/;
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => (/^\s*(\/\/|;|\*|#)/.test(l) ? '' : l.replace(/(^|[\s;{}),])\/\/ .*$/, '$1')));
const files = () => [...walk('src').filter((f) => /\.(js|css)$/.test(f)), 'index.html', ...walk('src-tauri').filter((f) => /\.(rs|nsh)$/.test(f))].filter((f) => !NOT_OURS.test(f));
// 주인이 그대로 쓰라고 정한 글(docs/BRAND.md 3절의 예외)
const SAID = ['로 열고 싶은 파일 종류(확장자)를 선택해 주세요.', '에 맡겨요!'];
const find = (re) => files().flatMap((f) => strip(readFileSync(ROOT + f, 'utf8')).flatMap((l, i) => { const m = re.exec(SAID.reduce((t, x) => t.replace(x, ''), l)); return m ? [`${f}:${i + 1} ${l.slice(Math.max(0, m.index - 30), m.index + 12).trim()}`] : []; }));

test('화면의 글에 해요체가 없다', () => assert.deepEqual(find(HAEYO), []));
test('화면의 글에 느낌표가 없다', () => assert.deepEqual(find(/(다|시오|요|음|료)!/), []));
test('실험 기능은 배지로만 알린다', () => assert.deepEqual(find(/\(실험 기능\)|실험 기능이라/), []));

test('도구 단추의 풍선 도움말은 이름과 단축키뿐이다', () => {
  const html = readFileSync(`${ROOT}index.html`, 'utf8');
  assert.deepEqual([...html.matchAll(/ title="([^"]*)"/g)].map((m) => m[1]).filter((t) => /(니다|십시오)/.test(t) || t.replace(/\([^)]*\)/g, '').length > 24), []);
});

test('설정의 설명은 꼭 필요한 항목에만, 한두 문장으로 단다', async () => {
  const src = readFileSync(`${ROOT}src/ui/settings-page.js`, 'utf8'), list = src.slice(src.indexOf('export const SETTINGS'), src.indexOf('\n];'));
  const told = [...list.matchAll(/'([^'\n]*니다\.|[^'\n]*십시오\.)'/g)].map((m) => m[1]);
  assert.ok(told.length <= 8, told.join('\n'));
  assert.ok(told.every((t) => t.length <= 60), told.join('\n'));
});
