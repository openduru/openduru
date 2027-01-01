// 안드로이드 시험용 APK 만들기: npm run android  (자세한 것은 docs/ANDROID.md)
//   node tools/android/build.mjs            갤럭시용(arm64) 릴리스 APK → dist-android/
//   node tools/android/build.mjs --debug    화면을 컴퓨터에서 들여다볼 수 있는 APK
//   node tools/android/build.mjs --target x86_64   에뮬레이터용
//   node tools/android/build.mjs --play     플레이에 올릴 AAB도 함께(암호를 잠가 두었으면 서명까지, 아니면 sign-play.mjs로 열쇠 주인이 한다)
// 이 도구는 안드로이드 SDK를 받거나 사용 조건에 동의하지 않는다. 없는 것이 있으면 무엇이 없는지 알려 주고 멈춘다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rustFlags, leaks, targetDir } from '../rust-paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), tauriDir = path.join(root, 'src-tauri'), extra = path.join(tauriDir, 'android'), gen = path.join(tauriDir, 'gen/android');
const args = process.argv.slice(2), debug = args.includes('--debug'), play = args.includes('--play') && !debug, target = args.includes('--target') ? args[args.indexOf('--target') + 1] : 'aarch64';
const TRIPLE = { aarch64: 'aarch64-linux-android', x86_64: 'x86_64-linux-android' }, win = process.platform === 'win32';
const stop = (m) => { console.error(`\n${m}`); process.exit(1); };
if (!TRIPLE[target]) stop('--target은 aarch64나 x86_64예요.');

// ---------------- 준비된 것 살피기 ----------------
const newest = (dir, ok = () => true) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => ok(f)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1) : undefined);
const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, win && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android/Sdk')].find((d) => d && fs.existsSync(d));
if (!sdk) stop('안드로이드 SDK를 찾지 못했어요. ANDROID_HOME에 SDK 폴더를 적어 주세요.');
const ndkName = newest(path.join(sdk, 'ndk'), (f) => Number(f.split('.')[0]) >= 28), ndk = process.env.NDK_HOME || (ndkName && path.join(sdk, 'ndk', ndkName));
if (!ndk || !fs.existsSync(ndk)) stop('NDK 28 이상을 찾지 못했어요. Android Studio의 SDK Manager > SDK Tools에서 "NDK (Side by side)"를 골라 주세요. (28부터 16KB 메모리 쪽에 맞는 앱을 만든다)');
const platform = newest(path.join(sdk, 'platforms'), (f) => /^android-\d+$/.test(f) && Number(f.slice(8)) >= 36);
if (!platform) stop('Android 16(API 36) 플랫폼이 없어요. SDK Manager > SDK Platforms에서 골라 주세요.');
const tools = newest(path.join(sdk, 'build-tools'), (f) => /^\d+\.\d+\.\d+$/.test(f) && Number(f.split('.')[0]) >= 35);
if (!tools) stop('Build-Tools 35 이상이 없어요. SDK Manager > SDK Tools에서 골라 주세요.');
if (!spawnSync('rustup', ['target', 'list', '--installed'], { encoding: 'utf8' }).stdout?.includes(TRIPLE[target])) stop(`Rust 안드로이드 타깃이 없어요. rustup target add ${TRIPLE[target]} 를 먼저 해 주세요.`);
console.log(`SDK ${sdk}\nNDK ${ndk}\n${platform}, build-tools ${tools}, ${target}${debug ? ', 디버그' : ''}`);

const env = { ...process.env, ANDROID_HOME: sdk, NDK_HOME: ndk, CI: 'true' };
const run = (cmd) => { console.log(`\n> ${cmd}`); const r = spawnSync(cmd, { cwd: root, env, stdio: 'inherit', shell: true }); if (r.status) stop(`멈췄어요: ${cmd}`); };

