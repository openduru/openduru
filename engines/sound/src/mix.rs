//! 자르고 이어서 새 소리로: 빠르기 맞추기, 커지고 작아지기, 겹쳐 잇기, 크기 맞추기, WAV·MP3로 적기
use std::collections::VecDeque;
use std::f64::consts::PI;

use rusty_mp3::{Mp3Encoder, Mp3EncoderConfig};

use crate::read::{Bytes, Clip, Reader};

/// 1초에 읽는 수(rate)를 바꾼다. 창을 씌운 싱크 함수로 잡음 없이
pub struct Resample {
    ch: usize,
    up: u64,
    down: u64,
    half: i64,
    table: Vec<f32>,
    /// 아직 쓰는 앞쪽 소리와 그 첫 자리
    had: Vec<f32>,
    from: i64,
    out: u64,
    got: i64,
}
impl Resample {
    pub fn new(from: u32, to: u32, ch: usize) -> Resample {
        let g = gcd(u64::from(from), u64::from(to));
        let (up, down) = (u64::from(to) / g, u64::from(from) / g);
        // 낮출 때는 새 빠르기로 담을 수 없는 높은 소리를 먼저 걷어 낸다
        let cut = if up < down { up as f64 / down as f64 } else { 1.0 } * 0.94;
        let half = (32.0 / cut).ceil() as i64;
        let steps = up.min(1024) as usize;
        let mut table = Vec::with_capacity(steps * 2 * half as usize);
        for s in 0..steps {
            let at = s as f64 / steps as f64;
            let row: Vec<f64> = (0..2 * half).map(|i| {
                let x = (i - half + 1) as f64 - at;
                let w = x / half as f64;
                let w = if w.abs() >= 1.0 { 0.0 } else { 0.42 + 0.5 * (PI * w).cos() + 0.08 * (2.0 * PI * w).cos() };
                (if x.abs() < 1e-9 { cut } else { (PI * x * cut).sin() / (PI * x) }) * w
            }).collect();
            let sum: f64 = row.iter().sum();
            table.extend(row.iter().map(|v| (v / sum) as f32));
        }
        Resample { ch, up, down, half, table, had: vec![0.0; half as usize * ch], from: -half, out: 0, got: 0 }
    }
    pub fn push(&mut self, pcm: &[f32], out: &mut Vec<f32>) {
        self.had.extend_from_slice(pcm);
        self.got += (pcm.len() / self.ch) as i64;
        self.run(self.got, out);
    }
    /// 끝: 뒤에 조용함을 덧대고 total개가 될 때까지 낸다
    pub fn end(&mut self, out: &mut Vec<f32>) {
        let quiet = vec![0.0; (self.half as usize + 1) * self.ch];
        self.had.extend_from_slice(&quiet);
        let (end, want) = (self.got, (self.got as u64 * self.up).div_ceil(self.down));
        self.run(end + self.half, out);
        let over = self.out.saturating_sub(want) as usize * self.ch;
        out.truncate(out.len().saturating_sub(over));
    }
    fn run(&mut self, have: i64, out: &mut Vec<f32>) {
        let (n, steps) = (2 * self.half as usize, self.up.min(1024));
        loop {
            let whole = self.out * self.down;
            let (at, part) = ((whole / self.up) as i64, whole % self.up);
            if at + self.half >= have { break; }
            let row = &self.table[(part * steps / self.up) as usize * n..][..n];
            let first = (at - self.half + 1 - self.from) as usize * self.ch;
            for c in 0..self.ch {
                out.push(row.iter().zip(self.had[first + c..].iter().step_by(self.ch)).map(|(k, v)| k * v).sum());
            }
            self.out += 1;
        }
        // 지난 소리는 버린다
        let keep = ((self.out * self.down / self.up) as i64 - self.half + 1 - self.from).max(0) as usize * self.ch;
        if keep > 1 << 14 { self.had.drain(..keep.min(self.had.len())); self.from += (keep / self.ch) as i64; }
    }
}
fn gcd(a: u64, b: u64) -> u64 { if b == 0 { a } else { gcd(b, a % b) } }

