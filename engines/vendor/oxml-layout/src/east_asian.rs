//! OPENDURU PATCH 0056·0057: Word's East Asian line rules, measured on PDFs that Word made.
//!
//! - Hanging punctuation (`w:overflowPunct`, on by default): in a justified paragraph one closing mark
//!   may stand past the right edge. Which marks do depends on the East Asian language of the text.
//! - Marks that UAX 14 keeps off the start of a line but Word does not: the prolonged sound mark, small
//!   kana, dashes and leaders after an East Asian character.
//! - Where a justified line puts its extra width.
use crate::font::MultilingualTextSegment;
use crate::line::{InlineItem, LineItem};
use std::sync::atomic::{AtomicBool, Ordering};

static LEGACY_JUSTIFICATION: AtomicBool = AtomicBool::new(false);

static NO_SHIFT_RETURN_EXPANSION: AtomicBool = AtomicBool::new(false);

/// OPENDURU PATCH 0073: `w:doNotExpandShiftReturn` leaves a justified line that ends with a line break as it is.
pub fn openduru_set_no_shift_return_expansion(on: bool) {
    NO_SHIFT_RETURN_EXPANSION.store(on, Ordering::Relaxed);
}

pub(crate) fn expands_shift_return() -> bool {
    !NO_SHIFT_RETURN_EXPANSION.load(Ordering::Relaxed)
}

thread_local! {
    static EDITING: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// OPENDURU PATCH 0104: 고치는 중에는 줄마다 자리 상자를 배치 결과에 끼워 넣는다(그리기 전에 걷어 낸다).
pub fn openduru_set_editing(on: bool) {
    EDITING.set(on);
}

pub fn openduru_editing() -> bool {
    EDITING.get()
}

static NO_PUNCTUATION_KERNING: AtomicBool = AtomicBool::new(false);

/// OPENDURU PATCH 0060: `w:noPunctuationKerning` turns the halving of touching marks off.
pub fn openduru_set_no_punctuation_kerning(on: bool) {
    NO_PUNCTUATION_KERNING.store(on, Ordering::Relaxed);
}

pub fn openduru_punctuation_kerning() -> bool {
    !NO_PUNCTUATION_KERNING.load(Ordering::Relaxed)
}

/// Whether the document is laid out as Word 2010 or earlier (`w:compatibilityMode` below 15).
pub fn openduru_set_legacy_justification(on: bool) {
    LEGACY_JUSTIFICATION.store(on, Ordering::Relaxed);
}

/// See [`openduru_set_legacy_justification`].
pub fn openduru_legacy_justification() -> bool {
    LEGACY_JUSTIFICATION.load(Ordering::Relaxed)
}

const HANGING_KOREAN: &str = ".,)!?」』〉》】〕］｝）’”:;]}%，．！？：；℃";
const HANGING_JAPANESE: &str = "、。，．）」』】］｝’”,.";

/// Which marks may hang in a paragraph.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenduruHanging {
    None,
    Korean,
    Japanese,
    /// For a line already broken: whatever its breaker let hang.
    Any,
}

impl OpenduruHanging {
    /// The marks of a `w:lang/@w:eastAsia` language.
    pub fn of_language(tag: Option<&str>) -> Self {
        if tag.is_some_and(|tag| tag.starts_with("ja") || tag.starts_with("zh")) { Self::Japanese } else { Self::Korean }
    }

    fn allows(self, mark: char) -> bool {
        let (korean, japanese) = (HANGING_KOREAN.contains(mark), HANGING_JAPANESE.contains(mark));
        match self {
            Self::None => false,
            Self::Korean => korean || "、。".contains(mark),
            Self::Japanese => japanese,
            Self::Any => korean || japanese,
        }
    }
}

static COMPRESS_PUNCTUATION: AtomicBool = AtomicBool::new(false);

/// OPENDURU PATCH 0068: whether `w:characterSpacingControl` lets full lines narrow their marks.
pub fn openduru_set_compress_punctuation(on: bool) {
    COMPRESS_PUNCTUATION.store(on, Ordering::Relaxed);
}