// ---------------- 안드로이드 프로젝트(src-tauri/gen/android) ----------------
// Tauri가 만든 것에 우리 것(src-tauri/android)을 덮어쓴다. gen은 저장소에 넣지 않고 언제든 다시 만든다.
fs.rmSync(gen, { recursive: true, force: true });
run('npm run tauri -- android init --ci --skip-targets-install');
const app = path.join(gen, 'app'), main = path.join(app, 'src/main'), code = path.join(main, 'java/com/openduru/app');
fs.mkdirSync(code, { recursive: true });
for (const f of ['MainActivity.kt', 'DuruBridge.kt', 'DuruMedia.kt', 'DuruSound.kt']) fs.copyFileSync(path.join(extra, f), path.join(code, f));
fs.copyFileSync(path.join(extra, 'AndroidManifest.xml'), path.join(main, 'AndroidManifest.xml'));
fs.copyFileSync(path.join(extra, 'duru.pro'), path.join(app, 'duru.pro'));
// Tauri의 처음 아이콘과 색은 지우고 우리 것만 둔다(같은 이름이 둘이면 빌드가 멈춘다)
for (const d of fs.readdirSync(path.join(main, 'res'))) if (/^(mipmap|drawable)/.test(d)) fs.rmSync(path.join(main, 'res', d), { recursive: true });
fs.rmSync(path.join(main, 'res/values/colors.xml'), { force: true });
fs.cpSync(path.join(tauriDir, 'icons/android'), path.join(main, 'res'), { recursive: true });
fs.cpSync(path.join(extra, 'res'), path.join(main, 'res'), { recursive: true });
// 깔려 있는 플랫폼에 맞춘다(Tauri 틀은 그보다 새것을 적어 두기도 한다)
const gradle = path.join(app, 'build.gradle.kts'), api = platform.slice(8);
fs.writeFileSync(gradle, fs.readFileSync(gradle, 'utf8').replace(/compileSdk = \d+/, `compileSdk = ${api}`).replace(/targetSdk = \d+/, `targetSdk = ${api}`)
  // 앱이 꺼졌을 때 콘솔에서 함수 이름이 보이게, 라이브러리의 이름표를 떼어 AAB에 따로 담는다. 떼는 도구는 깔려 있는 NDK의 것을 쓴다
  .replace('compileSdk =', `ndkVersion = "${path.basename(ndk)}"\n    compileSdk =`).replace('getByName("release") {', 'getByName("release") {\n            ndk { debugSymbolLevel = "SYMBOL_TABLE" }')
  // Tauri 틀의 '이름표 남기기'는 디버그 칸에 적혀 있지만 정식판에도 걸려, 정식판에서는 뺀다
  .replace(/\s*packaging \{(?:\s*jniLibs\.keepDebugSymbols\.add\([^)]*\))+\s*\}/, (m) => (debug ? m : '')));
// Gradle이 없는 SDK 부품을 스스로 받지 않게 한다(사용 조건은 사람이 읽고 동의한다).
// 꾸러미와 저장소가 다른 드라이브에 있으면 코틀린의 이어서 컴파일이 긴 경고를 내므로 끈다.
fs.appendFileSync(path.join(gen, 'gradle.properties'), '\nandroid.builder.sdkDownload=false\nkotlin.incremental=false\n');

// 화면 프로세스가 메모리 부족으로 꺼지면 앱까지 닫히지 않게, wry가 만드는 WebViewClient에 처리를 더한다.
// Tauri CLI가 환경 변수를 지우므로 cargo 설정으로 건넨다. 멈추든 끝나든 지운다(남으면 윈도우 빌드에도 쓰인다).
// 만든 사람의 폴더 이름을 가리는 것도 여기 적는다. RUSTFLAGS로 주면 Tauri가 넣는 안드로이드 링크 설정이 지워진다.
// Tauri는 Rust를 두 번 부른다. 처음은 src-tauri에서, Gradle이 부르는 두 번째는 저장소 맨 위에서다. 둘 다 읽도록 맨 위에 둔다.
const cargoDir = path.join(root, '.cargo'), cargoFile = path.join(cargoDir, 'config.toml');
process.on('exit', () => { fs.rmSync(cargoFile, { force: true }); if (fs.existsSync(cargoDir) && !fs.readdirSync(cargoDir).length) fs.rmdirSync(cargoDir); });
process.on('SIGINT', () => process.exit(130));
const hide = rustFlags(root, { CARGO_HOME: process.env.CARGO_HOME, RUSTUP_HOME: process.env.RUSTUP_HOME }).split('\x1f');
fs.mkdirSync(cargoDir, { recursive: true });
// Gradle이 이름표를 떼어 가도록 러스트는 이름표를 남긴다(앱에 담기는 것은 Gradle이 뗀 것)
fs.writeFileSync(cargoFile, `[profile.release]\nstrip = "debuginfo"\n\n[target.'cfg(target_os = "android")']\nrustflags = ${JSON.stringify(hide)}\n\n[env]\nWRY_RUSTWEBVIEWCLIENT_CLASS_EXTENSION = '''
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        (view.context as? MainActivity)?.onRendererGone(detail)
        return true
    }
'''\n`);