/// 크게 키운 소리가 찢어지지 않게, 넘칠 곳을 5ms 앞서 살며시 누른다
struct Limiter { ch: usize, hold: VecDeque<f32>, tops: VecDeque<(u64, f32)>, look: usize, gain: f32, back: f32, down: f32, seen: u64 }
const CEIL: f32 = 0.95;
impl Limiter {
    fn new(rate: u32, ch: usize) -> Limiter {
        let look = (rate / 200).max(8) as usize;
        Limiter { ch, hold: VecDeque::new(), tops: VecDeque::new(), look, gain: 1.0, back: 1.0 - (-1.0 / (0.12 * rate as f32)).exp(), down: 1.0 - (-5.0 / look as f32).exp(), seen: 0 }
    }
    fn run(&mut self, pcm: &mut Vec<f32>, last: bool) {
        let mut out = Vec::with_capacity(pcm.len());
        for f in pcm.chunks_exact(self.ch) {
            let top = f.iter().fold(0.0f32, |t, v| t.max(v.abs()));
            while self.tops.back().is_some_and(|b| b.1 <= top) { self.tops.pop_back(); }
            self.tops.push_back((self.seen, top));
            self.hold.extend(f);
            self.seen += 1;
            if self.hold.len() > self.look * self.ch { self.one(&mut out); }
        }
        if last { while !self.hold.is_empty() { self.one(&mut out); } }
        *pcm = out;
    }
    fn one(&mut self, out: &mut Vec<f32>) {
        let want = self.tops.front().map_or(1.0, |t| if t.1 > CEIL { CEIL / t.1 } else { 1.0 });
        self.gain += (want - self.gain) * if want < self.gain { self.down } else { self.back };
        for _ in 0..self.ch { if let Some(v) = self.hold.pop_front() { out.push((v * self.gain).clamp(-CEIL * 1.02, CEIL * 1.02)); } }
        let gone = self.seen - (self.hold.len() / self.ch) as u64;
        while self.tops.front().is_some_and(|t| t.0 < gone) { self.tops.pop_front(); }
    }
}

struct Piece { data: Bytes, rate: u32, ch: usize, from: u64, to: u64, gain: f32, fade_in: f64, fade_out: f64 }
struct Playing { reader: Reader, tune: Option<Resample>, at: u64, end: u64, made: u64, total: u64, skip: u64 }

pub enum Out { Wav, Mp3(Box<Mp3Encoder>), Raw }

pub struct Mix {
    rate: u32,
    ch: usize,
    pieces: Vec<Piece>,
    /// 조각 사이: 양수면 쉬는 시간, 음수면 겹치는 시간(초)
    gap: f64,
    out: Out,
    now: usize,
    play: Option<Playing>,
    /// 다음 조각과 겹칠 뒤쪽
    tail: Vec<f32>,
    rest: u64,
    limit: Option<Limiter>,
    done: u64,
    wrote: u64,
    ended: bool,
    buf: Vec<f32>,
}

