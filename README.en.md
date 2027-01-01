# OpenDuru: Open-source File Opener

Open, edit, and convert HWP, Word, Excel, PDF, photos, videos, and archives. No ads, no sign-in.

*Duru (두루) is Korean for "all around" or "for everyone."* In Korean the app is called **두루두루**.

[Website](https://openduru.com/en/) · [Use it in your browser](https://web.openduru.com) · [Download](https://github.com/openduru/openduru/releases) · [한국어](README.md)

## What it does

| Files | View | Edit |
|---|---|---|
| **HWP, HWPX** (Hancom Hangul documents), ODT | Yes | Text, formatting, tables, images. Save as HWP or HWPX |
| **PDF** | Yes | Reorder, merge, split, annotate, fill out forms, set passwords |
| **Word** (DOCX) | Yes | Beta |
| **Excel** (XLSX, XLS, XLSB, ODS) | Yes | Beta, for XLSX and XLSM |
| **PowerPoint** (PPTX) | Yes | Beta |
| **Photos** (JPG, PNG, HEIC, WEBP, TIFF and more) | Yes | Crop, rotate, annotate, hide faces and names |
| **Video and audio** | Yes | Trim and merge audio |
| **Archives** (ZIP, 7Z, RAR, EGG, ALZ and more) | Yes | Extract, create ZIP and 7Z |
| **Text** (TXT, Markdown, CSV) | Yes | Yes |

- **Convert:** HWP, Word, and images to PDF; PDF to images; and PDF to HWP or Word (beta)
- **Private:** your files are opened and edited on your device. Nothing is uploaded, even on the web
- **Languages:** English and Korean. Spelling explanations are in Korean only

Documents may not look exactly the same as in Hancom Office or Microsoft Office. Keep a copy of the original for important files.

## Install

- **Windows 10 or 11:** download the installer from [Releases](https://github.com/openduru/openduru/releases). It isn't signed yet, so Windows will show a blue warning screen. Click **More info**, then **Run anyway**. You can verify the download using the SHA-256 checksum in the release notes.
- **Android:** see the [website](https://openduru.com/en/#download).
- **Web:** open [web.openduru.com](https://web.openduru.com). In Chrome or Edge you can also install it as an app.
- **Mac and iPhone:** planned.

## Build

You need Node.js 22.13 or later.

```bash
npm install
npm test            # run tests
npm run dev         # run in a browser: http://localhost:5173
npm run web         # build the web version (dist-web)
```

Build the Windows app on Windows. You also need Rust (MSVC toolchain), Visual Studio C++ Build Tools, and WebView2.

```bash
node tools/mpv/get.mjs # get the video player (once)
npm run tauri dev   # run as a Windows app
npm run tauri build # build the installer
```

The documentation in [docs](docs) is in Korean. Start with [BUILD-windows.md](docs/BUILD-windows.md).

## Contributing

Pull requests of any size are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). For security issues, see [SECURITY.md](SECURITY.md).

Other questions: [help@openduru.com](mailto:help@openduru.com)

## License

[MIT](LICENSE). Third-party licenses and trademark notices are in [NOTICE.md](NOTICE.md).

This product was developed with reference to the published HWP document file (.hwp) specification of Hancom Inc. "Hangul", "Hancom", "HWP" and "HWPX" are trademarks of Hancom Inc. OpenDuru is an independent project and is not affiliated with Hancom or Microsoft.
