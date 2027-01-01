//! 엑셀 표시 형식. 정품 엑셀(한국어판)이 보여 주는 글을 형식 180가지와 값 26가지로 재어 맞췄다.
//! 뼈대는 betteroffice의 것을 쓰고, 한국어판에서 다른 것(기본 형식 번호, 요일, 한글 숫자, 1900년의 요일)을 형식 글을 고쳐 넣어 맞춘다.
use std::sync::OnceLock;
use xlsx_model::numfmt::{format_value_with_separators, FormatConventions, FormatPartKind, DateConventions, NumberSeparators};
use xlsx_model::{CellValue, DateSystem};

/// text: 보일 글 · color: 형식이 정한 색(#rrggbb) · fill: 칸을 채워 되풀이할 글자(`* `)와 그 자리(몇 번째 글자 앞)
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Shown {
    pub text: String,
    pub color: Option<String>,
    pub fill: Option<(usize, char)>,
}

/// 형식 번호의 뜻. 파일에는 번호만 적히고 뜻은 엑셀의 언어를 따른다
pub fn builtin(id: u16) -> Option<&'static str> {
    Some(match id {
        0 => "General",
        1 | 59 => "0",
        2 | 60 => "0.00",
        3 | 61 => "#,##0",
        4 | 62 => "#,##0.00",
        5 | 63 => "\"₩\"#,##0;-\"₩\"#,##0",
        6 | 64 => "\"₩\"#,##0;[Red]-\"₩\"#,##0",
        7 | 65 => "\"₩\"#,##0.00;-\"₩\"#,##0.00",
        8 | 66 => "\"₩\"#,##0.00;[Red]-\"₩\"#,##0.00",
        9 | 67 => "0%",
        10 | 68 => "0.00%",
        11 => "0.00E+00",
        12 | 69 => "# ?/?",
        13 | 70 => "# ??/??",
        14 | 35 | 53 | 56 | 71 | 72 => "yyyy\\-mm\\-dd",
        15 => "dd\\-mmm\\-yy",
        16 => "dd\\-mmm",
        17 | 75 => "mmm\\-yy",
        18 => "h:mm AM/PM",
        19 => "h:mm:ss AM/PM",
        20 => "h:mm",
        21 => "h:mm:ss",
        22 | 78 => "yyyy\\-mm\\-dd h:mm",
        23 => "\\$#,##0_);(\\$#,##0)",
        24 => "\\$#,##0_);[Red](\\$#,##0)",
        25 => "\\$#,##0.00_);(\\$#,##0.00)",
        26 => "\\$#,##0.00_);[Red](\\$#,##0.00)",
        27 | 36 | 50 | 57 => "yyyy\"年\" mm\"月\" dd\"日\"",
        28 | 29 | 51 | 54 | 58 => "mm\\-dd",
        30 => "mm\\-dd\\-yy",
        31 => "yyyy\"년\" mm\"월\" dd\"일\"",
        32 => "h\"시\" mm\"분\"",
        33 => "h\"시\" mm\"분\" ss\"초\"",
        34 | 52 | 55 => "yyyy\\/mm\\/dd",
        37 => "#,##0;-#,##0",
        38 => "#,##0;[Red]-#,##0",
        39 => "#,##0.00;-#,##0.00",
        40 => "#,##0.00;[Red]-#,##0.00",
        41 => "_-* #,##0_-;-* #,##0_-;_-* \"-\"_-;_-@_-",
        42 => "_-\"₩\"* #,##0_-;-\"₩\"* #,##0_-;_-\"₩\"* \"-\"_-;_-@_-",
        43 => "_-* #,##0.00_-;-* #,##0.00_-;_-* \"-\"??_-;_-@_-",
        44 => "_-\"₩\"* #,##0.00_-;-\"₩\"* #,##0.00_-;_-\"₩\"* \"-\"??_-;_-@_-",
        45 => "mm:ss",
        46 => "[h]:mm:ss",
        47 | 81 => "mm:ss.0",
        48 => "##0.0E+0",
        49 => "@",
        _ => return None,
    })
}

const LONG_DATE: &str = "yyyy\"년\" m\"월\" d\"일\" aaaa";
const TIME: &str = "[$-412]AM/PM h:mm:ss";
/// 엑셀이 날짜로 보이는 가장 큰 수(9999-12-31)의 다음 날
const LAST_DAY: f64 = 2_958_466.0;

