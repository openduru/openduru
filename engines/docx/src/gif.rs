//! GIF 그림을 PNG로 바꾸기(OPENDURU PATCH 0013).
//!
//! 워드는 문서에 든 GIF 그림을 그대로 그리지만, rdocx의 PDF 출력(oxml-pdf)은 PNG·JPEG·TIFF·EMF만
//! 그리고 GIF는 건너뛴다. 그래서 rdocx에 넘기기 전에 GIF 그림의 첫 장면을 PNG로 바꿔 둔다.
//! oxml-pdf는 파일 이름·형식 표시가 아니라 내용 첫 바이트로 형식을 가리므로 이름은 그대로 둬도 된다.
//! GIF 형식은 공개 규격(GIF89a)대로 읽고, 압축은 이미 쓰고 있는 weezl(LZW)로 푼다.

/// GIF면 첫 장면을 RGBA PNG로. GIF가 아니거나 못 읽으면 None.
pub fn gif_to_png(data: &[u8]) -> Option<Vec<u8>> {
    if data.len() < 13 || !(data.starts_with(b"GIF87a") || data.starts_with(b"GIF89a")) {
        return None;
    }
    let u16le = |i: usize| -> Option<usize> { Some(u16::from_le_bytes([*data.get(i)?, *data.get(i + 1)?]) as usize) };
    let sw = u16le(6)?;
    let sh = u16le(8)?;
    let flags = data[10];
    let mut pos = 13;
    let mut global: &[u8] = &[];
    if flags & 0x80 != 0 {
        let n = 3 * (1usize << ((flags & 7) + 1));
        global = data.get(pos..pos + n)?;
        pos += n;
    }
    let mut transparent: Option<u8> = None;
    loop {
        match *data.get(pos)? {
            0x21 => {
                let label = *data.get(pos + 1)?;
                pos += 2;
                if label == 0xF9 && *data.get(pos)? >= 4 {
                    let packed = *data.get(pos + 1)?;
                    if packed & 1 != 0 {
                        transparent = Some(*data.get(pos + 4)?);
                    }
                }
                pos = skip_sub_blocks(data, pos)?;
            }
            0x2C => {
                let left = u16le(pos + 1)?;
                let top = u16le(pos + 3)?;
                let w = u16le(pos + 5)?;
                let h = u16le(pos + 7)?;
                let packed = *data.get(pos + 9)?;
                pos += 10;
                let mut palette = global;
                if packed & 0x80 != 0 {
                    let n = 3 * (1usize << ((packed & 7) + 1));
                    palette = data.get(pos..pos + n)?;
                    pos += n;
                }
                let interlaced = packed & 0x40 != 0;
                let min_code = *data.get(pos)?;
                if !(1..=11).contains(&min_code) {
                    return None;
                }
                pos += 1;
                let mut lzw = Vec::new();
                loop {
                    let n = *data.get(pos)? as usize;
                    pos += 1;
                    if n == 0 {
                        break;
                    }
                    lzw.extend_from_slice(data.get(pos..pos + n)?);
                    pos += n;
                }
                let mut indices = Vec::new();
                let mut dec = weezl::decode::Decoder::new(weezl::BitOrder::Lsb, min_code);
                let _ = dec.into_vec(&mut indices).decode(&lzw);
                let (cw, ch) = (sw.max(left + w), sh.max(top + h));
                if cw == 0 || ch == 0 || cw * ch > 40_000_000 {
                    return None;
                }
                let mut rgba = vec![0u8; cw * ch * 4];
                let rows = row_order(h, interlaced);
                for (k, &y) in rows.iter().enumerate() {
                    for x in 0..w {
                        let Some(&ix) = indices.get(k * w + x) else { continue };
                        if Some(ix) == transparent {
                            continue;
                        }
                        let Some(c) = palette.get(ix as usize * 3..ix as usize * 3 + 3) else { continue };
                        let o = ((top + y) * cw + left + x) * 4;
                        rgba[o..o + 4].copy_from_slice(&[c[0], c[1], c[2], 255]);
                    }
                }
                return encode_png(&rgba, cw as u32, ch as u32);
            }
            _ => return None,
        }
    }
}

fn skip_sub_blocks(data: &[u8], mut pos: usize) -> Option<usize> {
    loop {
        let n = *data.get(pos)? as usize;
        pos += 1 + n;
        if n == 0 {
            return Some(pos);
        }
    }
}

/// 압축을 푼 줄 순서 → 그림의 실제 줄 번호(GIF 격행 저장은 8·8·4·2 간격 네 번).
fn row_order(h: usize, interlaced: bool) -> Vec<usize> {
    if !interlaced {
        return (0..h).collect();
    }
    let mut v = Vec::with_capacity(h);
    for (start, step) in [(0, 8), (4, 8), (2, 4), (1, 2)] {
        v.extend((start..h).step_by(step));
    }
    v
}

fn encode_png(rgba: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
        writer.finish().ok()?;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    #[test]
    fn decodes_tiny_gif() {
        // 1×1 빨간 점(공개 예제 꼴로 직접 만든 GIF89a).
        let gif: &[u8] = &[
            b'G', b'I', b'F', b'8', b'9', b'a', 1, 0, 1, 0, 0x80, 0, 0, 255, 0, 0, 0, 0, 0, 0x2C, 0, 0, 0, 0,
            1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0, 0x3B,
        ];
        let png = super::gif_to_png(gif).expect("png");
        assert!(png.starts_with(b"\x89PNG"));
        let dec = png::Decoder::new(std::io::Cursor::new(png));
        let mut r = dec.read_info().unwrap();
        let mut buf = vec![0; r.output_buffer_size().unwrap()];
        r.next_frame(&mut buf).unwrap();
        assert_eq!(&buf[..4], &[255, 0, 0, 255]);
        assert_eq!(super::row_order(5, true), vec![0, 4, 2, 1, 3]);
    }
}

/// OPENDURU PATCH 0020: 8비트가 아닌 PNG(1·2·4·16비트)를 8비트 PNG로.
/// 워드는 흑백 1비트 PNG 같은 그림도 그리지만 rdocx의 PDF 출력은 8비트 PNG만 풀어 그림이 빠진다.
pub fn png_to_8bit(data: &[u8]) -> Option<Vec<u8>> {
    if data.len() < 29 || &data[..8] != b"\x89PNG\r\n\x1a\n" || &data[12..16] != b"IHDR" || data[24] == 8 {
        return None;
    }
    let mut dec = png::Decoder::new(std::io::Cursor::new(data));
    dec.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = dec.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()?];
    let info = reader.next_frame(&mut buf).ok()?;
    if info.bit_depth != png::BitDepth::Eight {
        return None;
    }
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, info.width, info.height);
        enc.set_color(info.color_type);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(&buf[..info.buffer_size()]).ok()?;
        writer.finish().ok()?;
    }
    Some(out)
}
