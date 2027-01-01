//! 소리 파일 읽기: 무엇이든 1초에 rate번, 한두 줄(왼쪽·오른쪽)의 f32로
use std::io::Cursor;
use std::sync::Arc;

use symphonia::core::codecs::audio::AudioDecoder;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatReader, SeekMode, SeekTo, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::packet::Packet;
use symphonia::core::units::{Time, TimeBase};

/// 파일의 바이트. 여러 곳이 베끼지 않고 함께 본다
#[derive(Clone)]
pub struct Bytes(pub Arc<Vec<u8>>);
impl AsRef<[u8]> for Bytes {
    fn as_ref(&self) -> &[u8] {
        &self.0
    }
}

pub struct Reader {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn AudioDecoder>,
    track: u32,
    base: Option<TimeBase>,
    /// 첫 소리의 시각(대개 0)
    zero: i64,
    pub rate: u32,
    pub channels: usize,
    pub codec: &'static str,
    /// 파일이 스스로 적어 둔 길이(초). 없을 수 있다
    pub said: Option<f64>,
    wide: Vec<f32>,
    /// 다음에 나올 소리의 자리
    at: u64,
    /// 자리를 옮긴 뒤 첫 묶음의 시각으로 at을 다시 맞춘다
    lost: bool,
    /// 적어 둔 길이를 믿을 수 있는지. 어림한 길이(머리글이 없는 MP3 등)로는 모자란다고 말할 수 없다
    sure: bool,
    /// 풀지 못해 조용히 둔 소리의 수
    pub silent: u64,
    /// 묶음에 적힌 시각이 건너뛴 길이(초)와, 지금까지 벌어진 만큼
    gap: f64,
    drift: f64,
    /// 다 읽기 전에 오류로 멈췄는지
    pub broken: bool,
}

/// 여는 데 실패한 까닭: unknown 모르는 형식 · codec 형식은 알지만 풀 수 없음 · empty 소리가 없음
pub type Fail = &'static str;

impl Reader {
    pub fn open(data: &Bytes) -> Result<Reader, Fail> {
        let stream = MediaSourceStream::new(Box::new(Cursor::new(data.clone())), Default::default());
        let mut format = symphonia::default::get_probe().probe(&Hint::new(), stream, Default::default(), Default::default()).map_err(|_| "unknown")?;
        let track = format.default_track(TrackType::Audio).ok_or("empty")?;
        let (id, base, zero) = (track.id, track.time_base, track.start_ts.get());
        let params = track.codec_params.as_ref().and_then(|p| p.audio()).ok_or("codec")?.clone();
        let said = track.time_base.zip(track.duration).and_then(|(b, d)| b.calc_duration(d)).map(|t| t.as_secs_f64());
        let codecs = symphonia::default::get_codecs();
        let mut decoder = codecs.make_audio_decoder(&params, &Default::default()).map_err(|_| "codec")?;
        // 첫 묶음을 풀어 봐야 빠르기와 줄 수를 믿을 수 있다(적힌 값이 틀리거나 없는 파일이 있다)
        let (mut rate, mut channels, mut tries) = (0, 0, 0);
        while rate == 0 {
            let p = match format.next_packet() { Ok(Some(p)) => p, _ => return Err("empty") };
            if p.track_id != id { continue; }
            match decoder.decode(&p) {
                Ok(b) if b.frames() > 0 || tries > 50 => { rate = b.spec().rate(); channels = b.spec().channels().count(); }
                Err(Error::DecodeError(_)) | Ok(_) if tries < 200 => tries += 1,
                _ => return Err("codec"),
            }
        }
        if rate < 1000 || rate > 768_000 || channels == 0 { return Err("codec"); }
        let codec = decoder.codec_info().short_name;
        let sure = trusted(data.as_ref(), format.format_info().short_name);
        // 처음으로 돌아간다. 되감을 수 없는 파일도 있어 새로 여는 편이 확실하다
        let stream = MediaSourceStream::new(Box::new(Cursor::new(data.clone())), Default::default());
        format = symphonia::default::get_probe().probe(&Hint::new(), stream, Default::default(), Default::default()).map_err(|_| "unknown")?;
        decoder = codecs.make_audio_decoder(&params, &Default::default()).map_err(|_| "codec")?;
        Ok(Reader { format, decoder, track: id, base, zero, rate, channels: channels.min(2), codec, said, wide: Vec::new(), at: 0, lost: false, sure, silent: 0, gap: 0.0, drift: 0.0, broken: false })
    }

