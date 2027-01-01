//! OPENDURU PATCH 0036: 그림 자르기(`a:srcRect`).
//!
//! 워드는 `pic:blipFill/a:srcRect`의 l·t·r·b(원본 폭·높이의 1/100000 비율)만큼 그림 가장자리를
//! 잘라 낸 나머지를 그림 크기에 맞춰 그린다(ECMA-376 20.1.8.55). rdocx는 이 값을 읽기만 하고
//! 쓰지 않으므로, 패키지를 rdocx에 넘기기 전에 잘라 낸 그림을 새 미디어 파일로 만들어 둔다.
//! 같은 그림을 다른 곳에서 자르지 않고 쓸 수 있으므로 원본은 그대로 두고 새 관계를 더한다.
//! 늘리기(음수 값)는 건드리지 않는다.

use std::collections::HashMap;

type ImageKey = (usize, u64, [i64; 4], Option<i64>, Option<[u8; 3]>, u8);
thread_local! {
    static MADE: std::cell::RefCell<HashMap<ImageKey, (Vec<u8>, &'static str)>> = std::cell::RefCell::new(HashMap::new());
}
/// 고치는 중에는 글쇠마다 다시 배치하므로 만든 그림을 기억해 둔다.
fn cached_image(data: &[u8], crop: Option<[i64; 4]>, level: Option<i64>, clear: Option<[u8; 3]>, turn: u8) -> Option<(Vec<u8>, &'static str)> {
    use std::hash::{Hash, Hasher};
    if !oxml_layout::east_asian::openduru_editing() { return transform_image(data, crop, level, clear, turn) }
    let mut h = std::hash::DefaultHasher::new();
    data.hash(&mut h);
    let key = (data.len(), h.finish(), crop.unwrap_or_default(), level, clear, turn);
    if let Some(made) = MADE.with(|m| m.borrow().get(&key).cloned()) { return Some(made) }
    let made = transform_image(data, crop, level, clear, turn)?;
    MADE.with(|m| m.borrow_mut().insert(key, made.clone()));
    Some(made)
}

/// 패키지 부분들(이름, 내용)을 받아 자른 그림을 더하고 부분을 고친다. 바뀐 것이 있으면 true.
pub fn crop_pictures(parts: &mut Vec<(String, Option<Vec<u8>>, zip::CompressionMethod)>) -> bool {
    let index: HashMap<String, usize> =
        parts.iter().enumerate().map(|(k, (n, _, _))| (n.clone(), k)).collect();
    let mut new_parts: Vec<(String, Vec<u8>)> = Vec::new();
    let mut changed = false;
    let mut counter = 0usize;
    let stories: Vec<usize> = parts
        .iter()
        .enumerate()
        .filter(|(_, (n, d, _))| {
            d.is_some()
                && (n == "word/document.xml"
                    || (n.starts_with("word/header") || n.starts_with("word/footer")) && n.ends_with(".xml"))
        })
        .map(|(k, _)| k)
        .collect();
    for story in stories {
        let name = parts[story].0.clone();
        let Some(xml) = parts[story].1.as_ref().and_then(|d| String::from_utf8(d.clone()).ok()) else { continue };
        let turning = turned_pictures(&xml);
        if turning.is_empty() && !["<a:srcRect ", "<a:biLevel", "<a:grayscl", "<a:clrChange>"].iter().any(|k| xml.contains(k)) {
            continue;
        }
        let file = name.rsplit('/').next().unwrap_or(&name).to_string();
        let rels_name = format!("word/_rels/{file}.rels");
        let Some(&rels_idx) = index.get(&rels_name) else { continue };
        let Some(mut rels) = parts[rels_idx].1.as_ref().and_then(|d| String::from_utf8(d.clone()).ok()) else { continue };
        let xml = turn_pictures(xml, turning, &|rid, turn| {
            let data = rel_target(&rels, rid).and_then(|t| index.get(&normalize_path("word", &t))).and_then(|k| parts[*k].1.as_ref());
            data.is_some_and(|d| cached_image(d, None, None, None, turn).is_some())
        });
        let mut made: HashMap<(String, [i64; 4], i64, Option<[u8; 3]>, u8), String> = HashMap::new();
        let mut out = String::with_capacity(xml.len());
        let mut rest = xml.as_str();
        let mut story_changed = false;
        while let Some(k) = rest.find("<pic:blipFill") {
            out.push_str(&rest[..k]);
            let tail = &rest[k..];
            let Some(e) = tail.find("</pic:blipFill>").map(|e| e + "</pic:blipFill>".len()) else {
                out.push_str(tail);
                rest = "";
                break;
            };
            let block = &tail[..e];
            rest = &tail[e..];
            let replaced = (|| -> Option<String> {
                let b = block.find("<a:blip ")?;
                let be = block[b..].find('>')? + b;
                let blip = &block[b..be];
                let rid = crate::fx::attr(blip, "r:embed")?.to_string();
                // 자르기: 양수만, 둘 다 합쳐 100% 미만일 때.
                let crop = block.find("<a:srcRect ").and_then(|s| {
                    let se = block[s..].find("/>")? + s + 2;
                    let tag = &block[s..se];
                    let get = |a: &str| crate::fx::attr(tag, a).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
                    let c = [get("l"), get("t"), get("r"), get("b")];
                    (c.iter().all(|v| *v > -100_000) && c.iter().any(|v| *v != 0) && c[0] + c[2] < 100_000 && c[1] + c[3] < 100_000)
                        .then_some((c, s, se))
                });
                // OPENDURU PATCH 0037: 흑백 2단계(a:biLevel) — 밝기가 문턱 이상이면 흰색, 아니면 검정.
                let blip_end = if blip.ends_with('/') { be + 1 } else { block[be..].find("</a:blip>").map_or(be + 1, |e| be + e) };
                // OPENDURU PATCH 0063: 회색조(a:grayscl)는 밝기만 남긴다.
                let effect = |tag: &str| block[be..blip_end].find(tag).and_then(|k| {
                    let s = be + k;
                    Some((s, block[s..].find('>')? + s + 1))
                });
                let bilevel = effect("<a:biLevel").map(|(s, se)| {
                    (crate::fx::attr(&block[s..se], "thresh").and_then(|v| v.parse::<i64>().ok()).unwrap_or(50_000), s, se)
                }).or_else(|| effect("<a:grayscl").map(|(s, se)| (GRAY, s, se)));
                // OPENDURU PATCH 0065: 한 색을 투명하게(a:clrChange의 바뀐 색이 alpha 0일 때).
                let clear = effect("<a:clrChange>").and_then(|(s, _)| {
                    let se = s + block[s..].find("</a:clrChange>")? + "</a:clrChange>".len();
                    let (from, to) = block[s..se].split_once("<a:clrTo>")?;
                    let from = &from[from.find("<a:srgbClr ")?..];
                    let rgb = hex_rgb(crate::fx::attr(&from[..from.find('>')?], "val")?)?;
                    to.contains("<a:alpha val=\"0\"").then_some((rgb, s, se))
                });
                let turn = crate::fx::attr(blip, "odTurn").and_then(|v| v.parse::<u8>().ok()).unwrap_or(0);
                if crop.is_none() && bilevel.is_none() && clear.is_none() && turn == 0 {
                    return None;
                }
                let key = (rid.clone(), crop.map_or([0; 4], |c| c.0), bilevel.map_or(-1, |b| b.0), clear.map(|c| c.0), turn);
                let new_rid = if let Some(id) = made.get(&key) {
                    id.clone()
                } else {
                    let target = rel_target(&rels, &rid)?;
                    let media = normalize_path("word", &target);
                    let data = parts.get(*index.get(&media)?)?.1.as_ref()?;
                    let (bytes, ext) = cached_image(data, crop.map(|c| c.0), bilevel.map(|b| b.0), clear.map(|c| c.0), turn)?;
                    counter += 1;
                    let new_name = format!("media/openduru-crop{counter}.{ext}");
                    let id = format!("rIdOpenduruCrop{counter}");
                    let rel = format!(
                        "<Relationship Id=\"{id}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"{new_name}\"/>"
                    );
                    let end = rels.rfind("</Relationships>")?;
                    rels.insert_str(end, &rel);
                    new_parts.push((format!("word/{new_name}"), bytes));
                    made.insert(key, id.clone());
                    id
                };
                // 바꾼 곳들을 뒤에서부터 지운다.
                let mut cuts: Vec<(usize, usize, String)> = Vec::new();
                cuts.push((b, be, blip.replacen(&format!("r:embed=\"{rid}\""), &format!("r:embed=\"{new_rid}\""), 1).replacen(&format!(" odTurn=\"{turn}\""), "", 1)));
                if let Some((_, s, se)) = crop {
                    cuts.push((s, se, String::new()));
                }
                if let Some((_, s, se)) = bilevel {
                    cuts.push((s, se, String::new()));
                }
                if let Some((_, s, se)) = clear {
                    cuts.push((s, se, String::new()));
                }
                cuts.sort_by_key(|c| std::cmp::Reverse(c.0));
                let mut fixed = block.to_string();
                for (s, e, with) in cuts {
                    fixed.replace_range(s..e, &with);
                }
                Some(fixed)
            })();
            match replaced {
                Some(fixed) => {
                    out.push_str(&fixed);
                    story_changed = true;
                }
                None => out.push_str(block),
            }
        }
        out.push_str(rest);
        if story_changed {
            parts[story].1 = Some(out.into_bytes());
            parts[rels_idx].1 = Some(rels.into_bytes());
            changed = true;
        }
    }
    if !changed {
        return false;
    }
    // 내용 형식: png·jpeg 기본값이 없으면 더한다.
    let ct_types = index
        .get("[Content_Types].xml")
        .and_then(|&ct| parts[ct].1.as_ref().and_then(|d| String::from_utf8(d.clone()).ok()).map(|t| (ct, t)));
    if let Some((ct, mut types)) = ct_types {
        for (ext, mime) in [("png", "image/png"), ("jpeg", "image/jpeg")] {
            let has = types.to_ascii_lowercase().contains(&format!("extension=\"{ext}\""));
            if !has && new_parts.iter().any(|(n, _)| n.ends_with(&format!(".{ext}"))) {
                if let Some(p) = types.find("<Default ") {
                    types.insert_str(p, &format!("<Default Extension=\"{ext}\" ContentType=\"{mime}\"/>"));
                }
            }
        }
        parts[ct].1 = Some(types.into_bytes());
    }
    for (n, d) in new_parts {
        parts.push((n, Some(d), zip::CompressionMethod::Stored));
    }
    true
}

/// 돌린 값: 아래 두 자리는 오른쪽으로 90도씩 몇 번, 4는 좌우 뒤집기, 8은 상하 뒤집기. 뒤집은 다음에 돌린다.
fn turn_pixels(px: &[u8], w: usize, h: usize, ch: usize, turn: u8) -> (Vec<u8>, usize, usize) {
    let q = turn & 3;
    let (nw, nh) = if q % 2 == 1 { (h, w) } else { (w, h) };
    let mut out = Vec::with_capacity(nw * nh * ch);
    for y in 0..nh {
        for x in 0..nw {
            let (mut sx, mut sy) = match q { 0 => (x, y), 1 => (y, h - 1 - x), 2 => (w - 1 - x, h - 1 - y), _ => (w - 1 - y, x) };
            if turn & 4 != 0 { sx = w - 1 - sx }
            if turn & 8 != 0 { sy = h - 1 - sy }
            let i = (sy * w + sx) * ch;
            out.extend_from_slice(&px[i..i + ch]);
        }
    }
    (out, nw, nh)
}

/// 90도 단위로 돌리거나 뒤집은 그림들(글 안의 자리, 돌린 값)
fn turned_pictures(xml: &str) -> Vec<(std::ops::Range<usize>, u8)> {
    let mut out = vec![];
    let mut at = 0;
    while let Some(k) = xml[at..].find("<pic:pic").map(|k| k + at) {
        at = k + 8;
        let Some(s) = xml[..k].rfind("<w:drawing") else { continue };
        let Some(e) = xml[k..].find("</w:drawing>").map(|e| k + e + 12) else { break };
        let block = &xml[s..e];
        // 묶음 안의 그림은 배치 엔진이 스스로 돌린다
        if xml[s..k].contains("</w:drawing>") || ["<wpg:", "<wps:", "<wpc:"].iter().any(|t| block.contains(t)) || block.matches("<pic:pic").count() != 1 { continue }
        let Some(x) = xml[k..e].find("<a:xfrm ").map(|x| k + x) else { continue };
        let tag = &xml[x..x + xml[x..].find('>').unwrap_or(0)];
        let on = |a: &str| matches!(crate::fx::attr(tag, a), Some("1" | "true"));
        let rot = crate::fx::attr(tag, "rot").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0).rem_euclid(21_600_000);
        let turn = if rot % 5_400_000 == 0 { (rot / 5_400_000) as u8 } else { 0 } | if on("flipH") { 4 } else { 0 } | if on("flipV") { 8 } else { 0 };
        if turn != 0 { out.push((s..e, turn)) }
    }
    out
}