impl Mix {
    /// kbps 0: WAV · 1: 듣기(f32 그대로) · 나머지: MP3
    pub fn new(rate: u32, ch: usize, kbps: u32, gap: f64) -> Mix {
        let out = match kbps { 0 => Out::Wav, 1 => Out::Raw, k => Out::Mp3(Box::new(Mp3Encoder::new(Mp3EncoderConfig { bitrate_kbps: k, vbr_quality: None }))) };
        Mix { rate, ch, pieces: Vec::new(), gap, out, now: 0, play: None, tail: Vec::new(), rest: 0, limit: None, done: 0, wrote: 0, ended: false, buf: Vec::new() }
    }
    pub fn add(&mut self, c: &Clip, from: f64, to: f64, gain: f64, fade_in: f64, fade_out: f64) {
        let f = |t: f64| ((t.max(0.0) * f64::from(c.rate)).round() as u64).min(c.frames);
        let (from, to) = (f(from), f(to));
        if to <= from { return; }
        // 크기를 바꾸지 않고 겹치지도 않으면 소리를 하나도 건드리지 않는다
        if gain > 0.01 || self.gap < 0.0 { self.limit.get_or_insert_with(|| Limiter::new(self.rate, self.ch)); }
        self.pieces.push(Piece { data: c.data.clone(), rate: c.rate, ch: c.channels, from, to, gain: 10f64.powf(gain / 20.0) as f32, fade_in: fade_in.max(0.0), fade_out: fade_out.max(0.0) });
    }
    fn len(&self, i: usize) -> u64 { let p = &self.pieces[i]; ((p.to - p.from) * u64::from(self.rate)).div_ceil(u64::from(p.rate)) }
    /// i번째 조각이 다음 조각과 겹치는 길이. 짧은 조각은 반까지만
    fn lap(&self, i: usize) -> u64 {
        if self.gap >= 0.0 || i + 1 >= self.pieces.len() { return 0; }
        ((-self.gap * f64::from(self.rate)) as u64).min(self.len(i) / 2).min(self.len(i + 1) / 2)
    }
    fn quiet(&self) -> u64 { (self.gap.max(0.0) * f64::from(self.rate)).round() as u64 }
    pub fn total(&self) -> u64 {
        (0..self.pieces.len()).map(|i| self.len(i) - self.lap(i) + if i > 0 { self.quiet() } else { 0 }).sum()
    }
    /// 가운데부터 듣기: t초 자리의 조각에서 시작한다
    pub fn start(&mut self, t: f64) {
        let mut left = (t.max(0.0) * f64::from(self.rate)).round() as u64;
        for i in 0..self.pieces.len() {
            let own = self.len(i) - self.lap(i);
            if left < own { self.now = i; self.open(left); return; }
            left -= own;
            if i + 1 < self.pieces.len() { if left < self.quiet() { (self.now, self.rest) = (i + 1, self.quiet() - left); return; } left -= self.quiet(); }
        }
        self.now = self.pieces.len();
    }
    fn open(&mut self, skip: u64) {
        let (p, total) = (&self.pieces[self.now], self.len(self.now));
        let from = (p.from + skip * u64::from(p.rate) / u64::from(self.rate)).min(p.to);
        let Ok(mut reader) = Reader::open(&p.data) else { self.now += 1; return };
        reader.near(from);
        let tune = (p.rate != self.rate).then(|| Resample::new(p.rate, self.rate, self.ch));
        self.play = Some(Playing { reader, tune, at: from, end: p.to, made: skip, total, skip: 0 });
    }
    pub fn progress(&self) -> f64 { let t = self.total(); if t == 0 { 1.0 } else { (self.done as f64 / t as f64).min(1.0) } }
    /// 조금 만들어 준다. 끝나면 None
    pub fn step(&mut self) -> Option<Vec<u8>> {
        if self.ended { return None; }
        let mut pcm = Vec::new();
        // 0.2초쯤 모일 때까지
        while pcm.len() < self.rate as usize / 5 * self.ch {
            if self.rest > 0 {
                let n = self.rest.min(u64::from(self.rate) / 5);
                pcm.resize(pcm.len() + n as usize * self.ch, 0.0);
                self.rest -= n;
                continue;
            }
            if self.play.is_none() {
                if self.now >= self.pieces.len() { self.ended = true; break; }
                self.open(0);
                continue;
            }
            self.more(&mut pcm);
        }
        self.done += (pcm.len() / self.ch) as u64;
        if let Some(l) = self.limit.as_mut() { l.run(&mut pcm, self.ended); }
        Some(self.write(&pcm))
    }
    fn more(&mut self, pcm: &mut Vec<f32>) {
        let Some(pl) = self.play.as_mut() else { return };
        let p = &self.pieces[self.now];
        let mut fresh = Vec::new();
        let got = if pl.at < pl.end { pl.reader.next(&mut self.buf) } else { None };
        let mut over = false;
        if let Some(first) = got {
            let n = (self.buf.len() / p.ch) as u64;
            // 이미 지난 앞쪽을 버리고 끝을 넘는 뒤를 자른다. 빈 곳이 있으면 조용히 채운다
            let (a, b) = (pl.at.max(first).min(first + n), pl.end.min(first + n));
            if first > pl.at && pl.skip == 0 { pl.skip = (first - pl.at).min(u64::from(p.rate)); }
            if b > a {
                let cut = &self.buf[((a - first) as usize * p.ch)..((b - first) as usize * p.ch)];
                let mut same = vec![0.0; pl.skip as usize * self.ch];
                pl.skip = 0;
                if p.ch == self.ch { same.extend_from_slice(cut); } else if self.ch == 2 { for v in cut { same.push(*v); same.push(*v); } } else { for f in cut.chunks_exact(p.ch) { same.push(f.iter().sum::<f32>() / p.ch as f32); } }
                match pl.tune.as_mut() { Some(t) => t.push(&same, &mut fresh), None => fresh = same }
                pl.at = b;
            }
        } else {
            over = true;
            if let Some(t) = pl.tune.as_mut() { t.end(&mut fresh); }
            // 읽힌 것이 모자라면(깨진 파일) 조용히 채워 길이를 지킨다
            let have = pl.made + (fresh.len() / self.ch) as u64;
            if have < pl.total { fresh.resize(fresh.len() + (pl.total - have) as usize * self.ch, 0.0); }
        }
        let room = (pl.total - pl.made) as usize * self.ch;
        fresh.truncate(room);
        // 커지고 작아지기
        let (rate, total) = (f64::from(self.rate), pl.total as f64);
        let (fi, fo) = ((p.fade_in * rate).min(total), (p.fade_out * rate).min(total));
        for (i, f) in fresh.chunks_exact_mut(self.ch).enumerate() {
            let at = (pl.made + i as u64) as f64;
            let mut g = p.gain;
            if at < fi { g *= curve(at / fi); }
            if total - at <= fo { g *= curve((total - at - 1.0) / fo); }
            if g != 1.0 { for v in f { *v *= g; } }
        }
        let start = pl.made;
        pl.made += (fresh.len() / self.ch) as u64;
        // 앞 조각의 꼬리와 겹친다
        let before = if self.now > 0 { self.lap(self.now - 1) } else { 0 };
        let after = self.lap(self.now);
        let pl = self.play.as_ref().unwrap();
        let (end, made) = (pl.total - after, pl.made);
        for (i, f) in fresh.chunks_exact_mut(self.ch).enumerate() {
            let at = start + i as u64;
            if at < before && !self.tail.is_empty() {
                let g = (at as f64 / before as f64 * PI / 2.0).sin() as f32;
                let t = at as usize * self.ch;
                for (c, v) in f.iter_mut().enumerate() { *v = *v * g + self.tail.get(t + c).copied().unwrap_or(0.0); }
            }
        }
        if start < before && made >= before { self.tail.clear(); }
        if after > 0 && made > end {
            let n = fresh.len() - (made - end.max(start)) as usize * self.ch;
            let mut late = fresh.split_off(n);
            for (i, f) in late.chunks_exact_mut(self.ch).enumerate() {
                let g = ((end.max(start) - end + i as u64) as f64 / after as f64 * PI / 2.0).cos() as f32;
                for v in f { *v *= g; }
            }
            self.tail.extend(late);
        }
        pcm.append(&mut fresh);
        if over || made >= pl.total {
            self.play = None;
            self.now += 1;
            if self.now < self.pieces.len() { self.rest = self.quiet(); }
        }
    }
    fn write(&mut self, pcm: &[f32]) -> Vec<u8> {
        let mut out = Vec::new();
        match &mut self.out {
            Out::Raw => for v in pcm { out.extend_from_slice(&v.to_le_bytes()); },
            Out::Wav => {
                if self.wrote == 0 { out.extend_from_slice(&wav_head(self.rate, self.ch, 0)); }
                for v in pcm { out.extend_from_slice(&((v * 32768.0).round().clamp(-32768.0, 32767.0) as i16).to_le_bytes()); }
            }
            Out::Mp3(e) => {
                let _ = e.push_pcm_f32(pcm, self.ch as u16, self.rate);
                if self.ended { e.finish(); }
                while let Ok(p) = e.next_packet() { out.extend_from_slice(&p); }
            }
        }
        self.wrote += out.len() as u64;
        out
    }
    /// 다 만든 뒤 맨 앞에 덮어쓸 것(길이를 이제야 안다)
    pub fn head(&self) -> Vec<u8> {
        match &self.out {
            Out::Wav => wav_head(self.rate, self.ch, self.wrote.saturating_sub(44)),
            Out::Mp3(e) => e.lame_tag_frame().map(<[u8]>::to_vec).unwrap_or_default(),
            Out::Raw => Vec::new(),
        }
    }
}
/// 귀에는 소리 크기가 곱으로 들린다. 고르게 줄어드는 느낌이 나는 곡선
fn curve(t: f64) -> f32 { let t = t.clamp(0.0, 1.0); (t * t * (3.0 - 2.0 * t)).powf(1.2) as f32 }

fn wav_head(rate: u32, ch: usize, bytes: u64) -> Vec<u8> {
    let n = bytes.min(u64::from(u32::MAX) - 36) as u32;
    let mut h = Vec::with_capacity(44);
    h.extend_from_slice(b"RIFF"); h.extend_from_slice(&(n + 36).to_le_bytes()); h.extend_from_slice(b"WAVEfmt ");
    h.extend_from_slice(&16u32.to_le_bytes()); h.extend_from_slice(&1u16.to_le_bytes()); h.extend_from_slice(&(ch as u16).to_le_bytes());
    h.extend_from_slice(&rate.to_le_bytes()); h.extend_from_slice(&(rate * ch as u32 * 2).to_le_bytes());
    h.extend_from_slice(&(ch as u16 * 2).to_le_bytes()); h.extend_from_slice(&16u16.to_le_bytes());
    h.extend_from_slice(b"data"); h.extend_from_slice(&n.to_le_bytes());
    h
}
