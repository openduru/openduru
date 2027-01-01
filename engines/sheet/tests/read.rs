//! 엑셀 읽기: 형식마다 값과 모양, 암호, 깨진 파일
use openduru_sheet::{Book, Fail};
use serde_json::Value;

fn file(n: &str) -> Vec<u8> {
    std::fs::read(format!("{}/../../tests/fixtures/sheet/{n}", env!("CARGO_MANIFEST_DIR"))).unwrap()
}
fn sheet(b: &Book, at: usize) -> Value {
    serde_json::from_str(&b.sheet(at).unwrap()).unwrap()
}
fn cell(s: &Value, r: u64, c: u64) -> Value {
    s["cells"].as_array().unwrap().iter().find(|x| x[0] == r && x[1] == c).cloned().unwrap_or(Value::Null)
}
fn look(s: &Value, r: u64, c: u64) -> Value {
    s["looks"][cell(s, r, c)[3].as_u64().unwrap() as usize].clone()
}

#[test]
fn reads_values_and_looks() {
    let b = Book::open(&file("성적표.xlsx"), None).unwrap();
    let list = b.sheets();
    assert_eq!(list["sheets"].as_array().unwrap().iter().map(|s| (s["name"].as_str().unwrap(), s["hidden"].as_bool().unwrap())).collect::<Vec<_>>(), [("성적표", false), ("그림과 차트", false), ("숨긴 시트", true)]);
    assert_eq!(list["sheets"][1]["tab"], "#00b050");
    let s = sheet(&b, 0);
    assert_eq!(cell(&s, 0, 0)[2], "6학년 1반 1학기 성적표");
    let l = look(&s, 0, 0);
    assert_eq!((l["font"].as_str(), l["size"].as_u64(), l["bold"].as_bool(), l["ink"].as_str(), l["h"].as_str(), l["v"].as_str()), (Some("맑은 고딕"), Some(18), Some(true), Some("#1f3864"), Some("center"), Some("middle")));
    assert_eq!(cell(&s, 1, 1)[2], "2026년 7월 20일");
    assert_eq!(cell(&s, 15, 0)[2], "1,234,567.89");
    assert_eq!(cell(&s, 15, 1)[2], "25.6%");
    assert_eq!(cell(&s, 15, 2)[2], "-5,300");
    assert_eq!(cell(&s, 15, 2)[5]["k"], "#ff0000");
    assert_eq!(cell(&s, 15, 0)[5]["k"], Value::Null);
    assert_eq!(cell(&s, 15, 3)[2], "2026-07-20 14:05");
    assert_eq!(look(&s, 3, 0)["fill"], "#4472c4");
    assert_eq!(look(&s, 3, 0)["bt"], serde_json::json!([2, "#000000"]));
    assert_eq!(s["merges"], serde_json::json!([[0, 0, 0, 7]]));
    assert_eq!(s["freeze"], serde_json::json!([4, 2]));
    assert_eq!(s["conds"].as_array().unwrap().len(), 3);
    assert_eq!(s["conds"][0]["look"], serde_json::json!({ "ink": "#9c0006", "fill": "#ffc7ce" }));
    assert_eq!(s["hideRows"], serde_json::json!([14]));
    assert_eq!(s["notes"][0][2], "칭찬 도장 10개");
    let s = sheet(&b, 1);
    assert_eq!(s["lines"], false);
    assert_eq!(s["charts"].as_array().unwrap().iter().map(|c| c["kind"].as_str().unwrap()).collect::<Vec<_>>(), ["bar", "line", "pie"]);
    assert_eq!(b.image(1, 0).unwrap().0, "image/png");
    assert!(b.image(1, 0).unwrap().1.starts_with(b"\x89PNG"));
    assert!(b.sheet(9).is_none() && b.image(0, 9).is_none());
}
#[test]
fn reads_old_and_open_formats() {
    for n in ["옛엑셀.xls", "옛엑셀.ods"] {
        let s = sheet(&Book::open(&file(n), None).unwrap(), 0);
        assert_eq!(cell(&s, 0, 0)[2], "체험 학습비 납부", "{n}");
        assert_eq!(cell(&s, 3, 1)[2], "2026-04-03", "{n}");
        assert!(cell(&s, 3, 2)[2].as_str().unwrap().contains("16,000"), "{n}: {}", cell(&s, 3, 2));
        assert_eq!(look(&s, 0, 0)["bold"], true, "{n}");
        assert_eq!(s["merges"], serde_json::json!([[0, 0, 0, 2]]), "{n}");
    }
}
#[test]
fn asks_for_the_password() {
    let f = file("암호.xlsx");
    let why = |p| Book::open(&f, p).err().map(|Fail(c, _)| c);
    assert_eq!(why(None), Some("password"));
    assert_eq!(why(Some("틀림")), Some("wrong-password"));
    assert_eq!(cell(&sheet(&Book::open(&f, Some("비밀1234")).unwrap(), 0), 4, 1)[2], "김하늘");
}
#[test]
fn damaged_files_are_errors() {
    assert_eq!(Book::open(b"<html>", None).err().unwrap().0, "unknown");
    assert_eq!(Book::open(b"", None).err().unwrap().0, "unknown");
    for n in ["성적표.xlsx", "옛엑셀.xls", "옛엑셀.ods"] {
        let f = file(n);
        for k in 0..60 {
            let _ = Book::open(&f[..f.len() * k / 60], None).map(|b| b.sheet(0));
            let mut g = f.clone();
            for j in 0..8 {
                let at = (k * 7919 + j * 104_729) % g.len();
                g[at] ^= 0x55;
            }
            let _ = Book::open(&g, None).map(|b| b.sheet(0));
        }
    }
}
#[test]
fn finds_the_fill_written_as_background() {
    use openduru_sheet::plain_fills;
    let wrap = |s: &str| format!("<styleSheet><dxfs count=\"2\">{s}</dxfs><x/></styleSheet>");
    assert_eq!(plain_fills(&wrap("<dxf><fill><patternFill/></fill></dxf><dxf><fill><patternFill><bgColor rgb=\"FFFFC7CE\"/></patternFill></fill></dxf>")).unwrap(),
        wrap("<dxf><fill><patternFill/></fill></dxf><dxf><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FFFFC7CE\"/><bgColor rgb=\"FFFFC7CE\"/></patternFill></fill></dxf>"));
    for same in ["", "<dxf><fill><patternFill patternType=\"solid\"><fgColor rgb=\"FF112233\"/></patternFill></fill></dxf>", "<dxf><fill><patternFill patternType=\"gray125\"><bgColor rgb=\"FF112233\"/></patternFill></fill></dxf>", "<dxf><fill><patternFill>"] {
        assert_eq!(plain_fills(&wrap(same)), None);
    }
}

/// 글 없이 모양만 있는 칸을 놓치지 않는다
#[test]
fn keeps_the_look_of_empty_cells() {
    use openduru_sheet::plain_cells;
    let to = |s: &str| plain_cells(s.as_bytes()).map(|b| String::from_utf8(b).unwrap().replace('\u{F8F0}', "□"));
    assert_eq!(to(r#"<row r="1"><c r="A1" s="2"></c><c r="B1"><v></v></c><c r="C1" s="3"/></row>"#).unwrap(), r#"<row r="1"><c r="A1" s="2" t="str"><v>□</v></c><c r="B1"><v></v></c><c r="C1" s="3" t="str"><v>□</v></c></row>"#);
    assert_eq!(to(r#"<c r="A1" t="inlineStr" s="2"/>"#).unwrap(), r#"<c r="A1" s="2" t="str"><v>□</v></c>"#);
    for same in [r#"<c r="A1"/><c r="B1" s="1"><v>1</v></c><c r="C1" s="0"/>"#, r#"<cols><col min="1" s="2"/></cols>"#, "", "<c "] {
        assert_eq!(to(same), None);
    }
}
