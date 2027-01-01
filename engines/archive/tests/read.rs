//! 형식마다 같은 파일 셋이 같은 내용으로 나오는지, 깨진 파일과 폭탄에서 죽지 않는지.
//! 시험 파일은 tools/archive/make-fixtures.py로 만든다(RAR은 rarfile의 시험 파일).
use openduru_archive::{Archive, Charset, Fail, Kind, Level, Limits, Options, Packer, Sink, Source, When, Why};
use std::io::{Cursor, Read};
use std::path::PathBuf;

fn dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/archive")
}
fn bytes(name: &str) -> Vec<u8> {
    std::fs::read(dir().join(name)).unwrap_or_else(|e| panic!("{name}: {e}"))
}
fn open(names: &[&str], pw: Option<&str>) -> Result<Archive, openduru_archive::Fail> {
    Archive::open(names.iter().map(|n| Source::new(bytes(n))).collect(), names[0], pw, Limits::default())
}
fn put(p: &mut Packer, name: &str, b: &[u8], when: When) {
    p.add(name, Some((&mut &b[..] as &mut dyn Read, b.len() as u64)), when).unwrap();
}
fn packer(kind: Kind, pw: Option<&str>, old_lock: bool) -> Packer {
    Packer::new(Cursor::new(vec![]), Options { kind, password: pw.map(String::from), old_lock, ..Options::default() }).unwrap()
}
fn want() -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("과제 묶음/1반 김하늘.txt", "가나다라마바사 ".repeat(300).into_bytes()),
        ("과제 묶음/붙임1. 계획(안).csv", "이름,점수\n하늘,90\n".into()),
        ("빈 파일.txt", vec![]),
    ]
}
fn all(a: &mut Archive, pw: Option<&str>) -> Vec<(String, Result<Vec<u8>, Why>)> {
    let list: Vec<usize> = (0..a.entries.len()).collect();
    let names: Vec<String> = a.entries.iter().map(|e| e.name.clone()).collect();
    let mut out = vec![];
    a.each(&list, pw, &mut |i, r| { out.push((names[i].clone(), r.map_err(|f| f.why))); true }).unwrap();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

#[test]
fn same_files_in_every_format() {
    for (names, pw, n) in [
        (&["cp949.zip"][..], None, 3), (&["aes.zip"], Some("비밀1234"), 3), (&["oldlock.zip"], Some("pw1234"), 3), (&["lzma.zip"], None, 1),
        (&["plain.7z"], None, 3), (&["locked.7z"], Some("pw1234"), 3), (&["hidden.7z"], Some("pw1234"), 3),
        (&["plain.tar.gz"], None, 3), (&["plain.tar.xz"], None, 3), (&["plain.tbz2"], None, 3),
        (&["plain.lzh"], None, 2), (&["plain.cab"], None, 2),
        (&["plain.alz"], None, 3), (&["split.alz", "split.a00"], None, 3), (&["plain.egg"], None, 3), (&["split.vol1.egg", "split.vol2.egg"], None, 3),
    ] {
        let mut a = open(names, pw).unwrap_or_else(|e| panic!("{names:?}: {e}"));
        let got = all(&mut a, pw);
        let mut need = want();
        need.truncate(n);
        need.sort();
        assert_eq!(got.len(), need.len(), "{names:?}");
        for ((gn, gb), (wn, wb)) in got.iter().zip(&need) {
            assert_eq!(gn, wn, "{names:?}");
            assert!(gb.as_ref().unwrap() == wb, "{names:?} {gn}");
        }
        // 하나씩 꺼내도 같다
        for i in 0..a.entries.len() {
            if a.entries[i].dir || a.entries[i].link { continue; }
            let b = a.read(i, pw).unwrap();
            assert_eq!(b.len() as u64, a.entries[i].size, "{names:?}");
            assert!(b == need.iter().find(|w| w.0 == a.entries[i].name).unwrap().1, "{names:?}");
        }
        let t = &a.entries[0].time;
        assert!(t.is_empty() || t.starts_with("20"), "{names:?} {t}");
    }
}

#[test]
fn passwords_are_told_apart() {
    for (name, pw) in [("aes.zip", "비밀1234"), ("oldlock.zip", "pw1234"), ("locked.7z", "pw1234")] {
        let mut a = open(&[name], None).unwrap();
        assert!(a.entries[0].encrypted, "{name}");
        for i in [0, 1] {
            assert_eq!(a.read(i, None).unwrap_err().why, Why::Password, "{name}");
            let f = a.read(i, Some("아니야")).unwrap_err();
            assert_eq!(f.why, Why::WrongPassword, "{name} {f}");
        }
        assert!(a.read(0, Some(pw)).is_ok(), "{name}");
    }
    // 이름까지 잠근 것은 여는 때부터 암호를 묻는다
    assert_eq!(open(&["hidden.7z"], None).err().unwrap().why, Why::Password);
    let f = open(&["hidden.7z"], Some("아니야")).err().unwrap();
    assert_eq!(f.why, Why::WrongPassword, "{f}");
}

#[test]
fn rar_files() {
    for name in ["rar3-subdirs.rar", "rar5-subdirs.rar", "rar5-solid.rar", "rar5-blake.rar"] {
        let mut a = open(&[name], None).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert!(!a.entries.is_empty());
        for (n, r) in all(&mut a, None) { assert!(r.is_ok(), "{name} {n} {:?}", r.err()); }
    }
    let a = open(&["rar5-symlink-unix.rar"], None).unwrap();
    assert!(a.entries.iter().any(|e| e.link));
    assert_eq!(open(&["unicode.rar"], None).unwrap().entries[0].name, "уииоотивл.txt");
    // 풀지 못하는 것은 까닭을 알린다
    for name in ["rar5-psw.rar", "rar3-comment-psw.rar"] {
        let mut a = open(&[name], None).unwrap();
        let i = a.entries.iter().position(|e| e.encrypted).unwrap();
        let f = a.read(i, Some("password")).unwrap_err();
        assert_eq!((f.why, f.detail.as_str()), (Why::Unsupported, "rar-encrypted"), "{name}");
    }
    assert_eq!(open(&["rar5-hpsw.rar"], None).err().unwrap().detail, "rar-encrypted");
}

#[test]
fn bombs_and_liars_stop() {
    let small = Limits { one: 1 << 20, all: 3 << 19, ..Limits::default() };
    let at = |n: &str, l| Archive::open(vec![Source::new(bytes(n))], n, None, l);
    assert_eq!(at("bomb.zip", small).unwrap().read(0, None).unwrap_err().why, Why::TooBig);
    // 적힌 크기(100바이트)보다 많이 나오는 것
    assert_eq!(open(&["liar.zip"], None).unwrap().read(0, None).unwrap_err().why, Why::Damaged);
    // 하나씩은 작아도 모두 더하면 큰 것
    let mut p = packer(Kind::Zip, None, false);
    for i in 0..5 { put(&mut p, &format!("{i}.bin"), &vec![0; 700_000], When::default()); }
    let mut a = Archive::open(vec![Source::new(p.finish().unwrap().into_inner())], "x.zip", None, small).unwrap();
    let mut seen = vec![];
    a.each(&[0, 1, 2, 3, 4], None, &mut |_, r| { seen.push(r.map(|b| b.len()).map_err(|f| f.why)); true }).unwrap();
    assert_eq!(seen, [Ok(700_000), Ok(700_000), Err(Why::TooBig)]);
    // 겉을 푸는 것만으로 커지는 것
    let gz = { use std::io::Write; let mut e = flate2::write::GzEncoder::new(vec![], flate2::Compression::new(6)); e.write_all(&vec![0; 5 << 20]).unwrap(); e.finish().unwrap() };
    assert_eq!(Archive::open(vec![Source::new(gz)], "a.gz", None, small).err().unwrap().why, Why::TooBig);
}

#[test]
fn missing_volumes() {
    assert_eq!(open(&["split.vol1.egg"], None).err().unwrap().why, Why::Volumes);
    assert_eq!(open(&["split.vol2.egg"], None).err().unwrap().why, Why::Volumes);
    assert!(open(&["split.alz"], None).unwrap().cut);
}

#[test]
fn packs_and_reads_back() {
    for kind in [Kind::Zip, Kind::SevenZ] {
        for (pw, old) in [(None, false), (Some("비밀1234"), false), (Some("pw1234"), true)] {
            let mut p = packer(kind, pw, old);
            let when = When { y: 2026, mo: 3, d: 2, h: 9, mi: 30, s: 10, unix: 1_772_411_410.0 };
            p.add("빈 폴더/", None, when).unwrap();
            for (n, b) in want() { put(&mut p, n, &b, when); }
            let z = p.finish().unwrap().into_inner();
            let mut a = Archive::open(vec![Source::new(z)], "x", pw, Limits::default()).unwrap();
            assert_eq!(a.entries.iter().filter(|e| e.dir).count(), 1, "{kind:?}");
            assert_eq!(a.entries.iter().any(|e| e.encrypted), pw.is_some());
            let file = a.entries.iter().find(|e| !e.dir).unwrap();
            assert_eq!(file.time, if kind == Kind::Zip { "2026-03-02T09:30:10" } else { "2026-03-02T00:30:10Z" });
            let got = all(&mut a, pw);
            let mut need = want();
            need.sort();
            assert!(got.into_iter().map(|(n, r)| (n, r.unwrap())).collect::<Vec<_>>() == need.into_iter().map(|(n, b)| (n.to_string(), b)).collect::<Vec<_>>());
        }
    }
}

/// 잘린 것과 여기저기 깨진 것: 오류는 괜찮고, 죽거나 끝없이 돌거나 한도를 넘으면 안 된다
#[test]
fn damaged_files_never_crash() {
    let small = Limits { one: 4 << 20, all: 8 << 20, entries: 10_000, memory: 64 << 20, hold: 4 << 20, ..Limits::default() };
    let mut seed = 0x2545_f491_4f6c_dd1du64;
    let mut rnd = move || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed };
    let mut files: Vec<_> = std::fs::read_dir(dir()).unwrap().map(|f| f.unwrap().path()).filter(|p| !["txt", "md"].contains(&p.extension().unwrap().to_str().unwrap())).collect();
    files.sort();
    for f in files {
        let (good, name) = (std::fs::read(&f).unwrap(), f.file_name().unwrap().to_string_lossy().into_owned());
        if name == "bomb.zip" { continue; }
        for k in 0..400usize {
            let mut b = good.clone();
            if k % 3 == 0 { b.truncate(rnd() as usize % good.len().max(1)); }
            else { for _ in 0..1 + k % 5 { let i = rnd() as usize % b.len(); b[i] = rnd() as u8; } }
            let r = std::panic::catch_unwind(|| {
                if let Ok(mut a) = Archive::open(vec![Source::new(b.clone())], "x", Some("pw1234"), small) {
                    let list: Vec<usize> = (0..a.entries.len()).collect();
                    let _ = a.each(&list, Some("pw1234"), &mut |_, _| true);
                }
            });
            if r.is_err() {
                let p = std::env::temp_dir().join(format!("crash-{k}-{name}"));
                std::fs::write(&p, &b).unwrap();
                panic!("{name} {k}: {}", p.display());
            }
        }
    }
}