/// OPENDURU PATCH 0068: which full-width marks carry blank space, by the language of the paragraph.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenduruMarks {
    /// Lines never narrow their marks.
    Off,
    Korean,
    Japanese,
    Simplified,
    Traditional,
}

impl OpenduruMarks {
    /// Word 2013 and later narrow marks in justified text only.
    pub fn of_paragraph(language: Option<&str>, justified: bool) -> Self {
        if !COMPRESS_PUNCTUATION.load(Ordering::Relaxed) || !(justified || openduru_legacy_justification()) {
            return Self::Off;
        }
        match language.unwrap_or("ko") {
            tag if tag.starts_with("ja") => Self::Japanese,
            "zh-TW" | "zh-HK" | "zh-MO" => Self::Traditional,
            tag if tag.starts_with("zh") => Self::Simplified,
            _ => Self::Korean,
        }
    }

    /// Blank on the left.
    fn opening(self, c: char) -> bool {
        "「『（【〈《〔［｛“‘".contains(c)
    }

    /// Blank on the right.
    fn closing(self, c: char) -> bool {
        "」』）】〉》〕］｝”’".contains(c)
            || match self {
                Self::Off | Self::Traditional => "",
                Self::Korean => "，．",
                Self::Japanese => "、。，．",
                Self::Simplified => "、。，．：；！",
            }
            .contains(c)
    }

    /// Blank on both sides.
    fn middle(self, c: char) -> bool {
        match self {
            Self::Off | Self::Simplified => "",
            Self::Korean => "：；",
            Self::Japanese => "・：；",
            Self::Traditional => "、。，．：；",
        }
        .contains(c)
    }
}

/// One character of a line: where it is, and its width.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Cell {
    item: usize,
    glyph: usize,
    mark: char,
    advance: f64,
    size: f64,
}

/// The characters of `items` up to the last visible one. An object is a character of its own.
fn cells<'a>(spans: impl Iterator<Item = Option<&'a MultilingualTextSegment>>) -> Vec<Cell> {
    let mut cells = Vec::new();
    for (item, span) in spans.enumerate() {
        let Some(span) = span else {
            cells.push(Cell { item, glyph: 0, mark: '\u{fffc}', advance: 0.0, size: 0.0 });
            continue;
        };
        let chars: Vec<char> = span.text().chars().collect();
        for cluster in span.clusters() {
            let glyphs = cluster.glyph_start as usize..cluster.glyph_end as usize;
            cells.push(Cell {
                item,
                glyph: glyphs.start,
                mark: if glyphs.len() == 1 && cluster.char_end == cluster.char_start + 1 {
                    chars.get(cluster.char_start as usize).copied().unwrap_or('\u{fffc}')
                } else {
                    '\u{fffc}'
                },
                advance: span.x_advances().get(glyphs).map_or(0.0, |all| all.iter().sum()),
                size: span.base().font_size,
            });
        }
    }
    while cells.last().is_some_and(|cell| cell.mark == ' ') {
        cells.pop();
    }
    cells
}

/// How a line that is too wide fits by narrowing its marks.
#[derive(Debug, PartialEq)]
struct Narrowing {
    /// The width taken off after each character.
    after: Vec<f64>,
    /// The last mark stands past the edge.
    hangs: bool,
}