/// OPENDURU PATCH 0120: 돌리거나 뒤집은 그림을 돌려 둔 그림으로 바꾼다. rdocx는 뒤집기와, 글자처럼 놓인 그림의 돌리기를
/// 그리지 않는다. 워드(16)는 90도와 270도로 돌린 그림에 폭과 높이를 바꾼 자리를 준다(글자처럼: 줄에서 차지하는
/// 자리, 띄운 그림: 가운데를 그대로 두고 글이 비켜 가는 자리). 그림 표(blip)에 돌린 값을 적어 두면 아래에서 화소를 돌린다.
fn turn_pictures(xml: String, list: Vec<(std::ops::Range<usize>, u8)>, can: &dyn Fn(&str, u8) -> bool) -> String {
    use crate::edit::tree::{with_attr, Tree};
    let mut edits = vec![];
    for (range, turn) in list {
        let block = &xml[range.clone()];
        let new = (|| {
            let t = Tree::parse(block)?;
            let blip = t.named("a:blip").next()?;
            if !can(&t.attr(blip, "r:embed")?, turn) { return None }
            let frame = t.named("a:xfrm").find(|x| t.up(*x, "pic:pic").is_some())?;
            let tag = |k: usize| t.nodes[k].start..t.nodes[k].open_end;
            let any = t.attr(frame, "rot").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0) % 5_400_000 != 0;
            let mut open = with_attr(&with_attr(t.open(frame), "flipH", None), "flipV", None);
            if !any { open = with_attr(&open, "rot", None) }
            let mut edits = vec![(tag(blip), with_attr(t.open(blip), "odTurn", Some(&turn.to_string()))), (tag(frame), open)];
            if turn & 1 == 1 {
                let sizes = t.named("wp:extent").chain(t.child(frame, "a:ext"));
                for k in sizes {
                    let (cx, cy) = (t.attr(k, "cx")?, t.attr(k, "cy")?);
                    edits.push((tag(k), with_attr(&with_attr(t.open(k), "cx", Some(&cy)), "cy", Some(&cx))));
                }
                let (dx, dy) = crate::edit::object::sway(&t);
                for (name, d) in [("wp:positionH", dx), ("wp:positionV", dy)] {
                    let Some(o) = t.named(name).next().and_then(|k| t.child(k, "wp:posOffset")) else { continue };
                    let now = t.inner(o).trim().parse::<i64>().ok()?;
                    edits.push((t.range(o), format!("<wp:posOffset>{}</wp:posOffset>", now + d)));
                }
            }
            Some(crate::edit::ops::apply(block, 0..block.len(), edits))
        })();
        if let Some(new) = new { edits.push((range, new)) }
    }
    if edits.is_empty() { xml } else { crate::edit::ops::apply(&xml, 0..xml.len(), edits) }
}

