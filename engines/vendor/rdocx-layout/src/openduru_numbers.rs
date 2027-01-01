//! OPENDURU PATCH 0092: every numbering format Word can write, measured from Word's own PDF output
//! (1..60, 96..111, 199..202, 999..1002 and a few larger numbers of each format).

use rdocx_oxml::numbering::ST_NumberFormat as F;

/// The text of `n` in `format`, or nothing for a format that is not written here.
pub(crate) fn text(n: u32, format: &F) -> Option<String> {
    let plain = n.to_string();
    if n == 0 {
        return matches!(format, F::DecimalZero | F::NumberInDash | F::Ordinal | F::DecimalHalfWidth).then(|| match format {
            F::DecimalZero => "00".to_owned(),
            F::NumberInDash => "- 0 -".to_owned(),
            F::Ordinal => "0th".to_owned(),
            _ => plain,
        });
    }
    Some(match format {
        F::Ordinal => plain + ordinal_suffix(n),
        F::CardinalText => capital(&words(n)),
        F::OrdinalText => capital(&ordinal_words(n)),
        F::Hex => format!("{n:X}"),
        F::Chicago => repeat("*†‡§", n, 30),
        F::DecimalHalfWidth => plain,
        F::DecimalFullWidth | F::DecimalFullWidth2 => digits(n, "０１２３４５６７８９"),
        F::DecimalZero => format!("{n:02}"),
        F::NumberInDash => format!("- {n} -"),
        F::DecimalEnclosedCircle => one_of("①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮", n),
        F::DecimalEnclosedCircleChinese => one_of("①②③④⑤⑥⑦⑧⑨⑩", n),
        F::DecimalEnclosedFullstop => one_of("⒈⒉⒊⒋⒌⒍⒎⒏⒐⒑⒒⒓⒔⒕⒖⒗⒘⒙⒚⒛", n),
        F::DecimalEnclosedParen => one_of("⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿⒀⒁⒂⒃⒄⒅⒆⒇", n),
        F::IdeographEnclosedCircle => one_of("㈠㈡㈢㈣㈤㈥㈦㈧㈨㈩", n),
        F::IdeographTraditional => one_of(STEMS, n),
        F::IdeographZodiac => one_of(BRANCHES, n),
        F::IdeographZodiacTraditional => cycle(STEMS, n) + &cycle(BRANCHES, n),
        F::Ganada => cycle("가나다라마바사아자차카타파하", n),
        F::Chosung => cycle("ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ", n),
        F::Aiueo => cycle("ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜｦﾝ", n),
        F::AiueoFullWidth => {
            cycle("アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン", n)
        }
        F::Iroha => cycle("ｲﾛﾊﾆﾎﾍﾄﾁﾘﾇﾙｦﾜｶﾖﾀﾚｿﾂﾈﾅﾗﾑｳヰﾉｵｸﾔﾏｹﾌｺｴﾃｱｻｷﾕﾒﾐｼヱﾋﾓｾｽﾝ", n),
        F::IrohaFullWidth => {
            cycle("イロハニホヘトチリヌルヲワカヨタレソツネナラムウヰノオクヤマケフコエテアサキユメミシヱヒモセスン", n)
        }
        F::IdeographDigital | F::JapaneseDigitalTenThousand => digits(n, "〇一二三四五六七八九"),
        F::TaiwaneseDigital => digits(n, "○一二三四五六七八九"),
        F::KoreanDigital => digits(n, "영일이삼사오육칠팔구"),
        F::KoreanDigital2 => digits(n, "零一二三四五六七八九"),
        F::TaiwaneseCounting | F::ChineseCounting if n >= 100 => digits(n, "○一二三四五六七八九"),
        F::JapaneseCounting | F::TaiwaneseCounting | F::ChineseCounting => {
            counting(n, "一二三四五六七八九", "十百千", '万', None, Ones::OnlyBeforeTenThousand)
        }
        F::KoreanCounting => counting(n, KOREAN, "십백천", '만', None, Ones::Never),
        F::KoreanLegal if n >= 100 => counting(n, KOREAN, "십백천", '만', None, Ones::Never),
        F::KoreanLegal => {
            const TENS: [&str; 10] = ["", "열", "스물", "서른", "마흔", "쉰", "예순", "일흔", "여든", "아흔"];
            const ONES: [&str; 10] = ["", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉"];
            format!("{}{}", TENS[n as usize / 10], ONES[n as usize % 10])
        }
        F::JapaneseLegal => counting(n, "壱弐参四伍六七八九", "拾百阡", '萬', None, Ones::Always),
        F::IdeographLegalTraditional => counting(n, "壹貳參肆伍陸柒捌玖", "拾佰仟", '萬', Some('零'), Ones::Always),
        F::ChineseLegalSimplified => counting(n, "壹贰叁肆伍陆柒捌玖", "拾佰仟", '萬', Some('零'), Ones::Always),
        F::TaiwaneseCountingThousand => {
            counting(n, "一二三四五六七八九", "十百千", '萬', Some('零'), Ones::ExceptLeadingTen)
        }
        F::ChineseCountingThousand => {
            counting(n, "一二三四五六七八九", "十百千", '万', Some('〇'), Ones::ExceptLeadingTen)
        }
        F::RussianLower => repeat("абвгдежзиклмнопрстуфхцчшщыэюя", n, 30),
        F::RussianUpper => repeat("АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЫЭЮЯ", n, 30),
        F::ArabicAlpha => repeat("أبتثجحخدذرزسشصضطظعغفقكلمنهوي", n, 14),
        F::ArabicAbjad => repeat("أبجدهوزحطيكلمنسعفصقرشتثخذضظغ", n, 14),
        F::ThaiLetters => repeat("กขคงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ", n, 30),
        F::ThaiNumbers => digits(n, "๐๑๒๓๔๕๖๗๘๙"),
        F::HindiNumbers => digits(n, "०१२३४५६७८९"),
        F::HindiVowels => repeat("कखगघङचछजझञटठडढणतथदधनऩपफबभमयरऱलळऴवशषसह", n, 30),
        F::Hebrew1 => hebrew(n),
        F::Hebrew2 => {
            let index = (n - 1) % 392;
            "ת".repeat(index as usize / 22) + &one_of("אבגדהוזחטיכלמנסעפצקרשת", index % 22 + 1)
        }
        _ => return None,
    })
}

/// The characters lists in the named format (`w:numFmt`) can need, so that their fonts are found beforehand.
pub fn characters(name: &str) -> String {
    let format = F::from_str(name);
    if matches!(
        format,
        F::Bullet | F::None | F::Decimal | F::UpperRoman | F::LowerRoman | F::UpperLetter | F::LowerLetter
    ) {
        return String::new();
    }
    (1..=100).chain([1000, 1234, 5678, 9000, 10_000]).filter_map(|n| text(n, &format)).collect()
}

const STEMS: &str = "甲乙丙丁戊己庚辛壬癸";
const BRANCHES: &str = "子丑寅卯辰巳午未申酉戍亥";
const KOREAN: &str = "일이삼사오육칠팔구";

/// The nth character of `table`, or the plain number past its end.
fn one_of(table: &str, n: u32) -> String {
    table.chars().nth(n as usize - 1).map_or_else(|| n.to_string(), String::from)
}

fn cycle(table: &str, n: u32) -> String {
    one_of(table, (n - 1) % table.chars().count() as u32 + 1)
}

/// A, B … Z, AA, BB … ZZ, AAA. Word starts over after `most` letters.
pub(crate) fn repeat(table: &str, n: u32, most: u32) -> String {
    let length = table.chars().count() as u32;
    cycle(table, n).repeat(((n - 1) / length % most + 1) as usize)
}

fn digits(n: u32, table: &str) -> String {
    let table: Vec<char> = table.chars().collect();
    n.to_string().bytes().map(|digit| table[usize::from(digit - b'0')]).collect()
}

/// Whether "one" is written before ten, hundred and thousand.
#[derive(Clone, Copy, PartialEq)]
enum Ones {
    Never,
    OnlyBeforeTenThousand,
    ExceptLeadingTen,
    Always,
}

fn counting(n: u32, numerals: &str, units: &str, ten_thousand: char, zero: Option<char>, ones: Ones) -> String {
    let numerals: Vec<char> = numerals.chars().collect();
    let units: Vec<char> = units.chars().collect();
    let mut out = String::new();
    let (high, low) = (n / 10_000, n % 10_000);
    if high > 0 {
        if high > 1 || ones != Ones::Never {
            out += &counting(high, &numerals.iter().collect::<String>(), &units.iter().collect::<String>(), ten_thousand, zero, ones);
        }
        out.push(ten_thousand);
    }
    let mut skipped = false;
    for (power, unit) in [(1000, Some(units[2])), (100, Some(units[1])), (10, Some(units[0])), (1, None)] {
        let digit = low / power % 10;
        if digit == 0 {
            skipped = true;
            continue;
        }
        if let Some(zero) = zero.filter(|_| skipped && !out.is_empty()) {
            out.push(zero);
        }
        skipped = false;
        let written = digit > 1
            || match (unit, ones) {
                (None, _) | (_, Ones::Always) => true,
                (_, Ones::Never | Ones::OnlyBeforeTenThousand) => false,
                (Some(_), Ones::ExceptLeadingTen) => !(power == 10 && out.is_empty()),
            };
        if written {
            out.push(numerals[digit as usize - 1]);
        }
        out.extend(unit);
    }
    out
}

fn hebrew(n: u32) -> String {
    let mut rest = (n - 1) % 392 + 1;
    let mut out = String::new();
    for (value, letter) in [(300, 'ש'), (200, 'ר'), (100, 'ק')] {
        if rest >= value {
            out.push(letter);
            rest -= value;
        }
    }
    if rest == 15 || rest == 16 {
        out.push('ט');
        rest -= 9;
    }
    if rest >= 10 {
        out.extend("יכלמנסעפצ".chars().nth(rest as usize / 10 - 1));
        rest %= 10;
    }
    if rest > 0 {
        out.extend("אבגדהוזחט".chars().nth(rest as usize - 1));
    }
    out
}

fn ordinal_suffix(n: u32) -> &'static str {
    match (n % 100, n % 10) {
        (11..=13, _) => "th",
        (_, 1) => "st",
        (_, 2) => "nd",
        (_, 3) => "rd",
        _ => "th",
    }
}

