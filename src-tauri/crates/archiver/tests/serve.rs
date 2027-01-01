//! 앱이 하듯 말을 주고받으며 풀기·묶기·고치기·검사·체크섬을 해 본다.
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, Sender};

struct App {
    tx: Sender<Vec<u8>>,
    rx: Receiver<(Value, Vec<u8>)>,
}
struct In(Receiver<Vec<u8>>, Vec<u8>);
impl Read for In {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        while self.1.is_empty() {
            match self.0.recv() {
                Ok(v) => self.1 = v,
                Err(_) => return Ok(0),
            }
        }
        let n = b.len().min(self.1.len());
        b[..n].copy_from_slice(&self.1[..n]);
        self.1.drain(..n);
        Ok(n)
    }
}
struct Out(Sender<(Value, Vec<u8>)>, Vec<u8>);
impl Write for Out {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.1.extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        let len = |k: usize| u32::from_le_bytes(self.1[k..k + 4].try_into().unwrap()) as usize;
        let (a, b) = (8 + len(0), 8 + len(0) + len(4));
        assert_eq!(b, self.1.len());
        let _ = self.0.send((serde_json::from_slice(&self.1[8..a]).unwrap(), self.1[a..b].to_vec()));
        self.1.clear();
        Ok(())
    }
}
impl App {
    fn new() -> Self {
        let ((tx, a), (b, rx)) = (channel(), channel());
        std::thread::spawn(move || openduru_archiver::serve(In(a, vec![]), &mut Out(b, vec![])));
        App { tx, rx }
    }
    fn send(&self, v: Value) {
        let b = serde_json::to_vec(&v).unwrap();
        self.tx.send([&(b.len() as u32).to_le_bytes()[..], &b].concat()).unwrap();
    }
    fn wait(&self) -> (Value, Vec<u8>) {
        loop {
            let a = self.rx.recv().unwrap();
            if a.0.get("at").is_none() && a.0.get("temp").is_none() {
                return a;
            }
        }
    }
    fn ask(&self, v: Value) -> Value {
        self.send(v);
        self.wait().0
    }
}
/// 연 파일을 놓는다. 윈도우는 열려 있는 파일을 지워도 놓을 때까지 이름이 남는다
fn close(app: &App) {
    app.ask(json!({ "op": "open", "parts": [] }));
}
fn fixture(n: &str) -> String {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/archive").join(n).canonicalize().unwrap().to_string_lossy().into_owned()
}
fn folder(n: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("openduru-serve-{}-{n}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}
const NOW: [f64; 7] = [2026.0, 12.0, 28.0, 9.0, 30.0, 0.0, 1_798_417_800.0];
fn item(name: &str, path: &Path) -> Value {
    json!({ "name": name, "path": path, "size": path.metadata().map_or(0, |m| m.len()), "dir": path.is_dir(), "when": NOW })
}
fn left(d: &Path) -> Vec<String> {
    let mut v: Vec<String> = std::fs::read_dir(d).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    v.sort();
    v
}

#[test]
fn extracts_with_each_way_of_same_names() {
    let (app, d) = (App::new(), folder("extract"));
    let r = app.ask(json!({ "op": "open", "parts": [fixture("cp949.zip")] }));
    assert_eq!(r["ok"]["format"], "ZIP");
    let names: Vec<String> = r["ok"]["entries"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap().into()).collect();
    let i = names.iter().position(|n| n.ends_with("계획(안).csv")).unwrap();
    let ask = |same: &str| json!({ "op": "extract", "dest": d, "files": [[i, "묶음/계획.csv", 1_798_417_800_000f64]], "dirs": ["빈 폴더"], "same": same, "password": null, "zone": true });
    assert_eq!(app.ask(ask("number"))["ok"]["done"], 1);
    let f = d.join("묶음/계획.csv");
    assert_eq!(std::fs::read_to_string(&f).unwrap(), "이름,점수\n하늘,90\n");
    assert_eq!(f.metadata().unwrap().modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs(), 1_798_417_800);
    std::fs::write(&f, "내가 고친 것").unwrap();
    assert_eq!(app.ask(json!({ "op": "look", "dest": d, "paths": ["묶음/계획.csv", "묶음/없음"] }))["ok"]["same"], 1);
    assert_eq!(app.ask(ask("skip"))["ok"]["skipped"], 1);
    assert_eq!(app.ask(ask("number"))["ok"]["renamed"], 1);
    assert_eq!(std::fs::read_to_string(&f).unwrap(), "내가 고친 것");
    assert_eq!(left(&d.join("묶음")), ["계획 (2).csv", "계획.csv"]);
    assert_eq!(app.ask(ask("over"))["ok"]["done"], 1);
    assert_eq!(std::fs::read_to_string(&f).unwrap(), "이름,점수\n하늘,90\n");
    assert_eq!(left(&d.join("묶음")).len(), 2, "바꿔 끼우고 남은 것이 없다");
    // 화면이 잘못된 자리를 주어도 폴더 밖에는 쓰지 않는다
    let bad = app.ask(json!({ "op": "extract", "dest": d.join("안"), "files": [[i, "../밖.csv", 0.0]], "dirs": [], "same": "number", "zone": false }));
    assert_eq!(bad["error"]["code"], "disk");
    assert!(!d.join("밖.csv").exists());
    app.send(json!({ "op": "read", "i": i, "password": null, "most": 1 << 20 }));
    assert_eq!(String::from_utf8(app.wait().1).unwrap(), "이름,점수\n하늘,90\n");
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn packs_every_kind_and_splits() {
    let d = folder("pack");
    std::fs::create_dir_all(d.join("자료/빈 폴더")).unwrap();
    std::fs::write(d.join("자료/가.txt"), "가나다".repeat(5000)).unwrap();
    let mut seed = 0x2545_f491_4f6c_dd1du64;
    let noise: Vec<u8> = (0..300_000).map(|_| { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed as u8 }).collect();
    std::fs::write(d.join("자료/잡음.bin"), &noise).unwrap();
    let items = json!([item("자료", &d.join("자료")), item("자료/빈 폴더", &d.join("자료/빈 폴더")), item("자료/가.txt", &d.join("자료/가.txt")), item("자료/잡음.bin", &d.join("자료/잡음.bin")), item("자료/없는 것", &d.join("없음"))]);
    for (kind, pw, split) in [("zip", None, 0), ("zip", Some("비밀 1"), 0), ("7z", None, 0), ("7z", Some("비밀 1"), 0), ("tar", None, 0), ("tgz", None, 0), ("zip", None, 100_000), ("7z", None, 100_000)] {
        let (app, out) = (App::new(), d.join(format!("묶음.{kind}")));
        let r = app.ask(json!({ "op": "pack", "out": out, "kind": kind, "level": "normal", "password": pw, "split": split, "items": items }));
        assert_eq!(r["ok"]["failed"], json!([["자료/없는 것", "not-found"]]), "{r}");
        let parts = r["ok"]["parts"].clone();
        assert_eq!(parts.as_array().unwrap().len() > 1, split > 0, "{kind}");
        assert_eq!(out.exists(), split == 0);
        let o = app.ask(json!({ "op": "open", "parts": parts, "password": pw }));
        let e = o["ok"]["entries"].as_array().unwrap_or_else(|| panic!("{kind} {o}"));
        assert_eq!(e.iter().filter(|e| e["dir"] == true).count(), 2, "{kind}");
        let all: Vec<usize> = (0..e.len()).filter(|&i| e[i]["dir"] == false).collect();
        let c = app.ask(json!({ "op": "check", "want": all, "password": pw }));
        assert_eq!((&c["ok"]["done"], &c["ok"]["failed"]), (&json!(2), &json!([])), "{kind}");
        close(&app);
        for p in parts.as_array().unwrap() {
            std::fs::remove_file(p.as_str().unwrap()).unwrap();
        }
    }
    assert_eq!(left(&d), ["자료"], "만들다 만 파일이 남지 않는다");
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn edits_and_keeps_the_original_when_it_fails() {
    let (app, d) = (App::new(), folder("edit"));
    let z = d.join("과제.zip");
    std::fs::copy(fixture("aes.zip"), &z).unwrap();
    std::fs::write(d.join("새 것.txt"), "새 것").unwrap();
    let n = app.ask(json!({ "op": "open", "parts": [z], "password": "비밀1234" }))["ok"]["entries"].as_array().unwrap().len();
    let r = app.ask(json!({ "op": "edit", "drop": [0], "rename": [[1, "바꾼 이름.csv"]], "items": [item("넣은 것/새 것.txt", &d.join("새 것.txt"))], "password": "비밀1234" }));
    let e = r["ok"]["now"]["entries"].as_array().unwrap_or_else(|| panic!("{r}")).clone();
    assert_eq!(e.len(), n);
    assert_eq!((&e[0]["name"], &e[0]["locked"]), (&json!("바꾼 이름.csv"), &json!(true)));
    assert_eq!((&e[n - 1]["name"], &e[n - 1]["locked"]), (&json!("넣은 것/새 것.txt"), &json!(true)), "암호가 있는 묶음에 넣은 것도 잠근다");
    assert_eq!(app.ask(json!({ "op": "check", "want": (0..n).collect::<Vec<_>>(), "password": "비밀1234" }))["ok"]["done"], n);
    let before = std::fs::read(&z).unwrap();
    assert_eq!(app.ask(json!({ "op": "open", "parts": [fixture("plain.7z")] }))["ok"]["format"], "7Z");
    assert_eq!(app.ask(json!({ "op": "edit", "drop": [0] }))["error"]["code"], "unsupported");
    assert_eq!(app.ask(json!({ "op": "check", "want": [0], "password": null }))["ok"]["done"], 1, "고치지 못해도 다시 열려 있다");
    assert_eq!(std::fs::read(&z).unwrap(), before);
    assert_eq!(left(&d), ["과제.zip", "새 것.txt"]);
    close(&app);
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn stops_when_told_and_cleans_up() {
    let (app, d) = (App::new(), folder("stop"));
    let big = d.join("큰 것.bin");
    std::fs::write(&big, vec![7u8; 400 << 20]).unwrap();
    let out = d.join("x.zip");
    app.send(json!({ "op": "pack", "out": out, "kind": "zip", "level": "best", "items": [item("큰 것.bin", &big)] }));
    // 만드는 파일을 먼저 알린다. 앱이 일꾼을 끝내면 그것을 지운다
    let temp = app.rx.recv().unwrap().0;
    assert!(temp["temp"].as_str().unwrap().ends_with("x.zip.openduru-tmp"), "{temp}");
    let first = app.rx.recv().unwrap().0;
    assert!(first["at"].as_u64().unwrap() > 0 && first["total"] == 400 << 20, "{first}");
    app.send(json!({ "op": "stop" }));
    assert_eq!(app.wait().0["error"]["code"], "stopped");
    assert_eq!(left(&d), ["큰 것.bin"]);
    let h = app.ask(json!({ "op": "hash", "paths": [fixture("rarfile-LICENSE.txt"), d.join("없음")] }));
    assert_eq!(h["ok"][0]["sha256"].as_str().unwrap().len(), 64);
    assert_eq!(h["ok"][1]["error"], "not-found");
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn known_hashes() {
    let (app, d) = (App::new(), folder("hash"));
    std::fs::write(d.join("a"), "abc").unwrap();
    let h = app.ask(json!({ "op": "hash", "paths": [d.join("a")] }))["ok"][0].clone();
    assert_eq!((h["crc32"].as_str(), h["md5"].as_str()), (Some("352441c2"), Some("900150983cd24fb0d6963f7d28e17f72")));
    assert_eq!(h["sha1"], "a9993e364706816aba3e25717850c26c9cd0d89d");
    assert_eq!(h["sha256"], "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    std::fs::remove_dir_all(d).unwrap();
}

#[cfg(unix)]
fn link_folder(to: &Path, at: &Path) -> bool {
    std::os::unix::fs::symlink(to, at).is_ok()
}
/// 정션. 심볼릭 링크와 달리 관리자가 아니어도 만들 수 있다
#[cfg(windows)]
fn link_folder(to: &Path, at: &Path) -> bool {
    std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(at).arg(to).output().is_ok_and(|o| o.status.success()) && std::fs::read_dir(at).is_ok()
}

#[test]
fn never_follows_links_out_of_the_folder() {
    let (app, d) = (App::new(), folder("link"));
    let (to, out) = (d.join("풀 폴더"), d.join("바깥"));
    std::fs::create_dir_all(to.join("진짜")).unwrap();
    std::fs::create_dir_all(&out).unwrap();
    std::fs::write(out.join("있던 것.csv"), "남의 것").unwrap();
    if !link_folder(&out, &to.join("이어짐")) {
        eprintln!("이 컴퓨터에서는 이어진 폴더를 만들 수 없어 건너뛴다");
        return;
    }
    let r = app.ask(json!({ "op": "open", "parts": [fixture("cp949.zip")] }));
    let i = r["ok"]["entries"].as_array().unwrap().iter().position(|e| e["name"].as_str().unwrap().ends_with("계획(안).csv")).unwrap();
    for same in ["number", "over", "skip"] {
        for rel in ["이어짐/새 것.csv", "이어짐/있던 것.csv", "이어짐/깊은/곳/새 것.csv"] {
            let r = app.ask(json!({ "op": "extract", "dest": to, "files": [[i, rel, 0.0]], "dirs": ["이어짐/깊은/곳", "진짜/안"], "same": same, "password": null, "zone": false }));
            assert_eq!(r["ok"]["failed"], json!([[i, "disk", "link"]]), "{same} {rel} {r}");
        }
    }
    assert_eq!(left(&out), ["있던 것.csv"], "이어진 폴더 너머에 아무것도 만들지 않는다");
    assert_eq!(std::fs::read_to_string(out.join("있던 것.csv")).unwrap(), "남의 것");
    assert!(to.join("진짜/안").is_dir(), "나머지는 그대로 푼다");
    // 고른 폴더 자체가 이어진 것은 사용자가 고른 자리다
    let r = app.ask(json!({ "op": "extract", "dest": to.join("이어짐"), "files": [[i, "묶음/새 것.csv", 0.0]], "dirs": ["묶음"], "same": "number", "password": null, "zone": false }));
    assert_eq!(r["ok"]["done"], 1, "{r}");
    // 켤 때 저절로 실행되는 폴더는 이어진 이름으로도 고를 수 없다
    let auto = d.join("Start Menu/Programs/Startup");
    std::fs::create_dir_all(&auto).unwrap();
    assert!(link_folder(&auto, &d.join("평범한 이름")));
    let r = app.ask(json!({ "op": "extract", "dest": d.join("평범한 이름"), "files": [[i, "a.csv", 0.0]], "dirs": [], "same": "number", "password": null, "zone": false }));
    assert_eq!(r["error"]["message"], "guarded", "{r}");
    assert!(left(&auto).is_empty());
    close(&app);
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn numbers_do_not_meet_names_in_the_archive() {
    let (app, d) = (App::new(), folder("number"));
    for (n, v) in [("문서.txt", "하나"), ("문서 (2).txt", "둘"), ("DOC.txt", "셋"), ("doc (2).TXT", "넷")] {
        std::fs::write(d.join(n), v).unwrap();
    }
    let z = d.join("x.zip");
    let names = ["문서.txt", "문서 (2).txt", "DOC.txt", "doc (2).TXT"];
    let items: Vec<Value> = names.iter().map(|n| item(n, &d.join(n))).collect();
    assert_eq!(app.ask(json!({ "op": "pack", "out": z, "kind": "zip", "level": "fast", "items": items }))["ok"]["failed"], json!([]));
    let to = d.join("풀기");
    std::fs::create_dir_all(&to).unwrap();
    std::fs::write(to.join("문서.txt"), "있던 것").unwrap();
    std::fs::write(to.join("DOC.txt"), "있던 것").unwrap();
    app.ask(json!({ "op": "open", "parts": [z] }));
    let files: Vec<Value> = names.iter().enumerate().map(|(i, n)| json!([i, n, 0.0])).collect();
    let r = app.ask(json!({ "op": "extract", "dest": to, "files": files, "dirs": [], "same": "number", "password": null, "zone": false }));
    assert_eq!((&r["ok"]["done"], &r["ok"]["failed"], &r["ok"]["renamed"]), (&json!(4), &json!([]), &json!(2)), "{r}");
    let all = |n: &str| std::fs::read_to_string(to.join(n)).unwrap();
    assert_eq!((all("문서.txt"), all("문서 (2).txt"), all("문서 (3).txt")), ("있던 것".into(), "둘".into(), "하나".into()));
    assert_eq!((all("DOC.txt"), all("doc (2).TXT"), all("DOC (3).txt")), ("있던 것".into(), "넷".into(), "셋".into()));
    close(&app);
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn replacing_keeps_the_old_file_when_the_new_one_cannot_be_read() {
    let (app, d) = (App::new(), folder("replace"));
    let z = d.join("과제.zip");
    for (n, v) in [("보고서.txt", "예전 것"), ("새 것.txt", "새 것")] {
        std::fs::write(d.join(n), v).unwrap();
    }
    app.ask(json!({ "op": "pack", "out": z, "kind": "zip", "level": "fast", "items": [item("보고서.txt", &d.join("보고서.txt")), item("표.txt", &d.join("보고서.txt"))] }));
    app.ask(json!({ "op": "open", "parts": [z] }));
    let r = app.ask(json!({ "op": "edit", "items": [item("보고서.txt", &d.join("없어진 것.txt")), item("표.txt", &d.join("새 것.txt"))] }));
    assert_eq!(r["ok"]["failed"], json!([["보고서.txt", "not-found"]]), "{r}");
    let read = |name: &str| {
        let e = app.ask(json!({ "op": "open", "parts": [z] }))["ok"]["entries"].clone();
        let i = e.as_array().unwrap().iter().position(|e| e["name"] == name).unwrap_or_else(|| panic!("{name}이 없어졌다 {e}"));
        app.send(json!({ "op": "read", "i": i, "password": null, "most": 1 << 20 }));
        String::from_utf8(app.wait().1).unwrap()
    };
    assert_eq!(read("보고서.txt"), "예전 것", "바꾸지 못한 것은 있던 것이 남는다");
    assert_eq!(read("표.txt"), "새 것");
    close(&app);
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn never_adds_unlocked_files_to_a_locked_zip() {
    let (app, d) = (App::new(), folder("locked"));
    let z = d.join("과제.zip");
    std::fs::copy(fixture("aes.zip"), &z).unwrap();
    std::fs::write(d.join("비밀.txt"), "비밀").unwrap();
    let n = app.ask(json!({ "op": "open", "parts": [z] }))["ok"]["entries"].as_array().unwrap().len();
    let before = std::fs::read(&z).unwrap();
    let r = app.ask(json!({ "op": "edit", "items": [item("비밀.txt", &d.join("비밀.txt"))], "password": null }));
    assert_eq!(r["error"]["code"], "password", "{r}");
    assert_eq!(std::fs::read(&z).unwrap(), before);
    // 지우기와 이름 바꾸기는 새로 쓰는 내용이 없어 암호 없이 된다
    let r = app.ask(json!({ "op": "edit", "drop": [0], "password": null }));
    assert_eq!(r["ok"]["now"]["entries"].as_array().unwrap().len(), n - 1, "{r}");
    close(&app);
    std::fs::remove_dir_all(d).unwrap();
}

#[test]
fn splitting_keeps_old_parts_until_everything_is_written() {
    let (app, d) = (App::new(), folder("split"));
    let mut seed = 0x9e37_79b9_7f4a_7c15u64;
    let noise: Vec<u8> = (0..250_000).map(|_| { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed as u8 }).collect();
    std::fs::write(d.join("잡음.bin"), noise).unwrap();
    let part = |n: u32| d.join(format!("자료.zip.{n:03}"));
    let ask = json!({ "op": "pack", "out": d.join("자료.zip"), "kind": "zip", "level": "store", "split": 100_000, "items": [item("잡음.bin", &d.join("잡음.bin"))] });
    // 셋째 자리에 폴더가 있어 마지막에 실패한다
    std::fs::write(part(1), "있던 것 1").unwrap();
    std::fs::write(part(2), "있던 것 2").unwrap();
    std::fs::create_dir(part(3)).unwrap();
    assert_eq!(app.ask(ask.clone())["error"]["code"], "disk");
    assert_eq!(left(&d), ["자료.zip.001", "자료.zip.002", "자료.zip.003", "잡음.bin"], "있던 조각이 남고 만들다 만 것은 없다");
    for n in 1..3 {
        assert_eq!(std::fs::read_to_string(part(n)).unwrap(), format!("있던 것 {n}"));
    }
    // 되면 예전 묶음의 남는 조각도 치운다. 남으면 새 묶음에 이어 붙어 열리지 않는다. 떨어져 있는 번호는 다른 것이다
    std::fs::remove_dir(part(3)).unwrap();
    for n in [4, 5, 9] {
        std::fs::write(part(n), "예전 조각").unwrap();
    }
    std::fs::write(part(3), "예전 조각").unwrap();
    let r = app.ask(ask);
    assert_eq!(r["ok"]["parts"].as_array().unwrap().len(), 3, "{r}");
    assert_eq!(left(&d), ["자료.zip.001", "자료.zip.002", "자료.zip.003", "자료.zip.009", "잡음.bin"]);
    assert_eq!(app.ask(json!({ "op": "open", "parts": r["ok"]["parts"] }))["ok"]["entries"].as_array().unwrap().len(), 1);
    assert_eq!(app.ask(json!({ "op": "check", "want": [0], "password": null }))["ok"]["done"], 1);
    close(&app);
    std::fs::remove_dir_all(d).unwrap();
}
