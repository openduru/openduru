//! 사진에서 얼굴 자리를 찾는다. YuNet(MIT, © 2020 Shiqi Yu)의 짜임과 수를 그대로 따르되 셈은 여기서 새로 적었다.
//! 기대는 라이브러리가 없고, 사진은 이 셈 안에만 있다. 누구인지는 알아보지 않는다(자리만 찾는다).

/// 채널마다 높이×폭
#[derive(Clone, Default)]
struct Map {
    c: usize,
    h: usize,
    w: usize,
    v: Vec<f32>,
}

impl Map {
    fn new(c: usize, h: usize, w: usize) -> Map {
        Map { c, h, w, v: vec![0.0; c * h * w] }
    }
    fn plane(&self, c: usize) -> &[f32] {
        &self.v[c * self.h * self.w..][..self.h * self.w]
    }
    fn relu(mut self) -> Map {
        self.v.iter_mut().for_each(|x| *x = x.max(0.0));
        self
    }
}

static WEIGHTS: &[u8] = include_bytes!("yunet.bin");

struct Net<'a> {
    left: &'a [f32],
}

impl<'a> Net<'a> {
    fn take(&mut self, n: usize) -> &'a [f32] {
        let (a, b) = self.left.split_at(n);
        self.left = b;
        a
    }
    /// 첫 층: 3×3, 두 칸씩
    fn first(&mut self, x: &Map, out: usize) -> Map {
        let (w, b) = (self.take(out * x.c * 9), self.take(out));
        let mut y = Map::new(out, x.h / 2, x.w / 2);
        let (h2, w2, w1) = (y.h, y.w, x.w);
        for o in 0..out {
            let to = &mut y.v[o * h2 * w2..][..h2 * w2];
            to.fill(b[o]);
            for i in 0..x.c {
                let from = x.plane(i);
                for ky in 0..3 {
                    for r in 0..h2 {
                        let sy = r * 2 + ky;
                        if sy == 0 || sy > x.h {
                            continue;
                        }
                        let (src, dst) = (&from[(sy - 1) * w1..][..w1], &mut to[r * w2..][..w2]);
                        for kx in 0..3 {
                            let k = w[(o * x.c + i) * 9 + ky * 3 + kx];
                            for (c, d) in dst.iter_mut().enumerate() {
                                let sx = c * 2 + kx;
                                if sx > 0 && sx <= w1 {
                                    *d += k * src[sx - 1];
                                }
                            }
                        }
                    }
                }
            }
        }
        y
    }
    /// 1×1 다음 채널마다 3×3
    fn unit(&mut self, x: &Map, out: usize) -> Map {
        let (w, b) = (self.take(out * x.c), self.take(out));
        let mut p = Map::new(out, x.h, x.w);
        let (h, n) = (x.h, x.w);
        for r in 0..h {
            for o in 0..out {
                let dst = &mut p.v[(o * h + r) * n..][..n];
                dst.fill(b[o]);
                // 네 채널씩 더해 읽고 쓰는 횟수를 줄인다(채널 수는 늘 4의 배수)
                for (q, k) in w[o * x.c..][..x.c].chunks_exact(4).enumerate() {
                    let row = |j: usize| &x.v[((q * 4 + j) * h + r) * n..][..n];
                    let (r0, r1, r2, r3) = (row(0), row(1), row(2), row(3));
                    for i in 0..n {
                        dst[i] += k[0] * r0[i] + k[1] * r1[i] + k[2] * r2[i] + k[3] * r3[i];
                    }
                }
            }
        }
        let (w, b) = (self.take(out * 9), self.take(out));
        let mut y = Map::new(out, h, n);
        for o in 0..out {
            let (from, to) = (p.plane(o), &mut y.v[o * h * n..][..h * n]);
            to.fill(b[o]);
            for r in 0..h {
                let dst = &mut to[r * n..][..n];
                for ky in 0..3 {
                    if r + ky == 0 || r + ky > h {
                        continue;
                    }
                    let (src, k) = (&from[(r + ky - 1) * n..][..n], &w[o * 9 + ky * 3..][..3]);
                    for i in 1..n {
                        dst[i] += k[0] * src[i - 1];
                    }
                    for i in 0..n {
                        dst[i] += k[1] * src[i];
                    }
                    for i in 0..n - 1 {
                        dst[i] += k[2] * src[i + 1];
                    }
                }
            }
        }
        y
    }
}