fn capital(text: &str) -> String {
    let mut chars = text.chars();
    chars.next().map_or_else(String::new, |first| first.to_uppercase().chain(chars).collect())
}

fn words(n: u32) -> String {
    const SMALL: [&str; 20] = [
        "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
        "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
    ];
    const TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
    let join = |head: String, rest: u32| if rest == 0 { head } else { format!("{head} {}", words(rest)) };
    match n {
        0..=19 => SMALL[n as usize].to_owned(),
        20..=99 if n % 10 == 0 => TENS[n as usize / 10].to_owned(),
        20..=99 => format!("{}-{}", TENS[n as usize / 10], SMALL[n as usize % 10]),
        100..=999 => join(format!("{} hundred", SMALL[n as usize / 100]), n % 100),
        1000..=999_999 => join(format!("{} thousand", words(n / 1000)), n % 1000),
        _ => join(format!("{} million", words(n / 1_000_000)), n % 1_000_000),
    }
}

fn ordinal_words(n: u32) -> String {
    let words = words(n);
    let at = words.rfind([' ', '-']).map_or(0, |at| at + 1);
    let (head, last) = words.split_at(at);
    let last = match last {
        "one" => "first".to_owned(),
        "two" => "second".to_owned(),
        "three" => "third".to_owned(),
        "five" => "fifth".to_owned(),
        "eight" => "eighth".to_owned(),
        "nine" => "ninth".to_owned(),
        "twelve" => "twelfth".to_owned(),
        _ => match last.strip_suffix('y') {
            Some(stem) => format!("{stem}ieth"),
            None => format!("{last}th"),
        },
    };
    format!("{head}{last}")
}