/// 형식 글의 조각. 따옴표와 역슬래시로 적은 글은 Kept, 대괄호는 Mark, 나머지는 한 글자씩
#[derive(Clone, Debug, PartialEq)]
enum Bit { Kept(String), Mark(String), Char(char) }
use Bit::*;

fn split(code: &str) -> Vec<Vec<Bit>> {
    let (mut out, mut it) = (vec![Vec::new()], code.chars());
    while let Some(c) = it.next() {
        let bit = match c {
            ';' => { out.push(Vec::new()); continue; }
            '"' => { let mut s = String::from("\""); for c in it.by_ref() { s.push(c); if c == '"' { break; } } if s.len() < 2 || !s.ends_with('"') { s.push('"'); } Kept(s) }
            '[' => { let mut s = String::new(); for c in it.by_ref() { if c == ']' { break; } s.push(c); } Mark(s) }
            '\\' | '_' | '*' => match it.next() { Some(n) => Kept([c, n].iter().collect()), None => continue },
            c => Char(c),
        };
        out.last_mut().unwrap().push(bit);
    }
    out
}
fn join(parts: &[Vec<Bit>]) -> String {
    let mut s = String::new();
    for (i, p) in parts.iter().enumerate() {
        if i > 0 { s.push(';'); }
        for b in p { match b { Kept(k) => s.push_str(k), Mark(m) => { s.push('['); s.push_str(m); s.push(']'); } Char(c) => s.push(*c) } }
    }
    s
}
fn quoted(s: &str) -> Bit { Kept(format!("\"{s}\"")) }
/// at부터 이어지는 글자가 word인가(대소문자를 가리지 않는다)
fn says(p: &[Bit], at: usize, word: &str) -> bool {
    word.chars().enumerate().all(|(i, w)| matches!(p.get(at + i), Some(Char(c)) if c.eq_ignore_ascii_case(&w)))
}
fn run(p: &[Bit], at: usize) -> usize {
    let Some(Char(first)) = p.get(at) else { return 0 };
    p[at..].iter().take_while(|b| matches!(b, Char(c) if c.eq_ignore_ascii_case(first))).count()
}

/// 말: 형식에 적힌 [$-412] 따위. 없으면 빈 글
fn tongue(p: &[Bit]) -> &'static str {
    for b in p {
        let Mark(m) = b else { continue };
        let Some(tag) = m.strip_prefix('$').and_then(|m| m.split_once('-')).map(|x| x.1.to_ascii_lowercase()) else { continue };
        let id = u32::from_str_radix(tag.split(',').next().unwrap_or(""), 16).map(|n| n & 0x3ff).unwrap_or(0);
        return match tag.as_str() {
            "f800" | "x-sysdate" => "date",
            "f400" | "x-systime" => "time",
            t if t.starts_with("ko") || id == 0x12 => "ko",
            t if t.starts_with("ja") || id == 0x11 => "ja",
            t if t.starts_with("zh") || id == 0x04 => "zh",
            t if t.starts_with("en") || id == 0x09 => "en",
            _ => "other",
        };
    }
    ""
}

/// 형식의 한 구역이 날짜나 시각을 보이는가
fn dated(p: &[Bit]) -> bool {
    let mut i = 0;
    let digits = p.iter().any(|b| matches!(b, Char('0' | '#' | '?')));
    while i < p.len() {
        if says(p, i, "general") { i += 7; continue; }
        match &p[i] {
            Mark(m) if !m.is_empty() && m.chars().all(|c| "hmsHMS".contains(c)) => return true,
            Char(c) if "ymdhsYMDHS".contains(*c) => return true,
            Char('e' | 'E') if !digits => return true,
            Char('a' | 'A') if run(p, i) >= 3 || says(p, i, "am/pm") || says(p, i, "a/p") => return true,
            _ => {}
        }
        i += 1;
    }
    false
}