/// 이 그림을 돌리거나 자른 모습으로 그릴 수 있는가
pub fn can_draw(data: &[u8]) -> bool { turned_file(data, 1).is_some() }
/// 돌린 그림 파일
pub fn turned_file(data: &[u8], turn: u8) -> Option<Vec<u8>> {
    let png = if data.starts_with(b"GIF8") { crate::gif::gif_to_png(data) } else { None };
    cached_image(png.as_deref().unwrap_or(data), None, None, None, turn).map(|i| i.0)
}

fn rel_target(rels: &str, rid: &str) -> Option<String> {
    let key = format!("Id=\"{rid}\"");
    let p = rels.find(&key)?;
    let s = rels[..p].rfind('<')?;
    let e = rels[p..].find('>')? + p;
    let tag = &rels[s..e];
    if crate::fx::attr(tag, "TargetMode") == Some("External") {
        return None;
    }
    crate::fx::attr(tag, "Target").map(str::to_string)
}

fn normalize_path(base: &str, target: &str) -> String {
    let mut segs: Vec<&str> = if target.starts_with('/') { Vec::new() } else { base.split('/').collect() };
    for seg in target.trim_start_matches('/').split('/') {
        match seg {
            ".." => {
                segs.pop();
            }
            "." | "" => {}
            s => segs.push(s),
        }
    }
    segs.join("/")
}