/// 앱이 쓰는 길: 파일에서 바로 읽고, 풀린 것은 조금씩 흘려보낸다
#[test]
fn reads_from_disk_in_pieces() {
    struct Pieces(Vec<(usize, u64, usize)>);
    impl Sink for Pieces {
        fn open(&mut self, i: usize) -> Result<(), Fail> { self.0.push((i, 0, 0)); Ok(()) }
        fn write(&mut self, b: &[u8]) -> std::io::Result<()> { let l = self.0.last_mut().unwrap(); l.1 += b.len() as u64; l.2 = l.2.max(b.len()); Ok(()) }
        fn done(&mut self, i: usize, r: Result<(), Fail>) -> bool { r.unwrap(); assert_eq!(self.0.last().unwrap().0, i); true }
    }
    let at = std::env::temp_dir().join(format!("openduru-arc-{}", std::process::id()));
    let big: Vec<u8> = (0..9_000_000u32).map(|x| (x / 7 % 251) as u8).collect();
    for (kind, threads) in [(Kind::Zip, 1), (Kind::SevenZ, 1), (Kind::SevenZ, 4), (Kind::Tar, 1), (Kind::TarGz, 1)] {
        let mut p = Packer::new(std::fs::File::create(&at).unwrap(), Options { kind, threads, level: Level::Fast, ..Options::default() }).unwrap();
        for (n, b) in [("큰 것/자료.bin", &big[..]), ("작은 것.txt", b"abc")] { p.add(n, Some((&mut &b[..], b.len() as u64)), When::default()).unwrap(); }
        p.finish().unwrap();
        let mut a = Archive::open(vec![Source::file(std::fs::File::open(&at).unwrap()).unwrap()], "x", None, Limits::app(Charset::Auto)).unwrap();
        let mut got = Pieces(vec![]);
        a.each_into(&[0, 1], None, &mut got).unwrap();
        assert_eq!(got.0.iter().map(|x| x.1).collect::<Vec<_>>(), [9_000_000, 3], "{kind:?}");
        assert!(got.0[0].2 <= 1 << 20, "{kind:?}: 한 번에 {}바이트", got.0[0].2);
        assert!(a.read(0, None).unwrap() == big);
    }
    std::fs::remove_file(at).unwrap();
}

