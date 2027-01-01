//! 엔진이 모르는 수식 꼴을 아는 꼴로 바꾼다(OPENDURU PATCH 0069).
//!
//! rdocx는 함수(`m:func`)·위아래 줄(`m:bar`)·상자(`m:box`·`m:borderBox`)·묶음 기호(`m:groupChr`)·
//! 여러 줄 식(`m:eqArr`)을 읽지 못하고 통째로 빼 버린다. 식이 사라지면 뜻이 달라지므로 같은 내용의 다른 꼴로 적는다.
//! 상자의 테두리와 묶음 기호(가로 중괄호)는 아직 그리지 않는다.

const THIN_SPACE: &str = "<m:r><m:t>\u{2009}</m:t></m:r>";

/// 본문 XML의 수식을 고친다. 바뀐 것이 없으면 None.
pub fn rewrite(xml: &str) -> Option<String> {
    if !xml.contains("<m:oMath") {
        return None;
    }
    let mut out = xml.to_string();
    let mut changed = false;
    for name in ["func", "bar", "box", "borderBox", "groupChr", "eqArr"] {
        let (open, close) = (format!("<m:{name}>"), format!("</m:{name}>"));
        // 마지막에 열린 것은 안에 같은 것이 없다.
        while let Some(start) = out.rfind(&open) {
            let inner = start + open.len();
            let Some(len) = out[inner..].find(&close) else { break };
            let fixed = replace(name, &out[inner..inner + len]);
            out.replace_range(start..inner + len + close.len(), &fixed);
            changed = true;
        }
    }
    changed.then_some(out)
}

fn replace(name: &str, inner: &str) -> String {
    let parts = children(inner);
    let content = |tag: &str| {
        parts.iter().find(|(name, _)| *name == tag).map_or(String::new(), |(_, body)| without_properties(body))
    };
    let property = |tag: &str| {
        let at = inner.find("</m:e>").map_or(inner, |_| &inner[..inner.find("<m:e").unwrap_or(0)]);
        let start = at.find(&format!("<m:{tag} "))?;
        crate::fx::attr(&at[start..start + at[start..].find('>')?], "m:val").map(str::to_string)
    };
    match name {
        "func" => format!("{}{THIN_SPACE}{}", content("fName"), content("e")),
        "bar" => {
            let mark = if property("pos").as_deref() == Some("top") { '\u{305}' } else { '\u{332}' };
            format!("<m:acc><m:accPr><m:chr m:val=\"{mark}\"/></m:accPr><m:e>{}</m:e></m:acc>", content("e"))
        }
        "eqArr" => {
            let rows: String = parts
                .iter()
                .filter(|(name, _)| *name == "e")
                .map(|(_, body)| format!("<m:mr><m:e>{}</m:e></m:mr>", without_properties(body).replace("&amp;", "")))
                .collect();
            format!(
                "<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val=\"1\"/><m:mcJc m:val=\"left\"/></m:mcPr></m:mc></m:mcs></m:mPr>{rows}</m:m>"
            )
        }
        _ => content("e"),
    }
}

/// `m:e`·`m:fName`의 속성(`m:argPr`·`m:ctrlPr`)은 풀어 놓은 자리에 둘 수 없다.
fn without_properties(body: &str) -> String {
    children_with_source(body)
        .into_iter()
        .filter(|(name, _, _)| !matches!(*name, "argPr" | "ctrlPr"))
        .map(|(_, _, source)| source)
        .collect()
}

fn children(xml: &str) -> Vec<(&str, &str)> {
    children_with_source(xml).into_iter().map(|(name, body, _)| (name, body)).collect()
}

/// 바로 아래 요소: (`m:`을 뗀 이름, 안쪽, 통째).
fn children_with_source(xml: &str) -> Vec<(&str, &str, &str)> {
    let mut found = Vec::new();
    let mut at = 0;
    while let Some(start) = xml[at..].find('<').map(|i| at + i) {
        let Some(tag_end) = xml[start..].find('>').map(|i| start + i + 1) else { break };
        let tag = &xml[start + 1..tag_end - 1];
        let full = tag.split([' ', '/']).next().unwrap_or("");
        let name = full.strip_prefix("m:").unwrap_or(full);
        let (mut depth, mut end, mut body) = (!tag.ends_with('/') as u32, tag_end, tag_end);
        while depth > 0 {
            let Some(next) = xml[end..].find('<').map(|i| end + i) else { return found };
            let Some(next_end) = xml[next..].find('>').map(|i| next + i + 1) else { return found };
            let inner = &xml[next..next_end];
            if inner.starts_with("</") {
                depth -= 1;
                body = next;
            } else if !inner.ends_with("/>") {
                depth += 1;
            }
            end = next_end;
        }
        found.push((name, &xml[tag_end..body], &xml[start..end]));
        at = end;
    }
    found
}

#[cfg(test)]
mod tests {
    use super::rewrite;

    #[test]
    fn functions_keep_their_name_and_argument() {
        let r = |t: &str| format!("<m:r><m:t>{t}</m:t></m:r>");
        let xml = format!(
            "<m:oMath><m:func><m:funcPr><m:ctrlPr/></m:funcPr><m:fName><m:sSub><m:e>{}</m:e><m:sub>{}</m:sub></m:sSub></m:fName><m:e><m:argPr/>{}</m:e></m:func></m:oMath>",
            r("log"), r("2"), r("4"),
        );
        assert_eq!(
            rewrite(&xml).unwrap(),
            format!("<m:oMath><m:sSub><m:e>{}</m:e><m:sub>{}</m:sub></m:sSub>{}{}</m:oMath>", r("log"), r("2"), super::THIN_SPACE, r("4")),
        );
        assert!(rewrite("<w:p/>").is_none() && rewrite("<m:oMath><m:r/></m:oMath>").is_none());
    }

    #[test]
    fn nested_boxes_and_stacked_lines_open_up() {
        let r = "<m:r><m:t>x</m:t></m:r>";
        assert_eq!(rewrite(&format!("<m:oMath><m:box><m:boxPr/><m:e><m:box><m:e>{r}</m:e></m:box></m:e></m:box></m:oMath>")).unwrap(), format!("<m:oMath>{r}</m:oMath>"));
        let rows = rewrite(&format!("<m:oMath><m:eqArr><m:e>{r}</m:e><m:e>{r}</m:e></m:eqArr></m:oMath>")).unwrap();
        assert_eq!(rows.matches("<m:mr>").count(), 2);
        let bar = rewrite(&format!("<m:oMath><m:bar><m:barPr><m:pos m:val=\"top\"/></m:barPr><m:e>{r}</m:e></m:bar></m:oMath>")).unwrap();
        assert!(bar.contains("\u{305}") && bar.contains(r));
    }
}
