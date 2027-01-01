//! OPENDURU PATCH 0098: 워드의 '원 문자'는 두 글자를 겹치는 필드(`eq \o\ac(○,1)`)로 저장된다. 엔진은 이 필드를
//! 몰라 글이 사라진다. 같은 뜻의 원 문자(①)로 바꾸고, 그런 글자가 없으면 안쪽 글자라도 남긴다.

/// 원 안에 `inner`가 든 글자.
fn circled(outer: &str, inner: &str) -> Option<char> {
    if !matches!(outer, "○" | "◯" | "〇") {
        return None;
    }
    if let Ok(n) = inner.parse::<u32>() {
        return match n {
            0 => Some('⓪'),
            1..=20 => char::from_u32(0x2460 + n - 1),
            21..=35 => char::from_u32(0x3251 + n - 21),
            36..=50 => char::from_u32(0x32B1 + n - 36),
            _ => None,
        };
    }
    let mut letters = inner.chars();
    let (c, None) = (letters.next()?, letters.next()) else { return None };
    match c {
        'A'..='Z' => char::from_u32(0x24B6 + c as u32 - 'A' as u32),
        'a'..='z' => char::from_u32(0x24D0 + c as u32 - 'a' as u32),
        _ => {
            let place = |list: &str, first: u32| {
                list.chars().position(|other| other == c).and_then(|at| char::from_u32(first + at as u32))
            };
            place("ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ가나다라마바사아자차카타파하", 0x3260)
                .or_else(|| place("一二三四五六七八九十月火水木金土日株有社名特財祝労秘男女適優印注項休写正上中下左右医宗学監企資協夜", 0x3280))
        }
    }
}

/// `eq \o…(가,나)`의 겹치는 글자들.
fn overstruck(instruction: &str) -> Option<Vec<&str>> {
    let rest = instruction.trim();
    let rest = rest.strip_prefix("eq").or_else(|| rest.strip_prefix("EQ")).or_else(|| rest.strip_prefix("Eq"))?;
    let rest = rest.trim_start();
    let rest = rest.strip_prefix("\\o").or_else(|| rest.strip_prefix("\\O"))?;
    let (options, list) = rest.split_once('(')?;
    if !options.chars().all(|c| c == '\\' || c == ' ' || c.is_ascii_alphabetic()) {
        return None;
    }
    let list = list.strip_suffix(')')?;
    if list.contains(['(', '\\', '&']) {
        return None;
    }
    Some(list.split([',', ';']).map(str::trim).collect())
}

/// `at` 앞에서 시작한 run의 자리.
fn run_start(xml: &str, at: usize) -> Option<usize> {
    xml[..at].rmatch_indices("<w:r").map(|(k, _)| k).find(|k| matches!(xml.as_bytes().get(k + 4), Some(b'>' | b' ')))
}

pub fn rewrite(xml: &str) -> Option<String> {
    let mut out = String::new();
    let (mut from, mut at) = (0, 0);
    const END: &str = "w:fldCharType=\"end\"";
    while let Some(begin) = xml[at..].find("w:fldCharType=\"begin\"").map(|k| at + k) {
        at = begin + 1;
        let Some(end) = xml[begin..].find(END).map(|k| begin + k) else { break };
        let field = &xml[begin..end];
        if field[1..].contains("w:fldCharType=") || field.contains("</w:p>") {
            continue;
        }
        let instruction = field
            .split("<w:instrText")
            .skip(1)
            .filter_map(|part| Some(part.split_once('>')?.1.split('<').next()?))
            .collect::<String>();
        let Some(parts) = overstruck(&instruction) else { continue };
        let text = match parts.as_slice() {
            [outer, inner] => circled(outer, inner).map_or_else(|| (*inner).to_string(), String::from),
            _ => parts.last().copied().unwrap_or("").to_string(),
        };
        let (Some(start), Some(close)) = (run_start(xml, begin), xml[end..].find("</w:r>")) else { continue };
        let run = &xml[start..begin];
        let head = run.find("<w:fldChar").map_or("<w:r>", |k| &run[..k]);
        out.push_str(&xml[from..start]);
        out.push_str(head);
        out.push_str("<w:t>");
        out.push_str(&text);
        out.push_str("</w:t></w:r>");
        from = end + close + "</w:r>".len();
        at = from;
    }
    if from == 0 {
        return None;
    }
    out.push_str(&xml[from..]);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_circled_character_keeps_its_text() {
        let field = |instruction: &str| {
            format!(
                "<w:p><w:r><w:rPr><w:b/></w:rPr><w:fldChar w:fldCharType=\"begin\"/></w:r><w:r><w:instrText> {instruction}</w:instrText></w:r>\
                 <w:r><w:fldChar w:fldCharType=\"end\"/></w:r></w:p>"
            )
        };
        let run = |t: &str| format!("<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>{t}</w:t></w:r></w:p>");
        assert_eq!(rewrite(&field("eq \\o\\ac(○,1)")).unwrap(), run("①"));
        assert_eq!(rewrite(&field("eq \\o\\ac(○,가)")).unwrap(), run("㉮"));
        assert_eq!(rewrite(&field("eq \\o\\ac(□,秘)")).unwrap(), run("秘"));
        assert!(rewrite(&field("PAGE")).is_none());
        assert!(rewrite(&field("eq \\f(1,2)")).is_none());
    }
}
