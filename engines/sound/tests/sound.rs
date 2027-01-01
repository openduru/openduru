//! 읽기와 만들기. 시험 소리는 tools/sound/make-fixtures.sh가 계산으로 만든 것이다
use openduru_sound::mix::{Mix, Resample};
use openduru_sound::read::{Bytes, Clip, Reader};
use std::f64::consts::PI;
use std::sync::Arc;

fn file(n: &str) -> Vec<u8> { std::fs::read(format!("{}/../../tests/fixtures/sound/{n}", env!("CARGO_MANIFEST_DIR"))).unwrap() }
fn clip(d: Vec<u8>) -> Clip { let mut c = Clip::open(d).unwrap(); while c.read(50) < 1.0 {} c }
fn wav(rate: u32, ch: u16, pcm: &[i16]) -> Vec<u8> {
    let mut h = Vec::new();
    let n = pcm.len() as u32 * 2;
    h.extend(b"RIFF"); h.extend((n + 36).to_le_bytes()); h.extend(b"WAVEfmt "); h.extend(16u32.to_le_bytes()); h.extend(1u16.to_le_bytes()); h.extend(ch.to_le_bytes());
    h.extend(rate.to_le_bytes()); h.extend((rate * u32::from(ch) * 2).to_le_bytes()); h.extend((ch * 2).to_le_bytes()); h.extend(16u16.to_le_bytes()); h.extend(b"data"); h.extend(n.to_le_bytes());
    for v in pcm { h.extend(v.to_le_bytes()); }
    h
}
fn tone(rate: u32, hz: f64, sec: f64, amp: f64) -> Vec<i16> { (0..(sec * f64::from(rate)) as usize).map(|i| ((2.0 * PI * hz * i as f64 / f64::from(rate)).sin() * amp * 32767.0).round() as i16).collect() }
fn all(m: &mut Mix) -> Vec<u8> { let mut o = Vec::new(); while let Some(b) = m.step() { o.extend(b); } let h = m.head(); o[..h.len()].copy_from_slice(&h); o }
fn raw(m: &mut Mix) -> Vec<f32> { all(m).chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect() }
fn pcm(d: &[u8]) -> Vec<i16> { d[44..].chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect() }
/// 0을 위로 지나는 수로 잰 높이
fn hz(v: &[f32], rate: u32) -> f64 { v.windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count() as f64 / (v.len() as f64 / f64::from(rate)) }

#[test]
fn opens_common_formats() {
    for (n, codec) in [("두줄.wav", "pcm_s16le"), ("두줄.mp3", "mp3"), ("두줄.ogg", "vorbis"), ("두줄.flac", "flac"), ("영상.mp4", "aac")] {
        let c = clip(file(n));
        assert_eq!((c.rate, c.channels, c.codec), (44100, 2, codec), "{n}");
        let s = c.frames as f64 / 44100.0;
        assert!((s - 2.0).abs() < 0.06, "{n} {s}");
        assert!((95..=112).contains(&c.peaks[100]), "{n} {}", c.peaks[100]);
        assert!((c.peaks.len() as f64 - s * 100.0).abs() <= 1.0);
        assert!((-11.5..-9.5).contains(&c.loud.unwrap()), "{n} {:?}", c.loud);
        let v = raw(&mut one(&c, 0.5, 1.5, 0.0));
        let (l, r): (Vec<f32>, Vec<f32>) = v.chunks_exact(2).map(|f| (f[0], f[1])).unzip();
        assert!((hz(&l, 44100) - 440.0).abs() < 2.0 && (hz(&r, 44100) - 660.0).abs() < 2.0, "{n}");
    }
    assert_eq!(Clip::open(file("두줄.opus")).err(), Some("codec"));
    assert_eq!(Clip::open(b"hello, this is not a sound file at all".repeat(40)).err(), Some("unknown"));
}
fn one(c: &Clip, a: f64, b: f64, gain: f64) -> Mix { let mut m = Mix::new(c.rate, c.channels, 1, 0.0); m.add(c, a, b, gain, 0.0, 0.0); m }