#[cfg(test)]
mod tests {
    use super::{F, text};

    #[test]
    fn numbers_read_as_word_writes_them() {
        for (n, format, expected) in [
            (15, F::Ganada, "가"),
            (3, F::Chosung, "ㄷ"),
            (15, F::DecimalEnclosedCircle, "⑮"),
            (16, F::DecimalEnclosedCircle, "16"),
            (111, F::KoreanCounting, "백십일"),
            (12345, F::KoreanCounting, "만이천삼백사십오"),
            (59, F::KoreanLegal, "쉰아홉"),
            (10, F::KoreanDigital, "일영"),
            (12345, F::JapaneseCounting, "一万二千三百四十五"),
            (1234, F::JapaneseLegal, "壱阡弐百参拾四"),
            (100, F::ChineseCounting, "一○○"),
            (110, F::TaiwaneseCountingThousand, "一百一十"),
            (10001, F::ChineseCountingThousand, "一万〇一"),
            (1001, F::IdeographLegalTraditional, "壹仟零壹"),
            (12345, F::OrdinalText, "Twelve thousand three hundred forty-fifth"),
            (48, F::AiueoFullWidth, "イ"),
        ] {
            assert_eq!(text(n, &format).as_deref(), Some(expected), "{n} {format:?}");
        }
    }
}