/// 2×2에서 가장 큰 것
fn pool(x: &Map) -> Map {
    let mut y = Map::new(x.c, x.h / 2, x.w / 2);
    for c in 0..x.c {
        let from = x.plane(c);
        for r in 0..y.h {
            let (a, b) = (&from[r * 2 * x.w..][..x.w], &from[(r * 2 + 1) * x.w..][..x.w]);
            for i in 0..y.w {
                y.v[(c * y.h + r) * y.w + i] = a[i * 2].max(a[i * 2 + 1]).max(b[i * 2]).max(b[i * 2 + 1]);
            }
        }
    }
    y
}

/// 두 배로 늘려 더한다
fn add_up(mut big: Map, small: &Map) -> Map {
    for c in 0..big.c {
        for r in 0..big.h {
            for i in 0..big.w {
                big.v[(c * big.h + r) * big.w + i] += small.v[(c * small.h + r / 2) * small.w + i / 2];
            }
        }
    }
    big
}

/// 얼굴 하나: x, y, 폭, 높이(px), 얼마나 확실한지(0~1)
pub type Face = [f32; 5];

/// rgba: 폭·높이가 32의 배수인 그림
fn look(rgba: &[u8], w: usize, h: usize, least: f32) -> Vec<Face> {
    let all: Vec<f32> = WEIGHTS.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let mut net = Net { left: &all };
    let mut x = Map::new(3, h, w);
    for (i, p) in rgba.chunks_exact(4).enumerate() {
        for c in 0..3 {
            x.v[c * w * h + i] = p[2 - c] as f32; // 모델은 파랑·초록·빨강 차례로 받는다
        }
    }
    let x = net.first(&x, 16).relu();
    let x = pool(&net.unit(&x, 16).relu());
    let x = net.unit(&x, 16).relu();
    let x = net.unit(&x, 32).relu();
    let x = net.unit(&x, 32).relu();
    let x = pool(&net.unit(&x, 64).relu());
    let two = |net: &mut Net, x: &Map| {
        let y = net.unit(x, 64).relu();
        net.unit(&y, 64).relu()
    };
    let s8 = two(&mut net, &x);
    let s16 = two(&mut net, &pool(&s8));
    let s32 = two(&mut net, &pool(&s16));
    let s32 = net.unit(&s32, 64).relu();
    let s16 = net.unit(&add_up(s16, &s32), 64).relu();
    let s8 = net.unit(&add_up(s8, &s16), 64).relu();
    let feet = [&s8, &s16, &s32];
    let sure = feet.map(|f| net.unit(f, 1));
    let boxes = feet.map(|f| net.unit(f, 4));
    let there = feet.map(|f| net.unit(f, 1));

    let sig = |x: f32| 1.0 / (1.0 + (-x).exp());
    let mut out = Vec::new();
    for k in 0..3 {
        let (step, b) = ((8usize << k) as f32, &boxes[k]);
        let n = b.h * b.w;
        for i in 0..n {
            let score = (sig(sure[k].v[i]) * sig(there[k].v[i])).sqrt();
            if score < least {
                continue;
            }
            let (cx, cy) = (((i % b.w) as f32 + b.v[i]) * step, ((i / b.w) as f32 + b.v[n + i]) * step);
            let (fw, fh) = (b.v[2 * n + i].exp() * step, b.v[3 * n + i].exp() * step);
            out.push([cx - fw / 2.0, cy - fh / 2.0, fw, fh, score]);
        }
    }
    out
}