/// 흑백 2단계의 문턱 자리에 이 값이 오면 회색조로 바꾼다.
const GRAY: i64 = -2;

/// 색 성분이 하나뿐인 JPEG면 RGB로 다시 쓴 것. 아니면 None.
pub fn gray_jpeg_to_rgb(data: &[u8]) -> Option<Vec<u8>> {
    if !data.starts_with(&[0xFF, 0xD8]) {
        return None;
    }
    let mut i = 2;
    while i + 9 < data.len() {
        if data[i] != 0xFF { i += 1; continue; }
        match data[i + 1] {
            0xC0..=0xC3 | 0xC5..=0xC7 | 0xC9..=0xCB | 0xCD..=0xCF => {
                return if data[i + 9] == 1 { transform_image(data, None, None, None, 0).map(|(d, _)| d) } else { None };
            }
            0xFF => i += 1,
            0x01 | 0xD0..=0xD8 => i += 2,
            0xD9 | 0xDA => return None,
            _ => i += 2 + u16::from_be_bytes([data[i + 2], data[i + 3]]) as usize,
        }
    }
    None
}

fn hex_rgb(hex: &str) -> Option<[u8; 3]> {
    let v = u32::from_str_radix(hex, 16).ok().filter(|_| hex.len() == 6)?;
    Some([(v >> 16) as u8, (v >> 8) as u8, v as u8])
}