/// ZIP 고치기: 풀지 않고 옮기고, 이름을 바꾸고, 더한다. 암호가 걸린 것도 그대로 옮긴다
#[test]
fn edits_zip_without_unpacking() {
    for (name, pw) in [("cp949.zip", None), ("aes.zip", Some("비밀1234")), ("oldlock.zip", Some("pw1234")), ("lzma.zip", None)] {
        let mut a = open(&[name], None).unwrap();
        let mut p = packer(Kind::Zip, None, false);
        for i in 0..a.entries.len() {
            let n = a.entries[i].name.replace("과제 묶음", "새 이름");
            a.copy_into(i, &n, &mut p).unwrap();
        }
        put(&mut p, "더한 것.txt", b"new", When::default());
        let mut b = Archive::open(vec![Source::new(p.finish().unwrap().into_inner())], "x.zip", None, Limits::default()).unwrap();
        assert_eq!(b.entries.len(), a.entries.len() + 1);
        for i in 0..a.entries.len() {
            assert_eq!(b.entries[i].name, a.entries[i].name.replace("과제 묶음", "새 이름"), "{name}");
            assert_eq!(b.entries[i].time, a.entries[i].time, "{name}");
            assert!(b.read(i, pw).unwrap() == a.read(i, pw).unwrap(), "{name}");
        }
        assert_eq!(b.read(a.entries.len(), None).unwrap(), b"new");
    }
    assert_eq!(open(&["plain.7z"], None).unwrap().copy_into(0, "x", &mut packer(Kind::Zip, None, false)).unwrap_err().why, Why::Unsupported);
}

#[test]
fn chosen_charset_reads_names() {
    let at = |c: &str| Archive::open(vec![Source::new(bytes("cp949.zip"))], "x", None, Limits { charset: Charset::from_name(c), ..Limits::default() }).unwrap().entries[0].name.clone();
    assert_eq!(at("ko"), at(""));
    assert_ne!(at("ja"), at(""));
}