#[test]
fn cutting_a_wav_changes_nothing() {
    let v = tone(44100, 441.0, 3.0, 0.9);
    let c = clip(wav(44100, 1, &v));
    assert_eq!(c.frames, v.len() as u64);
    let mut m = Mix::new(44100, 1, 0, 0.0);
    m.add(&c, 0.5, 1.25, 0.0, 0.0, 0.0); m.add(&c, 2.0, 2.5, 0.0, 0.0, 0.0);
    let total = m.total();
    let out = all(&mut m);
    assert_eq!(u32::from_le_bytes(out[40..44].try_into().unwrap()) as usize, out.len() - 44);
    let want: Vec<i16> = v[22050..55125].iter().chain(&v[88200..110250]).copied().collect();
    assert_eq!(total as usize, want.len());
    assert!(pcm(&out) == want);
}

#[test]
fn jumping_ahead_lands_on_the_same_sound() {
    for n in ["오르는소리.m4a", "오르는소리.mp3"] {
        let d = file(n);
        let c = clip(d.clone());
        let mut r = Reader::open(&Bytes(Arc::new(d))).unwrap();
        let (mut whole, mut b) = (Vec::new(), Vec::new());
        while r.next(&mut b).is_some() { whole.extend_from_slice(&b); }
        let v = raw(&mut one(&c, 9.0, 9.5, 0.0));
        let from = 9 * c.rate as usize * c.channels;
        let far = v.iter().zip(&whole[from..]).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert_eq!(v.len(), c.rate as usize / 2 * c.channels);
        assert!(far < 0.002, "{n} {far}");
    }
}

#[test]
fn changes_the_rate_cleanly() {
    for (a, b) in [(44100u32, 48000u32), (48000, 44100), (16000, 44100), (22050, 44100), (96000, 48000)] {
        let v: Vec<f32> = (0..a).map(|i| (2.0 * PI * 1000.0 * f64::from(i) / f64::from(a)).sin() as f32 * 0.5).collect();
        let (mut r, mut o) = (Resample::new(a, b, 1), Vec::new());
        for part in v.chunks(1153) { r.push(part, &mut o); }
        r.end(&mut o);
        assert_eq!(o.len(), b as usize, "{a} {b}");
        let bad = o.iter().enumerate().skip(2000).take(b as usize - 4000).map(|(i, x)| (f64::from(*x) - 0.5 * (2.0 * PI * 1000.0 * i as f64 / f64::from(b)).sin()).abs()).fold(0.0, f64::max);
        assert!(bad < 0.001, "{a}→{b} {bad}");
    }
    // 새 빠르기로 담을 수 없는 높은 소리는 남지 않는다
    let v: Vec<f32> = (0..96000).map(|i| (2.0 * PI * 30000.0 * f64::from(i) / 96000.0).sin() as f32).collect();
    let (mut r, mut o) = (Resample::new(96000, 44100, 1), Vec::new());
    r.push(&v, &mut o); r.end(&mut o);
    assert!(o[2000..40000].iter().all(|x| x.abs() < 0.001));
}

#[test]
fn joins_with_rests_and_overlaps() {
    let (a, b) = (clip(wav(44100, 1, &tone(44100, 300.0, 2.0, 0.5))), clip(wav(22050, 1, &tone(22050, 600.0, 2.0, 0.5))));
    for (gap, sec) in [(0.0, 4.0), (1.0, 5.0), (-0.5, 3.5), (-5.0, 3.0)] {
        let mut m = Mix::new(44100, 1, 1, gap);
        m.add(&a, 0.0, 9.0, 0.0, 0.0, 0.0); m.add(&b, 0.0, 9.0, 0.0, 0.0, 0.0);
        let total = m.total();
        let v = raw(&mut m);
        assert_eq!(v.len() as u64, total, "{gap}");
        assert_eq!(v.len(), (sec * 44100.0) as usize, "{gap}");
        let n = v.len();
        assert!((hz(&v[2000..40000], 44100) - 300.0).abs() < 5.0 && (hz(&v[n - 40000..n - 2000], 44100) - 600.0).abs() < 5.0);
        if gap == 1.0 { assert!(v[88300..132000].iter().all(|x| *x == 0.0)); }
        if gap == -0.5 { let mid: f32 = v[70000..85000].iter().map(|x| x * x).sum::<f32>() / 15000.0; assert!((mid.sqrt() - 0.354).abs() < 0.03, "겹치는 동안 크기가 고르다 {}", mid.sqrt()); }
        // 가운데부터 들어도 같은 소리
        let mut m = Mix::new(44100, 1, 1, gap);
        m.add(&a, 0.0, 9.0, 0.0, 0.0, 0.0); m.add(&b, 0.0, 9.0, 0.0, 0.0, 0.0);
        m.start(sec - 0.5);
        let w = raw(&mut m);
        assert_eq!(w.len(), 22050);
        assert!(w[3000..20000].iter().zip(&v[n - 22050 + 3000..]).all(|(x, y)| (x - y).abs() < 0.01), "{gap}");
    }
}