    /// 다음 묶음을 out에 담는다(이어 붙이지 않고 새로). 묶음 첫 소리의 자리를 준다. 끝이면 None
    pub fn next(&mut self, out: &mut Vec<f32>) -> Option<u64> {
        loop {
            // 뒤가 잘린 파일은 읽힌 데까지만 쓴다
            let mut p = match self.format.next_packet() {
                Ok(p) => p?,
                Err(e) => {
                    self.broken = !matches!(e, Error::IoError(ref e) if e.kind() == std::io::ErrorKind::UnexpectedEof);
                    return None;
                }
            };
            if p.track_id != self.track { continue; }
            // 끝을 어림했거나, 이어 붙인 MP3라 적힌 끝을 한참 지났으면 그 끝에서 자르지 않는다
            if !self.sure || self.past(&p) { p.trim_end = Default::default(); }
            let when = self.base.and_then(|b| Some(b.calc_time(p.pts)?.as_secs_f64() - b.calc_time(self.zero.into())?.as_secs_f64()));
            if self.lost {
                self.at = (when?.max(0.0) * f64::from(self.rate)).round() as u64;
                self.lost = false;
            } else if let Some(t) = when {
                let ahead = t - self.at as f64 / f64::from(self.rate);
                if ahead > self.drift + 0.2 { self.gap += ahead - self.drift; self.drift = ahead; }
            }
            let b = match self.decoder.decode(&p) {
                Ok(b) => b,
                Err(Error::DecodeError(_) | Error::IoError(_) | Error::Unsupported(_)) => {
                    // 깨진 묶음은 그 길이만큼 조용히 둔다(뒤가 앞으로 당겨지지 않게)
                    let n = self.base.and_then(|b| b.calc_duration(p.dur)).map_or(0, |t| (t.as_secs_f64() * f64::from(self.rate)).round() as usize);
                    out.clear();
                    out.resize(n.min(self.rate as usize) * self.channels, 0.0);
                    if n == 0 { continue; }
                    let at = self.at;
                    self.at += (out.len() / self.channels) as u64;
                    self.silent += (out.len() / self.channels) as u64;
                    return Some(at);
                }
                Err(_) => { self.broken = true; return None; }
            };
            let (n, from) = (b.frames(), b.spec().channels().count());
            // 가운데서 빠르기가 바뀌는 파일은 그 앞까지만
            if b.spec().rate() != self.rate || from == 0 { self.broken = true; return None; }
            if n == 0 { continue; }
            b.copy_to_vec_interleaved(&mut self.wide);
            out.clear();
            out.reserve(n * self.channels);
            for f in self.wide.chunks_exact(from) {
                match (from, self.channels) {
                    (1, 1) => out.push(tidy(f[0])),
                    (1, _) => { out.push(tidy(f[0])); out.push(tidy(f[0])); }
                    (_, 1) => out.push(tidy(f[0])),
                    (2, _) => { out.push(tidy(f[0])); out.push(tidy(f[1])); }
                    _ => {
                        // 여러 줄(5.1 등)은 앞의 둘에 가운데와 나머지를 작게 섞는다
                        let rest = if from > 3 { f[3..].iter().sum::<f32>() / (from - 3) as f32 * 0.5 } else { 0.0 };
                        for side in &f[..2] { out.push(tidy((side + f[2] * 0.707 + rest) / 1.9)); }
                    }
                }
            }
            let at = self.at;
            self.at += n as u64;
            return Some(at);
        }
    }

    /// 적힌 끝보다 0.2초 넘게 뒤에 있는 묶음인지
    fn past(&self, p: &Packet) -> bool {
        let t = self.base.and_then(|b| b.calc_time(p.pts)).map(|t| t.as_secs_f64());
        t.zip(self.said).is_some_and(|(t, s)| t > s + 0.2)
    }

    /// 읽지 못한 길이(초): 조용히 둔 것 + 적힌 길이에서 모자라거나 가운데가 빈 것. got: 끝까지 읽어 나온 길이
    pub fn missing(&self, got: f64) -> f64 {
        let short = self.said.filter(|_| self.sure).map_or(0.0, |s| (s - got).max(0.0));
        self.silent as f64 / f64::from(self.rate) + short.max(self.gap)
    }

