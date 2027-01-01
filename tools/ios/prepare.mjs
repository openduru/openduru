// iOS 프로젝트(src-tauri/gen/apple, 저장소에 넣지 않음)에 우리 스위프트(src-tauri/ios/*.swift)를 잇는다.
//   npm run tauri ios init 뒤에 한 번: node tools/ios/prepare.mjs
// 사본이 아니라 바로 가기로 이어서, 스위프트를 고치면 다음 빌드에 그대로 들어간다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), ours = path.join(root, 'src-tauri/ios'), gen = path.join(root, 'src-tauri/gen/apple');
const sources = path.join(gen, 'Sources/openduru');
if (!fs.existsSync(sources)) { console.error('src-tauri/gen/apple이 없습니다. 먼저 npm run tauri ios init 을 하십시오.'); process.exit(1); }
for (const f of fs.readdirSync(ours).filter((f) => f.endsWith('.swift'))) {
  const link = path.join(sources, f);
  fs.rmSync(link, { force: true });
  fs.symlinkSync(path.relative(sources, path.join(ours, f)), link);
  console.log(`이음: ${path.relative(root, link)} → src-tauri/ios/${f}`);
}
// 새 파일을 Xcode 프로젝트에 넣는다(tauri가 깐 xcodegen)
const r = spawnSync('xcodegen', ['generate'], { cwd: gen, stdio: 'inherit' });
if (r.status) { console.error('xcodegen generate가 멈췄습니다.'); process.exit(1); }