/// Fit `cells`, `width` wide in all, into `limit`. Word first halves the closing mark that ends the line,
/// then lets it hang; what is still too wide is taken in equal parts from the blank sides of the marks
/// before it, half an em at most from each. The text may be over by half an em in all (Word 2013 and
/// later: a little less than one).
fn narrow(cells: &[Cell], width: f64, limit: f64, marks: OpenduruMarks, hanging: OpenduruHanging) -> Option<Narrowing> {
    let last = cells.last()?;
    let whole = |cell: &Cell| cell.advance > cell.size * 0.98;
    let mut after = vec![0.0; cells.len()];
    let mut over = width - limit;
    let mut hangs = false;
    let most = last.size * if openduru_legacy_justification() { 0.5 } else { 0.83 };

    let mut slots: Vec<(usize, f64, f64)> = Vec::new(); // after which character, share, most
    for (at, cell) in cells.iter().enumerate().filter(|(_, cell)| whole(cell)) {
        let half = cell.size * 0.5;
        if marks.opening(cell.mark) && at > 0 {
            slots.push((at - 1, 1.0, half));
        } else if marks.closing(cell.mark) && at + 1 < cells.len() {
            slots.push((at, 1.0, half));
        } else if marks.middle(cell.mark) && at > 0 && at + 1 < cells.len() {
            slots.extend([(at - 1, 0.5, half / 2.0), (at, 0.5, half / 2.0)]);
        }
    }
    let room = most.min(slots.iter().map(|slot| slot.2).sum()) + 0.01;
    if marks.closing(last.mark) && whole(last) {
        let half = last.size * 0.5;
        if over - half <= room {
            after[cells.len() - 1] = half;
            over -= half;
        } else if hanging.allows(last.mark) {
            hangs = true;
            over -= last.advance;
        }
    }
    if over > room {
        return None;
    }
    if over > 0.0 {
        // Marks of a smaller size fill up first; the rest is shared again.
        while over > 1e-6 && !slots.is_empty() {
            let share = over / slots.iter().map(|slot| slot.1).sum::<f64>();
            let level = slots.iter().map(|slot| slot.2 / slot.1).fold(share, f64::min);
            for slot in &mut slots {
                after[slot.0] += level * slot.1;
                slot.2 -= level * slot.1;
                over -= level * slot.1;
            }
            slots.retain(|slot| slot.2 > 1e-6);
        }
    }
    Some(Narrowing { after, hangs })
}

/// Whether `line` with `more` after it, `width` wide without the spaces that end it, fits by narrowing marks.
pub(crate) fn fits_narrowed(
    line: &[LineItem],
    more: &[InlineItem],
    width: f64,
    limit: f64,
    marks: OpenduruMarks,
    hanging: OpenduruHanging,
) -> bool {
    if marks == OpenduruMarks::Off || width - limit > 40.0 {
        return false;
    }
    let line = line.iter().map(|item| match item {
        LineItem::MultilingualText(span) => Some(span),
        _ => None,
    });
    let more = more.iter().map(|item| match item {
        InlineItem::MultilingualText(span) => Some(span),
        _ => None,
    });
    narrow(&cells(line.chain(more)), width, limit, marks, hanging).is_some()
}

/// Narrow the marks of a finished line that is wider than `limit`. Returns the width taken off.
pub(crate) fn narrow_line(
    items: &mut [LineItem],
    limit: f64,
    marks: OpenduruMarks,
    hanging: OpenduruHanging,
) -> crate::error::Result<f64> {
    if marks == OpenduruMarks::Off {
        return Ok(0.0);
    }
    let cells = cells(items.iter().map(|item| match item {
        LineItem::MultilingualText(span) => Some(span),
        _ => None,
    }));
    let Some(last) = cells.last() else { return Ok(0.0) };
    let spaces = match &items[last.item] {
        LineItem::MultilingualText(span) => span.x_advances()[last.glyph + 1..].iter().sum(),
        _ => 0.0,
    };
    let width = items[..=last.item].iter().map(LineItem::width).sum::<f64>() - spaces;
    if width <= limit + 0.01 {
        return Ok(0.0);
    }
    let Some(fit) = narrow(&cells, width, limit, marks, hanging) else { return Ok(0.0) };
    let mut taken = 0.0;
    for (item, target) in items.iter_mut().enumerate() {
        let LineItem::MultilingualText(span) = target else { continue };
        let mut advances = span.x_advances().to_vec();
        let mut changed = false;
        for (cell, off) in cells.iter().zip(&fit.after).filter(|(cell, off)| cell.item == item && **off > 0.0) {
            advances[cell.glyph] -= off;
            taken += off;
            changed = true;
        }
        if changed {
            let mut base = span.base().clone();
            base.advances.clone_from(&advances);
            base.width = advances.iter().sum();
            *span = span.clone().with_base_and_advances(base, advances)?;
        }
    }
    Ok(taken)
}