/// 겹친 것은 가장 확실한 하나만 남긴다
pub fn merge(mut all: Vec<Face>) -> Vec<Face> {
    all.sort_by(|a, b| b[4].total_cmp(&a[4]));
    let mut keep: Vec<Face> = Vec::new();
    for f in all {
        let hit = keep.iter().any(|k| {
            let w = (f[0] + f[2]).min(k[0] + k[2]) - f[0].max(k[0]);
            let h = (f[1] + f[3]).min(k[1] + k[3]) - f[1].max(k[1]);
            if w <= 0.0 || h <= 0.0 {
                return false;
            }
            let (a, b) = (f[2] * f[3], k[2] * k[3]);
            // 큰 상자 안에 든 작은 상자(다른 크기로 다시 찾은 같은 얼굴)도 겹친 것으로 본다
            w * h > 0.3 * (a + b - w * h) || w * h > 0.7 * a.min(b)
        });
        if !hit {
            keep.push(f);
        }
    }
    keep
}

/// 한 크기로 찾는다. 폭·높이가 32의 배수가 아니면 아무것도 찾지 않는다
pub fn find(rgba: &[u8], w: usize, h: usize, least: f32) -> Vec<Face> {
    if w == 0 || h == 0 || w % 32 != 0 || h % 32 != 0 || rgba.len() != w * h * 4 {
        return Vec::new();
    }
    merge(look(rgba, w, h, least))
}

/// 화면(JavaScript)이 부르는 것. 그림을 놓을 자리를 받아 채우고 찾는다
#[no_mangle]
pub extern "C" fn room(bytes: usize) -> *mut u8 {
    let mut v = vec![0u8; bytes].into_boxed_slice();
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// 찾은 얼굴을 out에 다섯 수씩 적고 몇인지 돌려준다. 그림 자리는 여기서 돌려준다
/// # Safety
/// p는 room(w*h*4)이 준 것, out은 most*5개를 적을 수 있는 자리여야 한다
#[no_mangle]
pub unsafe extern "C" fn faces(p: *mut u8, w: usize, h: usize, least: f32, out: *mut f32, most: usize) -> usize {
    let px = Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, w * h * 4));
    let got = find(&px, w, h, least);
    let n = got.len().min(most);
    for (i, f) in got[..n].iter().enumerate() {
        std::ptr::copy_nonoverlapping(f.as_ptr(), out.add(i * 5), 5);
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 셈으로 만든 무늬. onnxruntime이 같은 무늬로 낸 값과 견준다(tools/faces/check.py)
    #[test]
    fn same_numbers_as_the_model() {
        let (w, h) = (640, 640);
        let px: Vec<u8> = (0..w * h).flat_map(|i| {
            let (x, y) = ((i % w) as i32, (i / w) as i32);
            [((x * 7 + y * 3) % 256) as u8, ((x * y / 16) % 256) as u8, (((x - 320).pow(2) + (y - 320).pow(2)) / 200 % 256) as u8, 255]
        }).collect();
        let mut got = look(&px, w, h, 0.0);
        assert_eq!(got.len(), 80 * 80 + 40 * 40 + 20 * 20);
        let sum = got.iter().fold([0f64; 5], |s, f| std::array::from_fn(|i| s[i] + if i == 4 && f[4] < 0.01 { 0.0 } else { f[i] as f64 }));
        got.sort_by(|a, b| b[4].total_cmp(&a[4]));
        let want_sum = include_str!("check.txt").split_whitespace().map(|x| x.parse::<f64>().unwrap()).collect::<Vec<_>>();
        for i in 0..5 {
            assert!((sum[i] - want_sum[i]).abs() <= want_sum[i].abs() * 1e-4 + 0.05, "{i}: {} {}", sum[i], want_sum[i]);
            assert!((got[0][i] as f64 - want_sum[5 + i]).abs() < 0.02, "{i}: {} {}", got[0][i], want_sum[5 + i]);
        }
    }
    #[test]
    fn bad_sizes_find_nothing() {
        assert!(find(&[0; 40], 5, 2, 0.5).is_empty());
        assert!(find(&vec![200; 64 * 32 * 4], 64, 32, 0.6).is_empty());
    }
    #[test]
    fn overlaps_become_one() {
        let got = merge(vec![[0., 0., 10., 10., 0.7], [1., 1., 10., 10., 0.9], [2., 2., 4., 4., 0.8], [50., 50., 9., 9., 0.6]]);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0][4], 0.9);
    }
}
