// 맥과 iOS의 파일 연결(Info.plist 문서 형식)을 src/formats.json에서 만들어 src-tauri/tauri.macos.conf.json, tauri.ios.conf.json에 적는다.
// 형식을 더하거나 뺐으면 `node tools/mac/file-types.mjs`를 다시 돌린다(npm test가 어긋남을 잡는다)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const CONF = `${root}src-tauri/tauri.macos.conf.json`;
export const IOS = `${root}src-tauri/tauri.ios.conf.json`;

// 윈도우에서 처음에 연결하지 않는 형식(link: false)은 맥에서 '다른 앱으로 열기'에만 보이게(Alternate) 둔다. mac: false는 윈도우만 여는 형식
export function macFileTypes() {
  const { groups } = JSON.parse(fs.readFileSync(`${root}src/formats.json`, 'utf8'));
  return groups.flatMap((g) => g.exts.map((e) => ({ ext: [e.ext], name: e.name, rank: e.link === false || e.mac === false ? 'Alternate' : 'Default' })));
}

// iOS는 확장자가 아니라 애플의 형식 이름(UTI)으로 고른다. tools/ios/utis.json(iOS 시뮬레이터에서 잰 표)에 있으면 그 이름을,
// 애플이 모르는 형식(HWP 등)은 우리 이름(com.openduru.확장자)을 붙여 알린다
export function iosFileTypes() {
  const uti = JSON.parse(fs.readFileSync(`${root}tools/ios/utis.json`, 'utf8'));
  return macFileTypes().map((t) => (uti[t.ext[0]] ? { ...t, contentTypes: [uti[t.ext[0]]] }
    : { ...t, exportedType: { identifier: `com.openduru.${t.ext[0]}`, conformsTo: ['public.data'] } }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [f, list] of [[CONF, macFileTypes()], [IOS, iosFileTypes()]]) {
    const conf = JSON.parse(fs.readFileSync(f, 'utf8'));
    conf.bundle.fileAssociations = list;
    fs.writeFileSync(f, `${JSON.stringify(conf, null, 2)}\n`);
  }
  console.log(`${macFileTypes().length}개 형식을 적었습니다`);
}
