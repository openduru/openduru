// 앱 이름(docs/BRAND.md 1절): 한국어는 두루두루, 그 밖에는 OpenDuru. 사람에게 보이는 곳에 옛 이름을 두지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appName, applyAppName } from '../src/app-name.js';

for (const l of ['ko', 'ko-KR', 'KO-kr']) assert.equal(appName(l), '두루두루');
for (const l of ['en-US', 'ja', 'kok-IN', '', undefined]) assert.equal(appName(l), 'OpenDuru');
console.log('  ✓ 한국어면 두루두루, 아니면 OpenDuru');

{ // index.html의 글과 title
  const el = (textContent, title = '', children = []) => ({ textContent, title, children });
  const both = () => [el('두루두루는'), el('', '두루두루에 대하여', [1])], ko = both(), en = both();
  applyAppName({ querySelectorAll: () => ko }, '두루두루'); applyAppName({ querySelectorAll: () => en }, 'OpenDuru');
  assert.deepEqual([ko[0].textContent, ko[1].title], ['두루두루는', '두루두루에 대하여']);
  assert.deepEqual([en[0].textContent, en[1].title, en[1].textContent], ['OpenDuru는', 'OpenDuru에 대하여', '']);
  console.log('  ✓ 다른 언어에서는 미리 적어 둔 이름도 바뀐다');
}

{ // 설명글(주석)은 지난 기록이라 그대로 두고, 나머지에 옛 이름이 남았는지 본다
  const root = fileURLToPath(new URL('..', import.meta.url)), OLD = '오픈두루', left = [];
  const bare = {
    js: (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1'),
    html: (s) => s.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')),
    nsh: (s) => s.replace(/^\s*[;#].*$/gm, '').replace(/^!define OD_OLD_NAME .*$/m, ''), // 옛 바로 가기를 지우려고 하나 남긴다
  };
  bare.rs = bare.js; bare.json = (s) => s; bare.xml = bare.html;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (/^(target|gen|icons|node_modules|capabilities)$/.test(e.name)) continue;
      const p = path.join(d, e.name), kind = path.extname(e.name).slice(1);
      if (e.isDirectory()) walk(p);
      else if (bare[kind]) bare[kind](fs.readFileSync(p, 'utf8')).split('\n').forEach((l, i) => { if (l.includes(OLD)) left.push(`${path.relative(root, p)}:${i + 1}`); });
    }
  };
  walk(path.join(root, 'src')); walk(path.join(root, 'src-tauri'));
  for (const f of fs.readdirSync(root).filter((n) => n.endsWith('.html'))) bare.html(fs.readFileSync(path.join(root, f), 'utf8')).split('\n').forEach((l, i) => { if (l.includes(OLD)) left.push(`${f}:${i + 1}`); });
  assert.deepEqual(left, [], `옛 이름이 남았어요. 화면은 src/app-name.js의 APP_NAME, 러스트는 openduru_pdfconvert::app_name()을 쓰세요(docs/BRAND.md 1-3).\n${left.join('\n')}`);
  console.log('  ✓ 화면, 설치 프로그램, 알림에 옛 이름이 없다');
}

{ // 설치 프로그램은 맞는 언어가 없으면 맨 앞의 것을 쓴다. 영어가 앞이어야 한국어가 아닌 윈도우에서 OpenDuru가 된다
  const conf = JSON.parse(fs.readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  assert.equal(conf.bundle.windows.nsis.languages[0], 'English');
  // 바꾸면 다른 앱으로 깔리고 쓰던 설정을 잃는다
  assert.deepEqual([conf.productName, conf.identifier, conf.mainBinaryName], ['OpenDuru', 'com.openduru.app', 'openduru']);
  for (const [f, name] of [['Korean', '두루두루'], ['English', 'OpenDuru']]) assert.match(fs.readFileSync(new URL(`../src-tauri/nsis/${f}.nsh`, import.meta.url), 'utf8'), new RegExp(`LangString odAppName .*"${name}"`));
  console.log('  ✓ 설치 프로그램의 언어와 바꾸지 않는 이름');
}