/// OPENDURU PATCH 0072: the number and width of the spaces of `spans`, without those that end the text.
fn spaces<'a>(spans: impl Iterator<Item = Option<&'a MultilingualTextSegment>>) -> (usize, f64) {
    elastic(&cells(spans)).fold((0, 0.0), |(count, width), cell| (count + 1, width + cell.advance))
}

/// The spaces that may narrow. With `w:balanceSingleByteDoubleByteWidth` one next to an East Asian character may not.
fn elastic(cells: &[Cell]) -> impl Iterator<Item = &Cell> {
    let balanced = crate::font::FontManager::openduru_balance_on();
    let latin = move |cell: Option<&Cell>| cell.is_some_and(|cell| !ideographic(cell.mark) && !hangul(cell.mark));
    cells.iter().enumerate().filter_map(move |(at, cell)| {
        let kept = !balanced || latin(at.checked_sub(1).and_then(|before| cells.get(before))) && latin(cells.get(at + 1));
        (cell.mark == ' ' && kept).then_some(cell)
    })
}

/// The items after the last tab: only they are justified.
fn after_tab(line: &[LineItem]) -> usize {
    line.iter().rposition(|item| matches!(item, LineItem::Tab { .. })).map_or(0, |tab| tab + 1)
}

/// OPENDURU PATCH 0072: whether a justified line of Word 2013 and later takes `more` by narrowing its spaces.
///
/// Each space gives a quarter of its width at most, and no more than half of what every space would gain if
/// `more` went to the next line. `width` leaves out the spaces that end the text.
pub(crate) fn fits_squeezed(line: &[LineItem], more: &[InlineItem], width: f64, limit: f64) -> bool {
    let line = &line[after_tab(line)..];
    let visible = || {
        line.iter().map(|item| match item {
            LineItem::MultilingualText(span) => Some(span),
            _ => None,
        })
    };
    let added = || {
        more.iter().map(|item| match item {
            InlineItem::MultilingualText(span) => Some(span),
            _ => None,
        })
    };
    let (count, spaces_width) = spaces(visible().chain(added()));
    let over = width - limit;
    if count == 0 || over > spaces_width * 0.25 + 0.01 {
        return false;
    }
    // What the line gains without `more` goes to all its spaces.
    let without = cells(visible()).iter().filter(|cell| cell.mark == ' ').count();
    if without == 0 {
        return true;
    }
    let text = |cells: Vec<Cell>| cells.iter().map(|cell| cell.advance).sum::<f64>();
    let taken = text(cells(visible().chain(added()))) - text(cells(visible()));
    let gained = (taken - over) / without as f64;
    over / count as f64 <= gained * 0.5
}

/// Narrow the spaces of a finished line that is wider than `limit`. Returns the width taken off.
pub(crate) fn squeeze_line(items: &mut [LineItem], limit: f64) -> crate::error::Result<f64> {
    let first = after_tab(items);
    let cells = cells(items[first..].iter().map(|item| match item {
        LineItem::MultilingualText(span) => Some(span),
        _ => None,
    }));
    let Some(last) = cells.last() else { return Ok(0.0) };
    let ending = match &items[first + last.item] {
        LineItem::MultilingualText(span) => span.x_advances()[last.glyph + 1..].iter().sum(),
        _ => 0.0,
    };
    let over = items[..=first + last.item].iter().map(LineItem::width).sum::<f64>() - ending - limit;
    let spaces: f64 = elastic(&cells).map(|cell| cell.advance).sum();
    if over <= 0.01 || over > spaces * 0.25 + 0.02 {
        return Ok(0.0);
    }
    let kept = 1.0 - over / spaces;
    for (item, target) in items[first..].iter_mut().enumerate() {
        let LineItem::MultilingualText(span) = target else { continue };
        let mut advances = span.x_advances().to_vec();
        let mut changed = false;
        for cell in elastic(&cells).filter(|cell| cell.item == item) {
            advances[cell.glyph] *= kept;
            changed = true;
        }
        if changed {
            let mut base = span.base().clone();
            base.advances.clone_from(&advances);
            base.width = advances.iter().sum();
            *span = span.clone().with_base_and_advances(base, advances)?;
        }
    }
    Ok(over)
}

