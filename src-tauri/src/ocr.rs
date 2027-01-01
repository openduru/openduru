//! 스캔 글자 읽기: 윈도우에 든 글자 읽기(Windows.Media.Ocr)를 이 PC 안에서만 쓴다. 그림을 밖으로 보내지 않는다.

/// 읽은 낱말 하나: 글, x, y, 폭, 높이(그림 px)
type Word = (String, f32, f32, f32, f32);

/// 'ok' | 'lang'(한국어 읽기가 꺼져 있음) | 'os'(윈도우가 아님)
#[tauri::command]
pub async fn ocr_state() -> &'static str {
    imp::state()
}

/// PNG 그림 하나를 읽어 줄마다 낱말을 돌려준다
#[tauri::command]
pub async fn ocr_page(request: tauri::ipc::Request<'_>) -> Result<Vec<Vec<Word>>, String> {
    let tauri::ipc::InvokeBody::Raw(png) = request.body() else {
        return Err("그림이 아닙니다.".into());
    };
    let png = png.clone();
    tauri::async_runtime::spawn_blocking(move || imp::read(&png)).await.map_err(|e| e.to_string())?
}

#[cfg(windows)]
mod imp {
    use super::Word;
    use windows::{
        core::HSTRING,
        Globalization::Language,
        Graphics::Imaging::BitmapDecoder,
        Media::Ocr::OcrEngine,
        Storage::Streams::{DataWriter, InMemoryRandomAccessStream},
    };

    fn korean() -> windows::core::Result<Language> {
        Language::CreateLanguage(&HSTRING::from("ko"))
    }
    pub fn state() -> &'static str {
        match korean().and_then(|l| OcrEngine::IsLanguageSupported(&l)) {
            Ok(true) => "ok",
            _ => "lang",
        }
    }
    pub fn read(png: &[u8]) -> Result<Vec<Vec<Word>>, String> {
        inner(png).map_err(|e| e.message())
    }
    fn inner(png: &[u8]) -> windows::core::Result<Vec<Vec<Word>>> {
        let stream = InMemoryRandomAccessStream::new()?;
        let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0)?)?;
        writer.WriteBytes(png)?;
        writer.StoreAsync()?.join()?;
        writer.FlushAsync()?.join()?;
        let bitmap = BitmapDecoder::CreateAsync(&stream)?.join()?.GetSoftwareBitmapAsync()?.join()?;
        let result = OcrEngine::TryCreateFromLanguage(&korean()?)?.RecognizeAsync(&bitmap)?.join()?;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            let mut words = Vec::new();
            for w in line.Words()? {
                let r = w.BoundingRect()?;
                words.push((w.Text()?.to_string(), r.X, r.Y, r.Width, r.Height));
            }
            lines.push(words);
        }
        Ok(lines)
    }

    #[cfg(test)]
    mod tests {
        /// 그림을 환경 변수로 주면 읽어 본다(글자 읽기가 켜진 윈도우에서만)
        #[test]
        fn reads_a_given_picture() {
            let Ok(path) = std::env::var("OPENDURU_OCR_PNG") else { return };
            assert_eq!(super::state(), "ok");
            let lines = super::read(&std::fs::read(path).unwrap()).unwrap();
            println!("{} 줄, 첫 줄 {:?}", lines.len(), lines.first());
            assert!(!lines.is_empty());
        }
        #[test]
        fn broken_picture_is_an_error() {
            assert!(super::read(b"not a picture").is_err());
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::Word;
    pub fn state() -> &'static str {
        "os"
    }
    pub fn read(_png: &[u8]) -> Result<Vec<Vec<Word>>, String> {
        Err("윈도우에서만 할 수 있습니다.".into())
    }
}