#[test]
fn fades_and_loudness() {
    let c = clip(wav(44100, 2, &tone(44100, 500.0, 4.0, 0.1).iter().flat_map(|v| [*v, *v]).collect::<Vec<_>>()));
    let mut m = Mix::new(44100, 2, 1, 0.0);
    m.add(&c, 0.0, 4.0, 0.0, 1.0, 2.0);
    let v = raw(&mut m);
    let top = |a: f64, b: f64| v[(a * 88200.0) as usize..(b * 88200.0) as usize].iter().fold(0.0f32, |t, x| t.max(x.abs()));
    assert!(top(0.0, 0.05) < 0.002 && top(1.0, 1.9) > 0.099);
    let steps: Vec<f32> = (0..8).map(|i| top(2.0 + 0.25 * f64::from(i), 2.25 + 0.25 * f64::from(i))).collect();
    assert!(steps.windows(2).all(|w| w[1] < w[0]) && steps[7] < 0.01, "{steps:?}");
    assert!(v[v.len() - 2..].iter().all(|x| x.abs() < 1e-5));
    // 한 줄이든 두 줄이든 같은 소리는 같은 크기로 잰다
    let mono = clip(wav(44100, 1, &tone(44100, 500.0, 4.0, 0.1)));
    assert!((mono.loud.unwrap() - c.loud.unwrap()).abs() < 0.1);
    // 크게 키워도 찢어지지 않는다
    let v = raw(&mut one(&c, 0.0, 4.0, 26.0));
    assert_eq!(v.len(), 4 * 88200);
    assert!(v.iter().all(|x| x.abs() <= 0.97));
    assert!(v[88200..88200 + 2000].iter().fold(0.0f32, |t, x| t.max(x.abs())) > 0.9);
}

#[test]
fn makes_an_mp3_of_the_same_length() {
    for (rate, kbps) in [(44100, 192), (48000, 128), (22050, 64)] {
        let c = clip(wav(rate, 2, &tone(rate, 440.0, 3.0, 0.5).iter().flat_map(|v| [*v, *v / 2]).collect::<Vec<_>>()));
        let mut m = Mix::new(rate, 2, kbps, 0.0);
        m.add(&c, 0.0, 3.0, 0.0, 0.0, 0.0);
        let d = all(&mut m);
        assert!((d.len() as f64 * 8.0 / 3.0 / 1000.0 - f64::from(kbps)).abs() < f64::from(kbps) * 0.1, "{} {kbps}", d.len());
        let back = clip(d);
        assert_eq!((back.codec, back.rate, back.channels, back.frames), ("mp3", rate, 2, u64::from(rate) * 3));
        let v = raw(&mut one(&back, 0.0, 3.0, 0.0));
        let bad = v.chunks_exact(2).enumerate().skip(4000).take(rate as usize * 2).map(|(i, f)| (f64::from(f[0]) - 0.5 * (2.0 * PI * 440.0 * i as f64 / f64::from(rate)).sin()).abs()).fold(0.0, f64::max);
        assert!(bad < 0.03, "{rate} {bad}");
    }
}