/// 자르고(있으면) 흑백 2단계로 바꾼(있으면) 그림(바이트, 확장자). PNG는 PNG로, JPEG는 JPEG로 다시 쓴다.
fn transform_image(data: &[u8], crop: Option<[i64; 4]>, bilevel: Option<i64>, clear: Option<[u8; 3]>, turn: u8) -> Option<(Vec<u8>, &'static str)> {
    let crop = crop.unwrap_or([0; 4]);
    let (pixels, w, h, channels, is_png) = if data.starts_with(b"\x89PNG") {
        let mut dec = png::Decoder::new(std::io::Cursor::new(data));
        dec.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = dec.read_info().ok()?;
        let mut buf = vec![0; reader.output_buffer_size()?];
        let info = reader.next_frame(&mut buf).ok()?;
        let ch = match info.color_type {
            png::ColorType::Grayscale => 1,
            png::ColorType::GrayscaleAlpha => 2,
            png::ColorType::Rgb => 3,
            png::ColorType::Rgba => 4,
            _ => return None,
        };
        buf.truncate(info.buffer_size());
        (buf, info.width as usize, info.height as usize, ch, true)
    } else if data.starts_with(&[0xFF, 0xD8]) {
        use zune_core::bytestream::ZCursor;
        use zune_core::colorspace::ColorSpace;
        use zune_core::options::DecoderOptions;
        let options = DecoderOptions::default().jpeg_set_out_colorspace(ColorSpace::RGB);
        let mut dec = zune_jpeg::JpegDecoder::new_with_options(ZCursor::new(data), options);
        let px = dec.decode().ok()?;
        let (w, h) = dec.dimensions()?;
        if px.len() < w * h * 3 {
            return None;
        }
        (px, w, h, 3, false)
    } else {
        return None;
    };
    // OPENDURU PATCH 0065: 그 색인 점만 투명하게. JPEG도 투명해야 하므로 PNG로 쓴다.
    let (pixels, channels, is_png) = match clear {
        Some(rgb) => {
            let mut out = Vec::with_capacity(w * h * 4);
            for px in pixels.chunks_exact(channels).take(w * h) {
                let c = if channels >= 3 { [px[0], px[1], px[2]] } else { [px[0]; 3] };
                let alpha = if channels % 2 == 0 { px[channels - 1] } else { 255 };
                out.extend_from_slice(&c);
                out.push(if c == rgb { 0 } else { alpha });
            }
            (out, 4, true)
        }
        None => (pixels, channels, is_png),
    };
    // 창(x0..x1, y0..y1)은 그림 밖으로 나갈 수 있다(음수 값 = 둘레를 빈칸으로 늘림).
    let x0 = ((w as f64) * crop[0] as f64 / 100_000.0).round() as i64;
    let y0 = ((h as f64) * crop[1] as f64 / 100_000.0).round() as i64;
    let x1 = w as i64 - ((w as f64) * crop[2] as f64 / 100_000.0).round() as i64;
    let y1 = h as i64 - ((h as f64) * crop[3] as f64 / 100_000.0).round() as i64;
    if x1 <= x0 || y1 <= y0 || (x1 - x0) > 4 * w as i64 + 16 || (y1 - y0) > 4 * h as i64 + 16 {
        return None;
    }
    let (nw, nh) = ((x1 - x0) as usize, (y1 - y0) as usize);
    let padded = x0 < 0 || y0 < 0 || x1 > w as i64 || y1 > h as i64;
    // 빈칸은 PNG면 투명(알파 채널을 더함), JPEG면 흰색.
    let out_channels = if padded && is_png && (channels == 1 || channels == 3) { channels + 1 } else { channels };
    let blank: Vec<u8> = if is_png && padded { vec![0; out_channels] } else { vec![255; out_channels] };
    let mut out_px = Vec::with_capacity(nw * nh * out_channels);
    for y in y0..y1 {
        for x in x0..x1 {
            if x < 0 || y < 0 || x >= w as i64 || y >= h as i64 {
                out_px.extend_from_slice(&blank);
                continue;
            }
            let i = (y as usize * w + x as usize) * channels;
            out_px.extend_from_slice(&pixels[i..i + channels]);
            if out_channels > channels {
                out_px.push(255);
            }
        }
    }
    let channels = out_channels;
    if let Some(thresh) = bilevel {
        let t = thresh as f64 / 100_000.0 * 255.0;
        for px in out_px.chunks_mut(channels) {
            let lum = match channels {
                1 | 2 => px[0] as f64,
                _ => 0.299 * px[0] as f64 + 0.587 * px[1] as f64 + 0.114 * px[2] as f64,
            };
            let v = if thresh == GRAY { lum.round() as u8 } else if lum >= t { 255 } else { 0 };
            let colors = if channels >= 3 { 3 } else { 1 };
            for c in px.iter_mut().take(colors) {
                *c = v;
            }
        }
    }
    let (out_px, nw, nh) = if turn == 0 { (out_px, nw, nh) } else { turn_pixels(&out_px, nw, nh, channels, turn) };
    let mut out = Vec::new();
    if is_png {
        let mut enc = png::Encoder::new(&mut out, nw as u32, nh as u32);
        enc.set_color(match channels {
            1 => png::ColorType::Grayscale,
            2 => png::ColorType::GrayscaleAlpha,
            3 => png::ColorType::Rgb,
            _ => png::ColorType::Rgba,
        });
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(&out_px).ok()?;
        writer.finish().ok()?;
        Some((out, "png"))
    } else {
        if nw > u16::MAX as usize || nh > u16::MAX as usize {
            return None;
        }
        let enc = jpeg_encoder::Encoder::new(&mut out, 92);
        enc.encode(&out_px, nw as u16, nh as u16, jpeg_encoder::ColorType::Rgb).ok()?;
        Some((out, "jpeg"))
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn crops_a_png_and_points_the_picture_at_it() {
        let mut img = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut img, 4, 2);
            enc.set_color(png::ColorType::Grayscale);
            enc.set_depth(png::BitDepth::Eight);
            let mut w = enc.write_header().unwrap();
            w.write_image_data(&[0, 1, 2, 3, 4, 5, 6, 7]).unwrap();
        }
        let doc = r#"<w:p><pic:blipFill><a:blip r:embed="rId5"/><a:srcRect l="50000"/><a:stretch/></pic:blipFill></w:p>"#;
        let rels = r#"<Relationships><Relationship Id="rId5" Type="x" Target="media/a.png"/></Relationships>"#;
        let mut parts = vec![
            ("[Content_Types].xml".to_string(), Some(br#"<Types><Default Extension="png" ContentType="image/png"/></Types>"#.to_vec()), zip::CompressionMethod::Stored),
            ("word/document.xml".to_string(), Some(doc.as_bytes().to_vec()), zip::CompressionMethod::Stored),
            ("word/_rels/document.xml.rels".to_string(), Some(rels.as_bytes().to_vec()), zip::CompressionMethod::Stored),
            ("word/media/a.png".to_string(), Some(img), zip::CompressionMethod::Stored),
        ];
        assert!(super::crop_pictures(&mut parts));
        let doc = String::from_utf8(parts[1].1.clone().unwrap()).unwrap();
        assert!(doc.contains(r#"r:embed="rIdOpenduruCrop1""#) && !doc.contains("srcRect"), "{doc}");
        let new = &parts[4];
        assert_eq!(new.0, "word/media/openduru-crop1.png");
        let mut dec = png::Decoder::new(std::io::Cursor::new(new.1.clone().unwrap())).read_info().unwrap();
        let mut buf = vec![0; dec.output_buffer_size().unwrap()];
        let info = dec.next_frame(&mut buf).unwrap();
        assert_eq!((info.width, info.height), (2, 2));
        assert_eq!(&buf[..4], &[2, 3, 6, 7]);
    }

    #[test]
    fn color_change_clears_one_color_and_grayscale_keeps_lightness() {
        let mut img = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut img, 2, 1);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            enc.write_header().unwrap().write_image_data(&[255, 255, 255, 255, 0, 0]).unwrap();
        }
        let (data, ext) = super::transform_image(&img, None, Some(super::GRAY), super::hex_rgb("FFFFFF"), 0).unwrap();
        assert_eq!(ext, "png");
        let mut dec = png::Decoder::new(std::io::Cursor::new(data)).read_info().unwrap();
        let mut buf = vec![0; dec.output_buffer_size().unwrap()];
        dec.next_frame(&mut buf).unwrap();
        assert_eq!(&buf[..8], &[255, 255, 255, 0, 76, 76, 76, 255]);
    }

    #[test]
    fn bilevel_turns_a_picture_black_and_white() {
        let mut img = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut img, 2, 1);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            let mut w = enc.write_header().unwrap();
            w.write_image_data(&[200, 200, 200, 40, 60, 90]).unwrap();
        }
        let doc = r#"<pic:blipFill><a:blip r:embed="rId1"><a:biLevel thresh="50000"/></a:blip><a:stretch/></pic:blipFill>"#;
        let rels = r#"<Relationships><Relationship Id="rId1" Type="x" Target="media/b.png"/></Relationships>"#;
        let mut parts = vec![
            ("word/document.xml".to_string(), Some(doc.as_bytes().to_vec()), zip::CompressionMethod::Stored),
            ("word/_rels/document.xml.rels".to_string(), Some(rels.as_bytes().to_vec()), zip::CompressionMethod::Stored),
            ("word/media/b.png".to_string(), Some(img), zip::CompressionMethod::Stored),
        ];
        assert!(super::crop_pictures(&mut parts));
        let doc = String::from_utf8(parts[0].1.clone().unwrap()).unwrap();
        assert_eq!(doc, r#"<pic:blipFill><a:blip r:embed="rIdOpenduruCrop1"></a:blip><a:stretch/></pic:blipFill>"#);
        let mut dec = png::Decoder::new(std::io::Cursor::new(parts[3].1.clone().unwrap())).read_info().unwrap();
        let mut buf = vec![0; dec.output_buffer_size().unwrap()];
        dec.next_frame(&mut buf).unwrap();
        assert_eq!(&buf[..6], &[255, 255, 255, 0, 0, 0]);
    }
}