fn mark_width(segment: &MultilingualTextSegment, marks: OpenduruHanging) -> f64 {
    let visible = segment.text().trim_end_matches(' ');
    let Some(mark) = visible.chars().next_back() else { return 0.0 };
    if !marks.allows(mark) {
        return 0.0;
    }
    let at = visible.chars().count() as u32 - 1;
    segment
        .clusters()
        .iter()
        .filter(|cluster| cluster.char_start == at && cluster.char_end == at + 1)
        .flat_map(|cluster| {
            &segment.x_advances()[cluster.glyph_start as usize..cluster.glyph_end as usize]
        })
        .sum()
}

/// The width of the mark that ends `items` and may hang past the line, or zero.
pub(crate) fn hanging_mark(items: &[InlineItem], marks: OpenduruHanging) -> f64 {
    for item in items.iter().rev() {
        return match item {
            InlineItem::MultilingualText(segment) => {
                if segment.text().chars().all(|c| c == ' ') {
                    continue;
                }
                mark_width(segment, marks)
            }
            _ => 0.0,
        };
    }
    0.0
}

/// The same, for the visible items of a finished line.
pub fn openduru_hanging_mark(items: &[LineItem]) -> f64 {
    match items.last() {
        Some(LineItem::MultilingualText(segment)) => mark_width(segment, OpenduruHanging::Any),
        _ => 0.0,
    }
}

fn hangul(c: char) -> bool {
    matches!(c as u32, 0x1100..=0x11FF | 0x3130..=0x318F | 0xA960..=0xA97F | 0xAC00..=0xD7FF)
}

/// Han, kana and the full-width marks set with them, but not Hangul.
fn ideographic(c: char) -> bool {
    !hangul(c)
        && matches!(c as u32, 0x2E80..=0x31FF | 0x3400..=0x9FFF | 0xF900..=0xFAFF | 0xFF00..=0xFFEF | 0x20000..=0x3FFFF)
}

/// Line break opportunities (byte offsets) that Word has and UAX 14 does not.
pub(crate) fn extra_breaks(text: &str) -> impl Iterator<Item = usize> + '_ {
    let mut before = None;
    text.char_indices().filter_map(move |(at, c)| {
        let previous = before.replace(c)?;
        let starts_line = "ー‐–…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ".contains(c);
        // A run of leaders or dashes stays together.
        (starts_line && previous != c && (ideographic(previous) || hangul(previous))).then_some(at)
    })
}

/// Where a justified line takes its extra width.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenduruGaps {
    /// At its spaces.
    Spaces,
    /// Between neighbouring ideographic characters.
    Ideographs,
    /// After every character (Word 2010 and earlier, in a line of Japanese or Chinese).
    Everywhere,
}

impl OpenduruGaps {
    /// Choose from the visible characters of the line. An object is `None`.
    pub fn of(line: &[Option<char>]) -> Self {
        let has = |test: fn(char) -> bool| line.iter().flatten().any(|c| test(*c));
        let ideographs = has(ideographic);
        if LEGACY_JUSTIFICATION.load(Ordering::Relaxed) && ideographs && !has(hangul) {
            Self::Everywhere
        } else if has(|c| c == ' ') || !ideographs {
            Self::Spaces
        } else {
            Self::Ideographs
        }
    }

