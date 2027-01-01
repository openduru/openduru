//! HEIC(아이폰 사진) 읽기. 윈도우에 든 그림 풀개만 쓴다. 사진을 밖으로 보내지 않는다.
//! 브라우저 엔진이 여는 형식(JPG·PNG·WEBP 등)은 화면 쪽이 직접 연다.

/// 폭(4바이트)·높이(4바이트)·RGBA 화소. 카메라를 눕혀 찍은 사진은 바로 세우고 색은 sRGB로 맞춘다
#[tauri::command]
pub async fn photo_pixels(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("사진이 아닙니다.".into());
    };
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || imp::pixels(&bytes)).await.map_err(|e| e.to_string())?.map(tauri::ipc::Response::new)
}

#[cfg(windows)]
mod imp {
    use windows::{
        Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode},
        Storage::Streams::{DataWriter, InMemoryRandomAccessStream},
    };

    /// 화소가 1억 개를 넘으면 읽지 않는다(400MB)
    const MOST: u64 = 100_000_000;

    /// 'codec': 이 PC에 풀개가 없다
    pub fn pixels(bytes: &[u8]) -> Result<Vec<u8>, String> {
        inner(bytes).map_err(|e| match e.code().0 as u32 {
            // WINCODEC_ERR_COMPONENTNOTFOUND, COMPONENTINITIALIZEFAILURE, MF_E_TOPO_CODEC_NOT_FOUND
            0x8898_2F50 | 0x8898_2F8B | 0xC00D_5212 => "codec".into(),
            _ => e.message(),
        })
    }
    fn inner(bytes: &[u8]) -> windows::core::Result<Vec<u8>> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0)?)?;
        writer.WriteBytes(bytes)?;
        writer.StoreAsync()?.join()?;
        writer.FlushAsync()?.join()?;
        let d = BitmapDecoder::CreateAsync(&stream)?.join()?;
        let (w, h) = (d.OrientedPixelWidth()?, d.OrientedPixelHeight()?);
        if w == 0 || h == 0 || w as u64 * h as u64 > MOST {
            return Err(windows::core::Error::new(windows::core::HRESULT(0x8007_000Eu32 as i32), "사진이 너무 큽니다."));
        }
        let data = d
            .GetPixelDataTransformedAsync(BitmapPixelFormat::Rgba8, BitmapAlphaMode::Straight, &BitmapTransform::new()?, ExifOrientationMode::RespectExifOrientation, ColorManagementMode::ColorManageToSRgb)?
            .join()?
            .DetachPixelData()?;
        let mut out = Vec::with_capacity(data.len() + 8);
        out.extend_from_slice(&w.to_le_bytes());
        out.extend_from_slice(&h.to_le_bytes());
        out.extend_from_slice(&data);
        Ok(out)
    }

    #[cfg(test)]
    mod tests {
        /// HEIC 사진을 환경 변수로 주면 읽어 본다
        #[test]
        fn reads_a_given_photo() {
            let Ok(path) = std::env::var("OPENDURU_HEIC") else { return };
            let px = super::pixels(&std::fs::read(path).unwrap()).unwrap();
            let n = |i: usize| u32::from_le_bytes(px[i..i + 4].try_into().unwrap()) as usize;
            println!("{} x {}", n(0), n(4));
            assert_eq!(px.len(), 8 + n(0) * n(4) * 4);
        }
        #[test]
        fn broken_photo_is_an_error() {
            assert!(super::pixels(b"not a photo").is_err());
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn pixels(_bytes: &[u8]) -> Result<Vec<u8>, String> {
        Err("os".into())
    }
}
