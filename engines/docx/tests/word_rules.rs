//! 워드가 만든 PDF로 잰 배치 규칙. 문서는 여기서 그때그때 만들고, 줄 간격을 정확히(exact) 주어 글꼴에 매이지 않게 한다.
//! 규칙마다의 설명은 `vendor/PATCHES.md`의 같은 번호에 있다.

use oxml_layout::PositionedElement;
use std::io::{Cursor, Write};

const NS: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture""#;

/// 쪽 400x300pt, 여백 50pt 문서.
fn package(body: &str) -> Vec<u8> {
    let mut png = Vec::new();
    {
        let mut e = png::Encoder::new(&mut png, 1, 1);
        e.set_color(png::ColorType::Rgb);
        e.write_header().unwrap().write_image_data(&[200, 0, 0]).unwrap();
    }
    let document = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><w:document {NS}><w:body>{body}<w:sectPr><w:pgSz w:w="8000" w:h="6000"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>"#
    );
    let settings = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><w:settings {NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>"#
    );
    const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const PKG: &str = "http://schemas.openxmlformats.org/package/2006";
    const WML: &str = "application/vnd.openxmlformats-officedocument.wordprocessingml";
    let parts: Vec<(&str, Vec<u8>)> = vec![
        ("[Content_Types].xml", format!(r#"<Types xmlns="{PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="{WML}.document.main+xml"/><Override PartName="/word/settings.xml" ContentType="{WML}.settings+xml"/></Types>"#).into_bytes()),
        ("_rels/.rels", format!(r#"<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="word/document.xml"/></Relationships>"#).into_bytes()),
        ("word/_rels/document.xml.rels", format!(r#"<Relationships xmlns="{PKG}/relationships"><Relationship Id="rId1" Type="{REL}/settings" Target="settings.xml"/><Relationship Id="rId2" Type="{REL}/image" Target="media/a.png"/></Relationships>"#).into_bytes()),
        ("word/document.xml", document.into_bytes()),
        ("word/settings.xml", settings.into_bytes()),
        ("word/media/a.png", png),
    ];
    let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in parts {
        z.start_file(name, zip::write::SimpleFileOptions::default()).unwrap();
        z.write_all(&data).unwrap();
    }
    z.finish().unwrap().into_inner()
}

/// (쪽, 글, 왼쪽, 글자 밑줄 자리). 그림은 글이 "[그림]"이고 자리는 왼쪽 위.
type Placed = (usize, String, f64, f64);

fn walk(page: usize, e: &PositionedElement, dx: f64, dy: f64, out: &mut Vec<Placed>) {
    match e {
        PositionedElement::Text(run) if !run.text.trim().is_empty() => {
            out.push((page, run.text.trim().to_string(), run.origin.x + dx, run.origin.y + dy));
        }
        PositionedElement::Image { rect, .. } => out.push((page, "[그림]".into(), rect.x + dx, rect.y + dy)),
        PositionedElement::Group(g) => {
            for c in &g.children {
                walk(page, c, dx + g.transform.e, dy + g.transform.f, out);
            }
        }
        PositionedElement::MarkedContent { children, .. } => {
            for c in children {
                walk(page, c, dx, dy, out);
            }
        }
        _ => {}
    }
}

fn lay(body: &str) -> Vec<Placed> {
    let doc = rdocx::Document::from_bytes(&package(body)).unwrap();
    let result = doc.layout_deterministic().unwrap();
    let mut out = Vec::new();
    for (k, page) in result.layout.pages.iter().enumerate() {
        for e in &page.elements {
            walk(k + 1, e, 0.0, 0.0, &mut out);
        }
    }
    out
}

fn find<'a>(placed: &'a [Placed], text: &str) -> &'a Placed {
    placed.iter().find(|p| p.1 == text).unwrap_or_else(|| panic!("{text} 없음: {placed:?}"))
}

fn run(size: u32, text: &str) -> String {
    format!(r#"<w:r><w:rPr><w:sz w:val="{}"/></w:rPr><w:t xml:space="preserve">{text}</w:t></w:r>"#, size * 2)
}

/// 한 줄이 딱 20pt인 문단.
fn exact(text: &str) -> String {
    format!(r#"<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="400" w:lineRule="exact"/></w:pPr>{}</w:p>"#, run(10, text))
}

fn plain(runs: &str) -> String {
    format!(r#"<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr>{runs}</w:p>"#)
}

#[test]
fn a_big_blank_does_not_open_the_line() {
    // 0078
    let after = |runs: String| find(&lay(&(plain(&runs) + &plain(&run(10, "next")))), "next").3;
    let normal = after(run(10, "a") + &run(10, " ") + &run(10, "b"));
    assert!((after(run(10, "a") + &run(40, " ") + &run(10, "b")) - normal).abs() < 0.01);
    // 줄 바꿈 없는 빈칸은 글자로 센다.
    assert!(after(run(10, "a") + &run(40, "\u{a0}") + &run(10, "b")) > normal + 20.0);
}

fn table(props: &str, rows: &str) -> String {
    format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/>{props}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>{rows}</w:tbl>"#
    )
}

fn cell(props: &str, inside: &str) -> String {
    format!(r#"<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>{props}</w:tcPr>{inside}</w:tc>"#)
}

#[test]
fn a_row_split_over_pages_keeps_its_margins_on_both_sides() {
    // 0079: 쪽 안쪽 높이 200pt, 칸 위아래 여백 15pt, 줄 20pt. 위 15 + 아래 15를 빼면 첫 쪽에 여덟 줄만 든다.
    let margins = r#"<w:tblCellMar><w:top w:w="300" w:type="dxa"/><w:bottom w:w="300" w:type="dxa"/></w:tblCellMar>"#;
    let lines: String = (0..12).map(|k| exact(&format!("L{k}"))).collect();
    let placed = lay(&(table(margins, &format!("<w:tr>{}{}</w:tr>", cell("", &lines), cell("", &exact("side")))) + &exact("end")));
    let first = find(&placed, "L0");
    assert_eq!((find(&placed, "L7").0, find(&placed, "L8").0), (1, 2));
    // 다음 쪽 조각도 위 여백을 갖는다.
    assert!((find(&placed, "L8").3 - first.3).abs() < 0.01);
    // 표 뒤 문단: 네 줄, 아래 여백 15pt, 그리고 위 여백 15pt만큼 덜 내려간 자리.
    assert!((find(&placed, "end").3 - (first.3 + 4.0 * 20.0 + 15.0)).abs() < 0.01);
}

#[test]
fn a_merged_cell_goes_on_over_the_page() {
    // 0077
    let lines: String = (0..14).map(|k| exact(&format!("M{k}"))).collect();
    let tall = r#"<w:trPr><w:trHeight w:val="2800" w:hRule="exact"/></w:trPr>"#;
    let rows = format!(
        "<w:tr>{tall}{}{}</w:tr><w:tr>{tall}{}{}</w:tr>",
        cell(r#"<w:vMerge w:val="restart"/>"#, &lines),
        cell("", &exact("r1")),
        cell("<w:vMerge/>", &exact("")),
        cell("", &exact("r2")),
    );
    let placed = lay(&table("", &rows));
    // 첫 쪽에는 140pt짜리 행 하나만 들어가므로 일곱 줄, 나머지는 다음 쪽 행 옆에서 이어진다.
    for k in 0..14 {
        let name = format!("M{k}");
        assert_eq!(placed.iter().filter(|p| p.1 == name).count(), 1, "{name}: {placed:?}");
        assert_eq!(find(&placed, &name).0, if k < 7 { 1 } else { 2 }, "{placed:?}");
    }
    assert!((find(&placed, "M7").3 - find(&placed, "r2").3).abs() < 0.01);

    // 합침 칸 때문에 늘어난 마지막 행은 쪽 끝에서 나뉜다.
    let short = r#"<w:trPr><w:trHeight w:val="600" w:hRule="atLeast"/></w:trPr>"#;
    let rows = format!(
        "<w:tr>{short}{}{}</w:tr><w:tr>{short}{}{}</w:tr>",
        cell(r#"<w:vMerge w:val="restart"/>"#, &lines),
        cell("", &exact("r1")),
        cell("<w:vMerge/>", &exact("")),
        cell("", &exact("r2")),
    );
    let placed = lay(&(table("", &rows) + &exact("end")));
    assert_eq!((find(&placed, "r2").0, find(&placed, "M9").0, find(&placed, "M10").0), (1, 1, 2), "{placed:?}");
    assert!((find(&placed, "end").3 - find(&placed, "M13").3 - 20.0).abs() < 0.01);
}

#[test]
fn text_goes_beside_a_floating_table_and_below_when_it_does_not_fit() {
    // 0074: 본문 폭 300pt, 띄운 표 200pt
    let float = |x: u32| {
        let at = format!(r#"<w:tblpPr w:leftFromText="0" w:rightFromText="0" w:vertAnchor="text" w:horzAnchor="margin" w:tblpX="{x}" w:tblpY="1"/>"#);
        let row = format!("<w:tr>{}{}</w:tr>", cell("", &(exact("f1") + &exact("f2"))), cell("", &exact("g")));
        table(&at, &row)
    };
    let beside = lay(&(float(1) + &exact("word")));
    let word = find(&beside, "word");
    assert!(word.2 >= 249.0 && (word.3 - find(&beside, "f1").3).abs() < 3.0, "{beside:?}");
    // 양옆이 18.5pt 이하로 남으면 표 아래로 내려간다.
    let wide = float(1).replace(r#"w:w="4000""#, r#"w:w="5800""#).replace(r#"w:w="2000""#, r#"w:w="2900""#);
    let below = lay(&(wide + &exact("word")));
    assert!(find(&below, "word").3 >= find(&below, "f1").3 + 39.0, "{below:?}");
}

#[test]
fn pictures_in_a_row_go_to_the_next_line() {
    // 0076: 본문 폭 300pt에 180pt 그림 둘
    let picture = r#"<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="2286000" cy="508000"/><wp:docPr id="1" name="p"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="p"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2286000" cy="508000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"#;
    let placed = lay(&plain(&picture.repeat(2)));
    let pictures: Vec<_> = placed.iter().filter(|p| p.1 == "[그림]").collect();
    assert_eq!(pictures.len(), 2);
    assert!((pictures[0].2 - pictures[1].2).abs() < 0.01 && pictures[1].3 >= pictures[0].3 + 40.0, "{placed:?}");
}

#[test]
fn a_justified_line_squeezes_its_blanks_to_take_one_more_word() {
    // 0072: 낱말 사이를 4분의 1까지 좁혀 낱말 하나를 더 넣는다. 왼쪽 맞춤은 좁히지 않는다.
    let words = "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj";
    let lines = |align: &str, right: u32| {
        let p = format!(r#"<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="400" w:lineRule="exact"/><w:ind w:right="{right}"/><w:jc w:val="{align}"/></w:pPr>{}</w:p>"#, run(10, words));
        let placed = lay(&p);
        let mut rows: Vec<i64> = placed.iter().map(|p| p.3.round() as i64).collect();
        rows.dedup();
        rows.len()
    };
    // 오른쪽 들여쓰기를 1pt씩 늘리며 줄 수가 바뀌는 자리를 찾는다.
    let turn = |align: &str| (0..4000).step_by(20).find(|r| lines(align, *r) > 1).unwrap();
    let (left, both) = (turn("left"), turn("both"));
    assert!(both > left + 40, "왼쪽 맞춤 {left}, 양쪽 맞춤 {both}");
}

/// 0095: 칸 안의 표가 쪽을 넘으면 그 표의 행에서 나뉘고, 글이 하나도 사라지지 않는다.
#[test]
fn a_table_inside_a_cell_goes_on_over_the_page() {
    let rows = (1..=25)
        .map(|k| format!("<w:tr>{}</w:tr>", cell("", &exact(&format!("R{k}")))))
        .collect::<String>();
    let inner = table("", &rows);
    let placed = lay(&(table("", &format!("<w:tr>{}</w:tr>", cell("", &format!("{}{inner}{}", exact("head"), exact("tail"))))) + &exact("end")));
    assert_eq!(find(&placed, "head").0, 1);
    for k in 1..=25 {
        assert_eq!(placed.iter().filter(|p| p.1 == format!("R{k}")).count(), 1, "R{k}");
    }
    assert_eq!(find(&placed, "R1").0, 1);
    assert!(find(&placed, "R25").0 >= 3);
    assert_eq!(find(&placed, "tail").0, find(&placed, "R25").0);
    assert!(placed.iter().all(|p| p.3 < 252.0), "본문 아래로 나감: {placed:?}");
}

/// 0096: 탭을 채우는 점은 빈틈없이 이어지고, 쪽 왼쪽 끝에서 잰 눈금에 놓여 줄마다 자리가 맞는다.
#[test]
fn tab_leaders_line_up() {
    let line = |text: &str| {
        format!(
            r#"<w:p><w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="5000"/></w:tabs></w:pPr>{}<w:r><w:tab/></w:r>{}</w:p>"#,
            run(10, text),
            run(10, "9")
        )
    };
    let placed = lay(&(line("abc") + &line("abcdefghi")));
    let dots = placed.iter().filter(|p| p.1.starts_with("..")).collect::<Vec<_>>();
    assert_eq!(dots.len(), 2);
    let step = (dots[1].2 - dots[0].2) / (dots[0].1.len() - dots[1].1.len()) as f64;
    assert!((dots[0].2 / step - (dots[0].2 / step).round()).abs() < 1e-3, "{dots:?}");
}

/// 0088·0100: 하이픈 뒤에서는 늘 끊고, 긴 줄표는 앞 낱말에 붙어 다닌다.
#[test]
fn dashes_end_a_line_and_never_start_one() {
    let narrow = |text: &str| {
        lay(&format!(r#"<w:p><w:pPr><w:ind w:right="4900"/></w:pPr>{}</w:p>"#, run(10, text)))
            .into_iter()
            .map(|p| p.1)
            .collect::<Vec<_>>()
    };
    let lines = narrow("value abcdefgh\u{2014}");
    assert!(lines.iter().all(|line| !line.starts_with('\u{2014}')), "{lines:?}");
    let lines = narrow("value -5555555555");
    assert!(lines.iter().any(|line| line.ends_with('-')), "{lines:?}");
}

/// 0123: 같은 쪽에 이어지는 구역은 단 수나 여백이 달라도, 용지가 1twip 어긋나도 새 쪽을 열지 않는다. 뒤 구역이 이어지면 단의 높이를 고른다.
#[test]
fn sections_go_on_along_the_same_page() {
    let end = |height: u32, cols: &str| {
        format!(r#"<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="400" w:lineRule="exact"/><w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="8000" w:h="{height}"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="0" w:footer="0" w:gutter="0"/>{cols}</w:sectPr></w:pPr>"#)
    };
    let last = |text: &str, height: u32, cols: &str| format!("{}{}</w:p>", end(height, cols), run(20, text));
    let two = r#"<w:cols w:num="2" w:space="400"/>"#;
    let body = format!("{}{}{}{}{}{}", last("A1", 6000, ""), exact("B1"), exact("B2"), exact("B3"), last("B4", 6001, two), last("C1", 6000, ""));
    let p = lay(&body);
    let at = |t: &str| { let f = find(&p, t); (f.0, f.2, f.3) };
    let (a, b1, b2, b3, b4, c1) = (at("A1"), at("B1"), at("B2"), at("B3"), at("B4"), at("C1"));
    assert!([a, b1, b2, b3, b4, c1].iter().all(|x| x.0 == a.0), "{p:?}");
    assert!((b1.2 - a.2 - 20.0).abs() < 0.6 && (b3.2 - b1.2).abs() < 0.6 && (b4.2 - b2.2).abs() < 0.6, "{p:?}");
    assert!((b1.1 - a.1).abs() < 0.6 && b3.1 > b1.1 + 100.0, "{p:?}");
    assert!((c1.2 - b2.2 - 20.0).abs() < 0.6, "{p:?}");
}