#[test]
fn damaged_files_do_not_break_it() {
    for n in ["두줄.mp3", "두줄.ogg", "두줄.flac", "두줄.wav", "영상.mp4", "오르는소리.m4a"] {
        let d = file(n);
        let mut seed = 7u32;
        for round in 0..60usize {
            let mut b = d[..d.len() * (round % 10 + 1) / 10].to_vec();
            for _ in 0..round { seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12345); let at = (seed >> 8) as usize % b.len(); b[at] ^= (seed >> 24) as u8; }
            if let Ok(mut c) = Clip::open(b) {
                for _ in 0..3000 { if c.read(20) >= 1.0 { break; } }
                let mut m = Mix::new(44100, 2, 1, 0.0);
                m.add(&c, 0.2, 1.0, 3.0, 0.1, 0.1);
                let want = m.total() as usize * 2;
                assert_eq!(raw(&mut m).len(), want, "{n} {round}");
            }
        }
    }
}

/// 하나를 만들어 MP3로. bare: 맨 앞의 길이 머리글(Info) 묶음을 뺀다
fn mp3(c: &Clip, sec: f64, kbps: u32, bare: bool) -> Vec<u8> {
    let mut m = Mix::new(c.rate, c.channels, kbps, 0.0);
    m.add(c, 0.0, sec, 0.0, 0.0, 0.0);
    let d = all(&mut m);
    let at = if bare { (4..d.len()).find(|&i| d[i] == 0xff && d[i + 1] == d[1] && d[i + 2] & 0xf0 == d[2] & 0xf0 && d[i + 2] & 0x0c == d[2] & 0x0c).unwrap() } else { 0 };
    d[at..].to_vec()
}

#[test]
fn mp3_without_a_length_tag_is_read_to_the_end() {
    // 앞은 높은 음질, 뒤는 낮은 음질이라 앞만 보고 어림한 길이가 실제보다 짧다
    let c = clip(wav(44100, 1, &tone(44100, 440.0, 20.0, 0.5)));
    let mut d = mp3(&c, 2.0, 256, true);
    d.extend(mp3(&c, 20.0, 64, true));
    let r = clip(d);
    let s = r.frames as f64 / 44100.0;
    assert!((s - 22.0).abs() < 0.3, "{s}");
    assert_eq!((r.missing, r.broken), (0.0, false));
    // 다 만든 MP3 둘을 그대로 이어 붙인 것도 뒤엣것까지 읽는다
    let mut d = mp3(&c, 3.0, 128, false);
    d.extend(mp3(&c, 5.0, 128, false));
    let r = clip(d);
    let s = r.frames as f64 / 44100.0;
    assert!((s - 8.0).abs() < 0.3, "{s}");
}

#[test]
fn says_how_much_could_not_be_read() {
    for n in ["두줄.wav", "두줄.mp3", "두줄.ogg", "두줄.flac", "영상.mp4", "오르는소리.m4a", "오르는소리.mp3"] {
        let c = clip(file(n));
        assert!(c.missing < 0.05 && !c.broken, "멀쩡한 {n}: {}", c.missing);
    }
    // 뒤가 잘린 파일
    for n in ["두줄.wav", "두줄.mp3", "두줄.flac", "오르는소리.mp3"] {
        let d = file(n);
        let (whole, c) = (clip(d.clone()).frames as f64, clip(d[..d.len() * 6 / 10].to_vec()));
        let short = (whole - c.frames as f64) / f64::from(c.rate);
        assert!(short > 0.5 && (c.missing - short).abs() < 0.1, "{n}: {} {short}", c.missing);
    }
    // 가운데가 지워진 파일: 길이는 그대로이고 그만큼 조용하다. 뒤를 버리지 않는다
    let mut d = file("오르는소리.m4a");
    let (a, b) = (d.len() * 4 / 10, d.len() / 2);
    d[a..b].fill(0);
    let c = clip(d);
    assert!((c.frames as f64 / f64::from(c.rate) - 12.0).abs() < 0.1);
    assert!((0.8..2.0).contains(&c.missing), "{}", c.missing);
    // 길이를 비워 둔 채 끝난 녹음(WAV)은 모자란다고 하지 않는다
    let mut d = wav(44100, 1, &tone(44100, 440.0, 2.0, 0.5));
    d[4..8].fill(255); d[40..44].fill(255);
    let c = clip(d);
    assert!(c.frames == 88200 && c.missing == 0.0, "{} {}", c.frames, c.missing);
}