fn day_name(p: &[Bit], day: usize, latin: bool, long: bool) -> Option<String> {
    let (ko, cjk) = (["일", "월", "화", "수", "목", "금", "토"][day], ["日", "月", "火", "水", "木", "金", "土"][day]);
    Some(match tongue(p) {
        "ko" => format!("{ko}{}", if long { "요일" } else { "" }),
        "ja" if !latin => format!("{cjk}{}", if long { "曜日" } else { "" }),
        "zh" if !latin => format!("{}{}", if long { "星期" } else { "周" }, ["日", "一", "二", "三", "四", "五", "六"][day]),
        "ja" | "zh" | "other" if latin => return None,
        _ if latin => { let s = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][day]; if long { s } else { &s[..3] }.to_string() }
        _ => format!("{ko}{}", if long { "요일" } else { "" }),
    })
}

/// 날짜 구역을 고친다: 요일은 글로, 빗금은 윈도우의 날짜 구분 기호로, e는 해로
fn fix_date(p: &[Bit], value: f64, old: bool) -> Vec<Bit> {
    let (mut out, mut i) = (Vec::new(), 0);
    let day = (value.floor() as i64 + if old { 1462 } else { 0 } + 6).rem_euclid(7) as usize; // 엑셀은 1900년 1월 1일을 일요일로 친다
    while i < p.len() {
        if says(p, i, "am/pm") { out.extend_from_slice(&p[i..i + 5]); i += 5; continue; }
        if says(p, i, "a/p") { out.extend_from_slice(&p[i..i + 3]); i += 3; continue; }
        let n = run(p, i).max(1);
        match &p[i] {
            Char(c @ ('a' | 'A' | 'd' | 'D')) if n >= 3 => match day_name(p, day, matches!(c, 'd' | 'D'), n >= 4) {
                Some(s) => out.push(quoted(&s)),
                None => out.extend_from_slice(&p[i..i + n]),
            },
            Char('/') => out.extend((0..n).map(|_| Kept("\\-".into()))),
            Char('e' | 'E') => out.extend("yyyy".chars().map(Char)),
            _ => out.extend_from_slice(&p[i..i + n]),
        }
        i += n;
    }
    out
}

/// 소수점 뒤가 #뿐인데 보일 것이 없으면 엑셀은 점만 남긴다(0.## → "5.")
fn fix_dot(p: &[Bit], value: f64) -> Vec<Bit> {
    let Some(dot) = p.iter().position(|b| *b == Char('.')) else { return p.to_vec() };
    let k = p[dot + 1..].iter().take_while(|b| **b == Char('#')).count();
    let rest = &p[dot + 1 + k..];
    if k == 0 || p.iter().any(|b| matches!(b, Char('E' | 'e' | '/'))) || rest.iter().any(|b| matches!(b, Char('0' | '#' | '?'))) || !p[..dot].iter().any(|b| matches!(b, Char('0' | '#' | '?'))) { return p.to_vec(); }
    let commas = rest.iter().take_while(|b| **b == Char(',')).count();
    let percent = p.iter().filter(|b| **b == Char('%')).count();
    let v = value.abs() * 100f64.powi(percent as i32) / 1000f64.powi(commas as i32);
    let ten = 10f64.powi(k as i32);
    if v > 1e15 || (v * ten).round() % ten != 0.0 { return p.to_vec(); }
    let mut out = p[..dot].to_vec();
    out.extend((0..commas).map(|_| Char(',')));
    out.push(quoted("."));
    out.extend_from_slice(&rest[commas..]);
    out
}