    /// 이 자리 조금 앞으로 옮긴다. 옮길 수 없으면 그대로 두고 처음부터 읽게 한다
    pub fn near(&mut self, frame: u64) {
        // 앞의 소리에 기대어 푸는 형식이 많아 0.3초 앞에서 시작한다
        let t = frame as f64 / f64::from(self.rate) - 0.3;
        if t < 3.0 || self.base.is_none() { return; }
        let Some(time) = Time::try_from_secs_f64(t) else { return };
        if self.format.seek(SeekMode::Accurate, SeekTo::Time { time, track_id: Some(self.track) }).is_ok() {
            self.decoder.reset();
            self.lost = true;
        }
    }
}
/// 파일에 적힌 길이가 어림이 아닌지. MP3는 머리글(Xing·Info·VBRI)이 있을 때만, 이어 받던 WAV는 믿지 않는다
fn trusted(d: &[u8], kind: &str) -> bool {
    match kind {
        "aac" => false,
        "mp3" | "mp2" | "mp1" => {
            let id3 = if d.len() > 10 && d.starts_with(b"ID3") { d[6..10].iter().fold(0, |n, b| n << 7 | usize::from(b & 127)) + 10 } else { 0 };
            let head = &d[id3.min(d.len())..(id3 + 4096).min(d.len())];
            head.windows(4).any(|w| matches!(w, b"Xing" | b"Info" | b"VBRI"))
        }
        _ => !(d.starts_with(b"RIFF") && d.len() > 8 && matches!(d[4..8], [0, 0, 0, 0] | [255, 255, 255, 255])),
    }
}
fn tidy(v: f32) -> f32 {
    if v.is_finite() { v.clamp(-4.0, 4.0) } else { 0.0 }
}

/// 연 파일 하나. 끝까지 한 번 읽어 길이, 물결 그림, 소리 크기를 안다
pub struct Clip {
    pub data: Bytes,
    pub rate: u32,
    pub channels: usize,
    pub codec: &'static str,
    pub frames: u64,
    /// 100분의 1초마다 가장 큰 소리(0~255)
    pub peaks: Vec<u8>,
    /// 귀에 들리는 크기(LUFS). 너무 짧거나 조용하면 없다
    pub loud: Option<f64>,
    /// 읽지 못한 길이(초)와, 읽다가 오류로 멈췄는지
    pub missing: f64,
    pub broken: bool,
    reader: Option<Reader>,
    meter: Option<ebur128::EbuR128>,
    top: f32,
    in_step: u32,
    buf: Vec<f32>,
}
pub const PEAKS: u32 = 100;

impl Clip {
    pub fn open(data: Vec<u8>) -> Result<Clip, Fail> {
        let data = Bytes(Arc::new(data));
        let r = Reader::open(&data)?;
        let mut meter = ebur128::EbuR128::new(r.channels as u32, r.rate, ebur128::Mode::I).ok();
        // 한 줄짜리(녹음 등)는 양쪽 스피커에서 함께 나므로 그만큼 크게 들린다
        if r.channels == 1 { if let Some(m) = meter.as_mut() { let _ = m.set_channel(0, ebur128::Channel::DualMono); } }
        Ok(Clip { data, rate: r.rate, channels: r.channels, codec: r.codec, frames: 0, peaks: Vec::new(), loud: None, missing: 0.0, broken: false, reader: Some(r), meter, top: 0.0, in_step: 0, buf: Vec::new() })
    }
    /// 묶음 most개를 읽는다. 다 읽었으면 1, 아니면 어림한 진행(0~0.99)
    pub fn read(&mut self, most: usize) -> f64 {
        let Some(r) = self.reader.as_mut() else { return 1.0 };
        for _ in 0..most {
            if r.next(&mut self.buf).is_none() {
                (self.missing, self.broken) = (r.missing(self.frames as f64 / f64::from(self.rate)), r.broken);
                if self.in_step > 0 { self.peaks.push(level(self.top)); }
                self.loud = self.meter.take().and_then(|m| m.loudness_global().ok()).filter(|l| l.is_finite() && *l > -60.0);
                (self.reader, self.buf) = (None, Vec::new());
                return 1.0;
            }
            if let Some(m) = self.meter.as_mut() { let _ = m.add_frames_f32(&self.buf); }
            for f in self.buf.chunks_exact(self.channels) {
                self.top = f.iter().fold(self.top, |t, v| t.max(v.abs()));
                self.in_step += PEAKS;
                self.frames += 1;
                if self.in_step >= self.rate {
                    self.in_step -= self.rate;
                    self.peaks.push(level(self.top));
                    self.top = 0.0;
                }
            }
        }
        let now = self.frames as f64 / f64::from(self.rate);
        r.said.filter(|s| *s > 0.0).map_or(0.5, |s| (now / s).min(0.99))
    }
}
fn level(v: f32) -> u8 {
    (v.min(1.0) * 255.0).round() as u8
}
