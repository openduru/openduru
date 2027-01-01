//! 대체 글꼴에 빠진 빈칸·줄표·글머리 점을 그려 넣는다.
//!
//! 글자 하나가 없으면 엔진은 그 글이 든 조각을 통째로 다른 글꼴로 그려 폭이 어긋난다. 우리말 문서에 흔한
//! 묶음 빈칸·전각 빈칸·– — •은 모양이 단순해서(빈칸, 네모, 동그라미) 여기서 직접 만든다.

use std::collections::BTreeMap;

fn u16_at(b: &[u8], at: usize) -> Option<u16> { Some(u16::from_be_bytes(b.get(at..at + 2)?.try_into().ok()?)) }
fn u32_at(b: &[u8], at: usize) -> Option<u32> { Some(u32::from_be_bytes(b.get(at..at + 4)?.try_into().ok()?)) }

/// 곡선 점까지 든 닫힌 윤곽선 하나짜리 글자(glyf 표 한 칸). 점은 (x, y, 윤곽선 위의 점인지).
fn outline(points: &[(i16, i16, bool)]) -> Vec<u8> {
    let mut out = vec![];
    let xs = || points.iter().map(|p| p.0);
    let ys = || points.iter().map(|p| p.1);
    let bounds = [xs().min(), ys().min(), xs().max(), ys().max()];
    out.extend(1i16.to_be_bytes());
    for v in bounds { out.extend(v.unwrap_or(0).to_be_bytes()); }
    out.extend((points.len() as u16 - 1).to_be_bytes());
    out.extend(0u16.to_be_bytes()); // 힌트 없음
    out.extend(points.iter().map(|p| u8::from(p.2)));
    for axis in [0, 1] {
        let mut last = 0i16;
        for p in points {
            let v = if axis == 0 { p.0 } else { p.1 };
            out.extend((v - last).to_be_bytes());
            last = v;
        }
    }
    while out.len() % 4 != 0 { out.push(0); }
    out
}

fn bar(x0: f64, x1: f64, y0: f64, y1: f64) -> Vec<u8> {
    let p = |x: f64, y: f64| (x.round() as i16, y.round() as i16, true);
    outline(&[p(x0, y0), p(x0, y1), p(x1, y1), p(x1, y0)])
}

fn dot(cx: f64, cy: f64, r: f64) -> Vec<u8> {
    // 곡선 점 8개로 그린 동그라미(점 사이 가운데가 저절로 윤곽선 위의 점이 된다)
    let far = r / (std::f64::consts::PI / 8.0).cos();
    let points: Vec<_> = (0..8)
        .map(|i| {
            let a = -std::f64::consts::PI / 4.0 * i as f64;
            ((cx + far * a.cos()).round() as i16, (cy + far * a.sin()).round() as i16, false)
        })
        .collect();
    outline(&points)
}