    /// Whether the line widens between these two neighbours.
    pub fn between(self, before: Option<char>, after: Option<char>) -> bool {
        match self {
            Self::Spaces => before == Some(' '),
            Self::Ideographs => before.is_none_or(ideographic) && after.is_none_or(ideographic),
            Self::Everywhere => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marks_hang_by_language() {
        let (japanese, korean) = (OpenduruHanging::of_language(Some("ja-JP")), OpenduruHanging::of_language(Some("ko-KR")));
        assert!("、。，．）」』】’”,.".chars().all(|mark| japanese.allows(mark)));
        assert!(!"〉》！？・：；)!?%".chars().any(|mark| japanese.allows(mark)));
        assert!(".,)!?」』〉》”:;%！？".chars().all(|mark| korean.allows(mark)));
        assert_eq!(OpenduruHanging::of_language(None), korean);
        assert!(!OpenduruHanging::Any.allows('가') && !OpenduruHanging::None.allows('。'));
    }

    #[test]
    fn small_kana_and_leaders_may_start_a_line() {
        assert_eq!(extra_breaks("ニャー").collect::<Vec<_>>(), [3, 6]);
        assert_eq!(extra_breaks("다……").collect::<Vec<_>>(), [3]);
        assert_eq!(extra_breaks("a…b").count(), 0);
    }

    /// `text` at 12pt, a kerned mark (written before `|`) 6pt wide, in a line `limit` wide.
    fn narrowed(text: &str, limit: f64) -> Option<(Vec<f64>, bool)> {
        let mut cells: Vec<Cell> = Vec::new();
        for mark in text.chars() {
            match (mark, cells.last_mut()) {
                ('|', Some(cell)) => cell.advance = 6.0,
                _ => cells.push(Cell { item: 0, glyph: cells.len(), mark, advance: 12.0, size: 12.0 }),
            }
        }
        let width = cells.iter().map(|cell| cell.advance).sum();
        narrow(&cells, width, limit, OpenduruMarks::Japanese, OpenduruHanging::Japanese).map(|fit| {
            let widths = cells.iter().zip(&fit.after).filter(|(cell, _)| !"漢".contains(cell.mark));
            (widths.map(|(cell, off)| ((cell.advance - off) * 10.0).round() / 10.0).collect(), fit.hangs)
        })
    }

    #[test]
    fn a_full_line_narrows_its_marks_like_word() {
        // Measured on Word PDFs (12pt, w:compatibilityMode 15 allows more in all, not from one mark).
        assert_eq!(narrowed("漢漢、漢漢漢漢", 78.0), Some((vec![6.0], false)));
        assert_eq!(narrowed("漢漢、漢漢漢漢", 77.0), None);
        assert_eq!(narrowed("漢漢、漢漢、漢漢漢漢", 114.0), Some((vec![9.0, 9.0], false)));
        assert_eq!(narrowed("漢漢、|「漢漢、漢漢漢", 108.0), Some((vec![3.0, 12.0, 9.0], false)));
        assert_eq!(narrowed("漢漢、漢漢漢漢。", 89.0), Some((vec![11.0, 6.0], false)));
        assert_eq!(narrowed("漢漢、漢漢漢漢。", 83.0), Some((vec![11.0, 12.0], true)));
        assert_eq!(narrowed("漢漢、漢漢漢漢。", 77.0), None);
        assert_eq!(narrowed("漢漢！漢漢ー漢漢", 95.0), None);
    }

    #[test]
    fn justified_lines_widen_where_word_does() {
        let line = |text: &str| text.chars().map(Some).collect::<Vec<_>>();
        assert_eq!(OpenduruGaps::of(&line("漢漢 漢漢")), OpenduruGaps::Spaces);
        assert_eq!(OpenduruGaps::of(&line("漢漢abc漢漢")), OpenduruGaps::Ideographs);
        assert_eq!(OpenduruGaps::of(&line("가나다라")), OpenduruGaps::Spaces);
        assert!(OpenduruGaps::Ideographs.between(Some('漢'), Some('、')));
        assert!(!OpenduruGaps::Ideographs.between(Some('漢'), Some('a')));
        assert!(!OpenduruGaps::Ideographs.between(Some('가'), Some('나')));
        openduru_set_legacy_justification(true);
        assert_eq!(OpenduruGaps::of(&line("漢漢 漢漢")), OpenduruGaps::Everywhere);
        assert_eq!(OpenduruGaps::of(&line("漢漢 가나")), OpenduruGaps::Spaces);
        openduru_set_legacy_justification(false);
    }
}