// ---------------- 만들기, 서명 ----------------
const out = path.join(gen, 'app/build/outputs/apk');
run(`npm run tauri -- android build --apk${play ? ' --aab' : ''} --target ${target}${debug ? ' --debug' : ''}`);
if (!fs.readFileSync(path.join(code, 'generated/RustWebViewClient.kt'), 'utf8').includes('onRendererGone')) stop('화면이 꺼질 때의 처리가 앱에 들어가지 않았어요. .cargo/config.toml이 쓰였는지 봐 주세요.');
// 우리 것(DuruWebViewClient)이 wry의 것을 감싼다. wry가 새로 받는 일이 있으면 그 일이 말없이 사라지므로 멈춘다.
const handles = (f) => [...fs.readFileSync(path.join(code, f), 'utf8').matchAll(/override fun (\w+)\(\s*view: WebView/g)].map((m) => m[1]), ours = new Set(handles('DuruMedia.kt'));
const lost = handles('generated/RustWebViewClient.kt').filter((n) => !ours.has(n));
if (lost.length) stop(`wry가 받는 ${lost.join(', ')}을(를) src-tauri/android/DuruMedia.kt의 DuruWebViewClient에도 더해 주세요.`);
const left = leaks(path.join(targetDir(root), TRIPLE[target], debug ? 'debug' : 'release', 'libopenduru_lib.so'));
const found = fs.readdirSync(out, { recursive: true }).map(String).filter((f) => f.endsWith('.apk') && f.includes(debug ? 'debug' : 'release'));
if (!found.length) stop('APK가 만들어지지 않았어요.');
const version = JSON.parse(fs.readFileSync(path.join(tauriDir, 'tauri.android.conf.json'), 'utf8')).version;
const dir = path.join(root, 'dist-android'), name = `OpenDuru_${version}_${target}${debug ? '-debug' : ''}.apk`, aligned = path.join(dir, 'aligned.apk'), final = path.join(dir, name);
fs.mkdirSync(dir, { recursive: true });
const tool = (t) => `"${path.join(sdk, 'build-tools', tools, t)}"`;
run(`${tool(win ? 'zipalign.exe' : 'zipalign')} -f -P 16 4 "${path.join(out, found[0])}" "${aligned}"`);
// 시험용 열쇠: 누구나 아는 암호(android)라서 진짜 배포에는 쓰지 않는다. 늘 같은 열쇠여야 새 베타를 덮어 깔 수 있다.
run(`${tool(win ? 'apksigner.bat' : 'apksigner')} sign --ks "${path.join(root, 'tools/android/test.keystore')}" --ks-pass pass:android --ks-key-alias openduru-test --out "${final}" "${aligned}"`);
fs.rmSync(aligned); fs.rmSync(`${final}.idsig`, { force: true });
run(`${tool(win ? 'apksigner.bat' : 'apksigner')} verify --print-certs "${final}"`);
if (play) {
  // 플레이용은 시험용 열쇠로 서명하지 않는다. 서명하지 않은 채로 두고, 업로드 열쇠의 주인이 sign-play.mjs로 서명한다(암호를 잠가 두었으면 아래에서 저절로)
  const bundles = path.join(gen, 'app/build/outputs/bundle'), aab = fs.readdirSync(bundles, { recursive: true }).map(String).find((f) => /release\.aab$/i.test(f)); if (!aab) stop('AAB가 만들어지지 않았어요.');
  const to = path.join(dir, `OpenDuru_${version}_play-unsigned.aab`); fs.copyFileSync(path.join(bundles, aab), to);
  if (!fs.readFileSync(to).includes('com.android.tools.build.debugsymbols/')) stop('AAB에 이름표(디버그 기호)가 들어가지 않았어요.');
  console.log(`\n플레이용(서명 전): ${to}`);
  if (fs.existsSync(path.join(process.env.OPENDURU_KEYS || path.join(os.homedir(), 'openduru-keys'), 'upload.pass'))) run(`"${process.execPath}" "${path.join(root, 'tools/android/sign-play.mjs')}"`);
}
console.log(left.length ? `\n만든 사람의 폴더 경로가 남았어요. 다른 사람에게 주지 마세요.\n${left.join('\n')}` : '\n경로 확인: 남은 것 없음');
console.log(`\n만들었어요: ${final} (${(fs.statSync(final).size / 1048576).toFixed(1)}MB)`);