/// 빠진 글자를 더한 글꼴. 더할 것이 없거나 트루타입 윤곽선 글꼴이 아니면 None.
/// `width`는 워드가 원래 글꼴로 찍은 폭(em)이고, 모르면 흔한 폭을 쓴다.
pub fn with_missing_glyphs(bytes: &[u8], width: impl Fn(char) -> Option<f64>) -> Option<Vec<u8>> {
    let face = ttf_parser::Face::parse(bytes, 0).ok()?;
    let em = face.units_per_em() as f64;
    let count = usize::from(u16_at(bytes, 4)?);
    let mut tables: BTreeMap<[u8; 4], Vec<u8>> = BTreeMap::new();
    for i in 0..count {
        let r = 12 + 16 * i;
        let (at, len) = (u32_at(bytes, r + 8)? as usize, u32_at(bytes, r + 12)? as usize);
        tables.insert(bytes.get(r..r + 4)?.try_into().ok()?, bytes.get(at..at.checked_add(len)?)?.to_vec());
    }
    let old = usize::from(face.number_of_glyphs());

    let hyphen = face.glyph_index('-').and_then(|g| face.glyph_bounding_box(g))?;
    let (low, high) = (f64::from(hyphen.y_min), f64::from(hyphen.y_max));
    let mut added: Vec<(char, Vec<u8>, u16)> = vec![];
    let mut add = |c: char, usual: f64, draw: &dyn Fn(f64) -> Vec<u8>| {
        if face.glyph_index(c).is_none() {
            let w = width(c).unwrap_or(usual) * em;
            added.push((c, draw(w), w.round() as u16));
        }
    };
    let space = f64::from(face.glyph_index(' ').and_then(|g| face.glyph_hor_advance(g))?) / em;
    // 묶음 빈칸은 언제나 빈칸과 같은 폭
    add('\u{A0}', width(' ').unwrap_or(space), &|_| vec![]);
    add('\u{3000}', 1.0, &|_| vec![]);
    add('–', 0.5, &|w| bar(0.0, w, low, high));
    add('—', 1.0, &|w| bar(0.0, w, low, high));
    add('•', 0.4, &|w| dot(w / 2.0, (low + high) / 2.0, (w * 0.36).min(em * 0.17)));
    if added.is_empty() || old + added.len() > usize::from(u16::MAX) { return None; }
    let total = old + added.len();

    // 글자 폭(hmtx): 모든 글자에 폭을 따로 적는다
    let metrics = usize::from(u16_at(tables.get(b"hhea")?, 34)?);
    let hmtx = tables.get(b"hmtx")?;
    let mut wide = Vec::with_capacity(total * 4);
    for g in 0..old {
        let advance = u16_at(hmtx, 4 * g.min(metrics.checked_sub(1)?))?;
        let side = if g < metrics { u16_at(hmtx, 4 * g + 2) } else { u16_at(hmtx, 4 * metrics + 2 * (g - metrics)) };
        wide.extend(advance.to_be_bytes());
        wide.extend(side.unwrap_or(0).to_be_bytes());
    }
    // 윤곽선(glyf)과 그 자리(loca, 긴 형식)
    let long = u16_at(tables.get(b"head")?, 50)? != 0;
    let loca = tables.get(b"loca")?;
    let mut places = Vec::with_capacity(total + 1);
    for g in 0..=old {
        places.push(if long { u32_at(loca, 4 * g)? } else { u32::from(u16_at(loca, 2 * g)?) * 2 });
    }
    let mut glyf = tables.get(b"glyf")?.clone();
    glyf.resize(glyf.len().next_multiple_of(4), 0);
    *places.last_mut()? = glyf.len() as u32;
    let mut codes: BTreeMap<u32, u16> = BTreeMap::new();
    for table in face.tables().cmap?.subtables.into_iter().filter(|t| t.is_unicode()) {
        table.codepoints(|c| { if let Some(g) = table.glyph_index(c) { codes.entry(c).or_insert(g.0); } });
    }
    for (i, (c, shape, advance)) in added.iter().enumerate() {
        glyf.extend(shape);
        places.push(glyf.len() as u32);
        wide.extend(advance.to_be_bytes());
        // 왼쪽 여백 = 윤곽선의 xMin
        wide.extend(shape.get(2..4).unwrap_or(&[0, 0]));
        codes.insert(u32::from(*c), (old + i) as u16);
    }
    // 글자 → 윤곽선 번호(cmap, 형식 12 하나)
    let mut groups: Vec<[u32; 3]> = vec![];
    for (c, g) in codes {
        match groups.last_mut() {
            Some(l) if l[1] + 1 == c && l[2] + (c - l[0]) == u32::from(g) => l[1] = c,
            _ => groups.push([c, c, u32::from(g)]),
        }
    }
    let mut cmap = vec![];
    for v in [0u16, 1, 3, 10] { cmap.extend(v.to_be_bytes()); }
    cmap.extend(12u32.to_be_bytes());
    for v in [12u16, 0] { cmap.extend(v.to_be_bytes()); }
    for v in [16 + 12 * groups.len() as u32, 0, groups.len() as u32] { cmap.extend(v.to_be_bytes()); }
    for v in groups.iter().flatten() { cmap.extend(v.to_be_bytes()); }

    tables.insert(*b"hmtx", wide);
    tables.insert(*b"glyf", glyf);
    tables.insert(*b"loca", places.iter().flat_map(|p| p.to_be_bytes()).collect());
    tables.insert(*b"cmap", cmap);
    let total = (total as u16).to_be_bytes();
    tables.get_mut(b"maxp")?.get_mut(4..6)?.copy_from_slice(&total);
    tables.get_mut(b"hhea")?.get_mut(34..36)?.copy_from_slice(&total);
    tables.get_mut(b"head")?.get_mut(50..52)?.copy_from_slice(&1u16.to_be_bytes());

    let mut out = bytes.get(..12)?.to_vec();
    let mut at = 12 + 16 * tables.len();
    let mut body = vec![];
    for (tag, data) in &tables {
        let sum = data.chunks(4).fold(0u32, |s, c| {
            let mut word = [0; 4];
            word[..c.len()].copy_from_slice(c);
            s.wrapping_add(u32::from_be_bytes(word))
        });
        out.extend(tag);
        for v in [sum, at as u32, data.len() as u32] { out.extend(v.to_be_bytes()); }
        body.extend(data);
        body.resize(body.len().next_multiple_of(4), 0);
        at = 12 + 16 * tables.len() + body.len();
    }
    out.extend(body);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_blanks_dashes_and_bullet() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../public/fonts/subst/OpenDuruGothic09-Regular.woff2");
        let original = wuff::decompress_woff2(&std::fs::read(path).unwrap()).unwrap();
        let before = ttf_parser::Face::parse(&original, 0).unwrap();
        let fixed = with_missing_glyphs(&original, |c| (c == '—').then_some(1.03)).unwrap();
        let face = ttf_parser::Face::parse(&fixed, 0).unwrap();
        let em = f64::from(face.units_per_em());
        let advance = |c| f64::from(face.glyph_hor_advance(face.glyph_index(c).unwrap()).unwrap()) / em;
        assert!((advance('—') - 1.03).abs() < 0.001);
        assert_eq!(advance('\u{3000}'), 1.0);
        assert_eq!(advance('\u{A0}'), advance(' '));
        let shape = face.glyph_bounding_box(face.glyph_index('•').unwrap()).unwrap();
        assert!(shape.width() > 0 && (shape.width() - shape.height()).abs() <= 2);
        // 원래 있던 글자는 번호도 폭도 그대로
        for c in ['가', '힣', 'A', '‘', '※', '國'] {
            assert_eq!(face.glyph_index(c), before.glyph_index(c));
            let g = before.glyph_index(c).unwrap();
            assert_eq!(face.glyph_hor_advance(g), before.glyph_hor_advance(g));
            assert_eq!(face.glyph_bounding_box(g), before.glyph_bounding_box(g));
        }
        assert!(with_missing_glyphs(&fixed, |_| None).is_none());
    }
}