/// [DBNum1]~[DBNum4]: 한자와 한글 숫자
const NAMES: [([&str; 10], [&str; 4], [&str; 5]); 4] = [ // 엑셀은 몇 글자를 호환용 한자(\u{f9xx})로 적는다
    (["０", "一", "二", "三", "四", "五", "\u{f9d1}", "七", "八", "九"], ["", "十", "百", "千"], ["", "万", "億", "兆", "京"]),
    (["\u{f9b2}", "壹", "貳", "\u{f96b}", "四", "伍", "\u{f9d1}", "七", "八", "九"], ["", "\u{f973}", "百", "阡"], ["", "萬", "億", "兆", "京"]),
    (["０", "１", "２", "３", "４", "５", "６", "７", "８", "９"], ["", "十", "百", "千"], ["", "万", "億", "兆", "京"]),
    (["영", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"], ["", "십", "백", "천"], ["", "만", "억", "조", "경"]),
];
fn spell(plain: &str, kind: usize) -> Option<String> {
    let (digit, small, big) = &NAMES[kind];
    let (whole, part) = plain.split_once('.').unwrap_or((plain, ""));
    if whole.len() > 20 || !whole.bytes().chain(part.bytes()).all(|b| b.is_ascii_digit()) { return None; }
    let mut out = String::new();
    let n = whole.len();
    let mut any = false;
    for (i, b) in whole.bytes().enumerate() {
        let (at, d) = (n - 1 - i, (b - b'0') as usize);
        if d > 0 {
            if !(kind == 2 && d == 1 && at % 4 > 0) { out.push_str(digit[d]); }
            out.push_str(small[at % 4]);
            any = true;
        }
        if at % 4 == 0 { if any { out.push_str(big[at / 4]); } any = false; }
    }
    if out.is_empty() { out.push_str(digit[0]); }
    if !part.is_empty() { out.push('.'); for b in part.bytes() { out.push_str(digit[(b - b'0') as usize]); } }
    Some(out)
}
fn dbnum(p: &[Bit]) -> Option<usize> {
    p.iter().find_map(|b| match b { Mark(m) if m.len() == 6 && m[..5].eq_ignore_ascii_case("dbnum") => m[5..].parse::<usize>().ok().filter(|n| (1..=4).contains(n)).map(|n| n - 1), _ => None })
}

/// 달 이름은 형식에 [$-412]가 적힌 때만 우리말이다
fn words(code: &str) -> &'static FormatConventions {
    static ONE: OnceLock<FormatConventions> = OnceLock::new();
    static PLAIN: OnceLock<FormatConventions> = OnceLock::new();
    if !code.contains("[$-") || tongue(&split(code)[0]) != "ko" { return PLAIN.get_or_init(FormatConventions::default); }
    ONE.get_or_init(|| FormatConventions {
        separators: NumberSeparators { decimal: '.', group: ',' },
        dates: Some(Box::new(DateConventions {
            language: "ko-KR".into(), short_date: "yyyy-mm-dd".into(), long_date: "yyyy-mm-dd".into(), time: "h:mm:ss".into(),
            months: Some(std::array::from_fn(|i| format!("{}월", i + 1))), months_genitive: None, months_short: Some(std::array::from_fn(|i| (i + 1).to_string())),
            weekdays: Some(["일", "월", "화", "수", "목", "금", "토"].map(|d| format!("{d}요일"))), weekdays_short: Some(["일", "월", "화", "수", "목", "금", "토"].map(String::from)),
        })),
    })
}
fn raw(value: &CellValue, code: &str, old: bool) -> Shown {
    let f = format_value_with_separators(value, code, if old { DateSystem::V1904 } else { DateSystem::V1900 }, words(code));
    let fill = f.layout.iter().find(|l| l.kind == FormatPartKind::Fill).map(|l| (f.text[..l.offset.min(f.text.len())].chars().count(), l.character));
    Shown { text: f.text, color: f.color, fill }
}

/// 글이 든 칸
pub fn text(value: &str, code: &str) -> Shown {
    if !code.contains('@') || code == "@" { return Shown { text: value.into(), ..Shown::default() }; }
    raw(&CellValue::Text { value: value.into() }, code, false)
}

/// 수(날짜 포함)가 든 칸. old: 1904년부터 세는 파일
pub fn number(value: f64, code: &str, old: bool) -> Shown {
    let cell = CellValue::Number { value };
    let simple = |c: char| matches!(c, '0' | '#' | ',' | '%');
    if code.is_empty() || code.eq_ignore_ascii_case("general") || (value >= 0.0 && code.chars().all(simple)) { return raw(&cell, code, old); }
    let mut parts = split(code);
    match tongue(&parts[0]) { "date" => parts = split(LONG_DATE), "time" => parts = split(TIME), _ => {} }
    let asked = parts.iter().flatten().any(|b| matches!(b, Mark(m) if m.starts_with(['<', '>', '='])));
    // 어느 구역이 쓰이는지. 조건이 적힌 형식은 뼈대가 고른 대로 둔다
    let at = if asked { 0 } else if value < 0.0 && parts.len() > 1 { 1 } else if value == 0.0 && parts.len() > 2 { 2 } else { 0 };
    let elapsed = parts[0].iter().any(|b| matches!(b, Mark(m) if !m.is_empty() && m.chars().all(|c| "hmsHMS".contains(c))));
    if dated(&parts[0]) && ((value < 0.0 && !elapsed) || value >= LAST_DAY) { return Shown { text: "#".repeat(255), ..Shown::default() }; } // 보일 수 없는 날짜는 칸을 #로 채운다
    let numbers = dbnum(&parts[at]);
    let afternoon = tongue(&parts[at]) == "ko";
    for p in &mut parts {
        *p = if dated(p) { fix_date(p, value, old) } else { fix_dot(p, value) };
        if let Some(kind) = dbnum(p) {
            if let Some(i) = (0..p.len()).find(|&i| says(p, i, "general")) {
                if let Some(s) = spell(&if value.fract() == 0.0 && value.abs() < 1e15 { value.abs().to_string() } else { raw(&CellValue::Number { value: value.abs() }, "General", old).text }, kind) { p.splice(i..i + 7, [quoted(&s)]); }
            }
        }
    }
    let mut out = raw(&cell, &join(&parts), old);
    if parts[at].contains(&Char('/')) && !out.text.contains(|c: char| c.is_ascii_digit()) { // 0에 가까운 분수도 0은 보인다
        if let Some(i) = parts[at].iter().position(|b| *b == Char('#')) { parts[at][i] = Char('0'); out = raw(&cell, &join(&parts), old); }
    }
    if afternoon && (0..parts[at].len()).any(|i| says(&parts[at], i, "am/pm")) { out.text = out.text.replacen("AM", "오전", 1).replacen("PM", "오후", 1); }
    if value < 0.0 && parts.len() == 1 && out.text.starts_with('-') && out.text.contains('0') && !dated(&parts[0]) && !out.text.contains(|c: char| c.is_ascii_digit() && c != '0') { // 반올림해 0이 되면 빼기 표가 없다
        out.text.remove(0);
        if let Some(f) = &mut out.fill { f.0 = f.0.saturating_sub(1); }
    }
    if let Some(kind) = numbers { out.text = out.text.chars().map(|c| match c.to_digit(10) { Some(d) => NAMES[kind].0[d as usize].to_string(), None => c.to_string() }).collect(); }
    out
}
/// 이 형식이 이 값을 날짜로 보이는가
pub fn shows_date(code: &str) -> bool { dated(&split(code)[0]) || matches!(tongue(&split(code)[0]), "date" | "time") }

#[cfg(test)]
mod tests {
    use super::*;
    /// 정품 엑셀이 보인 글과 견준다. 칸을 채운 빈칸은 뺐다
    #[test]
    fn same_as_excel() {
        let mut bad = Vec::new();
        for line in include_str!("../tests/truth.tsv").lines() {
            let mut it = line.split('\t');
            let (code, value, want) = (it.next().unwrap(), it.next().unwrap(), it.next().unwrap_or(""));
            let code = code.parse::<u16>().ok().and_then(builtin).unwrap_or(code);
            let got = match value.parse::<f64>() { Ok(v) => number(v, code, false), Err(_) => text(value, code) };
            let got = if got.fill.is_some() { got.text.trim().to_string() } else { got.text };
            let got = if got.starts_with("####") { "#" } else { &got };
            if got != want { bad.push(format!("{code} {value}: {got:?} ≠ {want:?}")); }
        }
        assert!(bad.is_empty(), "{}\n{}개", bad.join("\n"), bad.len());
    }
    #[test]
    fn fills_the_cell() {
        assert_eq!(number(5000.0, builtin(42).unwrap(), false).fill, Some((2, ' ')));
        assert_eq!(number(-7.0, builtin(41).unwrap(), false).fill, Some((1, ' ')));
    }
    #[test]
    fn odd_codes_do_not_panic() {
        for c in ["\"", "[", "\\", "_", "*", ";;;", "[$-", "가나다", "e", "a", "/", "[DBNum9]0", "0.#.#", "_가*나"] { for v in [0.0, -1.5, 1e300, 45000.5] { let _ = number(v, c, true); let _ = text("도담", c); } }
    }
}
