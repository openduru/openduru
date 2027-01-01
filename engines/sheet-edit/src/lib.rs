//! 엑셀 파일을 고치고, 고친 칸과 그 칸을 쓰는 수식을 다시 셈해, 바뀐 칸만 화면에 돌려준다.
//! 보기는 openduru-sheet(rxls)가 하고 이 엔진은 처음 고칠 때 띄운다. 칸의 꼴은 openduru-sheet의 sheet()와 같다.
//! 모양은 두 엔진의 셈이 조금 다를 수 있어(표 모양, 색 밝기), 고치기 앞뒤로 달라진 것만 돌려준다. 고치지 않은 것은 보던 그대로 남는다.

use betteroffice_xlsx::{CalculationOptions, CellRange, CellRef, Color, MutationResult, Op, SheetId, Workbook};
use xlsx_model::numfmt::format_value;
use xlsx_model::{styles, AutoFilter, CellValue, DateSystem};
use xlsx_ops::{CellState, NumberFormatMutation, StylePatch, TextWrapping};
use serde_json::{json, Map, Value};
use std::collections::{BTreeSet, HashMap, HashSet};

pub struct Book(Workbook);

/// 왜 안 됐는지: damaged(못 엶) | locked(보호된 칸) | refused(할 수 없는 고치기) | bad-call
#[derive(Debug, PartialEq, Clone)]
pub struct Fail(pub &'static str, pub String);
fn fail(e: impl std::fmt::Display) -> Fail {
    let s = e.to_string();
    Fail(if s.contains("protected sheet") { "locked" } else { "refused" }, s)
}
type Out = Result<Value, Fail>;

/// 한 번에 돌려주는 칸의 한도. 넘으면 all로 알리고 화면이 시트를 다시 읽는다
const MOST: usize = 50_000;
/// 조건부 서식의 식을 한 시트에서 셈하는 횟수의 한도
const RULES: u64 = 400_000;

impl Book {
    pub fn open(bytes: &[u8]) -> Result<Book, Fail> {
        Workbook::open(bytes).map(Book).map_err(|e| Fail("damaged", e.to_string()))
    }
    pub fn save(&self) -> Result<Vec<u8>, Fail> {
        self.0.save().map_err(fail)
    }

    pub fn call(&mut self, op: &str, args: &Value) -> Out {
        let num = |v: &Value, k: &str| v.get(k).and_then(Value::as_u64).map(|n| n as u32).ok_or_else(|| Fail("bad-call", format!("{op}: {k}")));
        // 오늘 날짜를 쓰는 수식(TODAY·NOW)은 화면이 알려 준 지금 시각으로 셈한다
        let clock = CalculationOptions { now_serial: args.get("now").and_then(Value::as_f64) };
        match op {
            // 칸에 친 글 그대로: 수·날짜·참거짓·=수식은 엑셀처럼 알아듣는다.
            // cells: [[줄, 칸, 글, { as, form }?], …] as: 엔진이 알아듣게 바꿔 쓴 글(3월 5일 → 2026-03-05), form: 일반 형식 칸이면 입힐 표시 형식
            "edit" => {
                let sheet = SheetId(num(args, "sheet")?);
                let (mut list, mut forms) = (Vec::new(), Vec::new());
                for c in args.get("cells").and_then(Value::as_array).into_iter().flatten() {
                    let (Some(r), Some(k), Some(t)) = (c[0].as_u64(), c[1].as_u64(), c[2].as_str()) else { return Err(Fail("bad-call", op.into())) };
                    let at = CellRef::new(r as u32, k as u32);
                    let mut text = t;
                    // 백분율 칸에 30을 치면 30%, 0.3을 쳐도 30%(엑셀의 '자동 % 입력')
                    let share = t.trim().parse::<f64>().ok().filter(|n| n.abs() >= 1.0 && percent(&self.code(sheet, at))).map(|_| format!("{}%", t.trim()));
                    if let Some(p) = &share { text = p; }
                    if let Some(better) = c[3]["as"].as_str() {
                        let code = self.code(sheet, at);
                        if code != "@" { text = better; }
                        if let (true, Some(p)) = (code.eq_ignore_ascii_case("general"), c[3]["form"].as_str()) {
                            forms.push(Op::SetRangeNumberFormat { sheet, range: CellRange { start: at, end: at }, format: NumberFormatMutation::Custom { pattern: p.into() } });
                        }
                    }
                    // 줄을 나눠 치면 엑셀처럼 '줄 바꿈' 모양이 함께 붙는다
                    if text.contains('\n') && !text.starts_with('=') && !self.format(sheet, at).alignment.wrap_text {
                        forms.push(Op::PatchRangeStyle { sheet, range: CellRange { start: at, end: at }, patch: StylePatch { text_wrapping: Some(TextWrapping::Wrap), ..StylePatch::default() } });
                    }
                    list.push(betteroffice_xlsx::CellInput { cell: at, input: text.into() });
                }
                let touched: Vec<(u32, CellRef)> = list.iter().map(|c| (sheet.0, c.cell)).collect();
                let old = self.looks(&touched);
                let r = self.0.edit_cells(sheet, &list, clock).map_err(fail)?;
                let more = if forms.is_empty() { None } else { Some(self.0.apply_ops(forms, clock).map_err(fail)?) };
                Ok(self.changes(&r, more.as_ref(), touched, old))
            }
            // 칸을 베껴 넣는다(붙여넣기·채우기). from·to: [시트, 줄1, 칸1, 줄2, 칸2], to가 크면 되풀이한다. 수식의 자리는 옮긴 만큼 바뀐다.
            // what: "all" | "values" | "looks", put: [[줄, 칸, 수], …] 그 칸에는 베낀 값 대신 넣을 수(1, 2, 3 … 채우기), cut: 본디 칸을 비운다
            "copy" => {
                let area = |k: &str| -> Option<(SheetId, CellRange)> {
                    let a = args.get(k)?.as_array()?;
                    let n = |i: usize| a.get(i)?.as_u64().map(|n| n as u32);
                    Some((SheetId(n(0)?), CellRange { start: CellRef::new(n(1)?, n(2)?), end: CellRef::new(n(3)?, n(4)?) }))
                };
                let (Some((src, a)), Some((dst, b))) = (area("from"), area("to")) else { return Err(Fail("bad-call", op.into())) };
                let cut = args.get("cut").and_then(Value::as_bool) == Some(true);
                let what = args.get("what").and_then(Value::as_str).unwrap_or("all");
                if (b.end.row - b.start.row + 1) as u64 * (b.end.col - b.start.col + 1) as u64 > MOST as u64 { return Err(Fail("many", String::new())); }
                let put: HashMap<(u32, u32), f64> = args.get("put").and_then(Value::as_array).into_iter().flatten().filter_map(|p| Some(((p[0].as_u64()? as u32, p[1].as_u64()? as u32), p[2].as_f64()?))).collect();
                let (rows, cols) = (a.end.row - a.start.row + 1, a.end.col - a.start.col + 1);
                let mut ops = Vec::new();
                let mut touched = Vec::new();
                // skip: [[줄, 개수], …] 필터에 걸러져 건너뛸 줄
                let skip: Vec<(u64, u64)> = args.get("skip").and_then(Value::as_array).into_iter().flatten().filter_map(|p| Some((p[0].as_u64()?, p[1].as_u64()?))).collect();
                for r in b.start.row..=b.end.row {
                    if skip.iter().any(|(at, n)| r as u64 >= *at && (r as u64) < at + n) { continue; }
                    for c in b.start.col..=b.end.col {
                        let (at, from) = (CellRef::new(r, c), CellRef::new(a.start.row + (r - b.start.row) % rows, a.start.col + (c - b.start.col) % cols));
                        if src == dst && at == from { continue; }
                        let mut s = self.state(src, from)?;
                        let here = self.state(dst, at)?;
                        if let Some(n) = put.get(&(r, c)) {
                            s.value = CellValue::Number { value: *n };
                            s.formula = None;
                        } else if let Some(f) = s.formula.take() {
                            if cut { s.formula = Some(f); } else if what == "all" { s.formula = Some(xlsx_parse::translate_formula(&f, from, at).map_err(fail)?); }
                        }
                        if what == "values" { s.style = here.style; }
                        if what == "looks" { s.value = here.value; s.formula = here.formula; }
                        touched.push((dst.0, at));
                        ops.push(Op::SetCell { sheet: dst, at, cell: s });
                    }
                }
                if cut {
                    for (_, at) in self.inside(src, a) {
                        if src == dst && b.contains(at) { continue; }
                        touched.push((src.0, at));
                        ops.push(Op::SetCell { sheet: src, at, cell: CellState::default() });
                    }
                }
                let old = self.looks(&touched);
                let r = self.0.apply_ops(ops, clock).map_err(fail)?;
                Ok(self.changes(&r, None, touched, old))
            }
            // 엔진의 고치기 말 그대로: 서식, 줄·칸 넣고 지우기, 합치기, 너비, 시트
            "ops" => {
                let ops: Vec<Op> = serde_json::from_value(args.get("ops").cloned().unwrap_or(Value::Null)).map_err(|e| Fail("bad-call", e.to_string()))?;
                // clear: [[시트, 줄1, 칸1, 줄2, 칸2], …] 먼저 글만 비울 곳(칸 합치기에서 왼쪽 위만 남길 때)
                let mut wipe = Vec::new();
                for (s, at) in self.watched(&json!({ "watch": args.get("clear") })) {
                    let style = self.state(SheetId(s), at)?.style;
                    wipe.push(Op::SetCell { sheet: SheetId(s), at, cell: CellState { style, ..CellState::default() } });
                }
                let ops: Vec<Op> = wipe.into_iter().chain(ops).collect();
                let mut touched = self.watched(args);
                for o in &ops {
                    if let Op::PatchRangeStyle { sheet, range, .. } | Op::SetRangeNumberFormat { sheet, range, .. } = o {
                        touched.extend(self.inside(*sheet, *range));
                    }
                }
                let old = self.looks(&touched);
                let r = self.0.apply_ops(ops, clock).map_err(fail)?;
                // 새로 넣은 줄·열은 엑셀처럼 앞 줄·열의 모양을 따른다. like: { sheet, rows | cols: [본받을 번호, 넣은 자리, 개수] }
                let mut looks = Vec::new();
                for (key, across) in [("rows", true), ("cols", false)] {
                    let l = &args["like"];
                    let n = |i: usize| l[key][i].as_u64().map(|n| n as u32);
                    let (Some(sheet), Some(from), Some(at), Some(count)) = (l["sheet"].as_u64(), n(0), n(1), n(2)) else { continue };
                    let sheet = SheetId(sheet as u32);
                    let line = if across { CellRange { start: CellRef::new(from, 0), end: CellRef::new(from, 16_383) } } else { CellRange { start: CellRef::new(0, from), end: CellRef::new(1_048_575, from) } };
                    for (_, c) in self.inside(sheet, line) {
                        let Some(style) = self.0.sheet(sheet).ok().and_then(|s| s.cell(c)).and_then(|c| c.style) else { continue };
                        for i in at..at + count {
                            looks.push(Op::SetCell { sheet, at: if across { CellRef::new(i, c.col) } else { CellRef::new(c.row, i) }, cell: CellState { style: Some(style), ..CellState::default() } });
                        }
                    }
                }
                let more = if looks.is_empty() || looks.len() > MOST { None } else { Some(self.0.apply_ops(looks, clock).map_err(fail)?) };
                Ok(self.changes(&r, more.as_ref(), touched, old))
            }
            // 한 시트 안에서 오려 붙이기: 옮긴 칸을 쓰던 수식이 새 자리를 따라온다
            "move" => {
                let n = |i: usize| args["from"][i].as_u64().unwrap_or(0) as u32;
                let (sheet, a, to) = (SheetId(n(0)), CellRange { start: CellRef::new(n(1), n(2)), end: CellRef::new(n(3), n(4)) }, CellRef::new(num(args, "row")?, num(args, "col")?));
                let b = CellRange { start: to, end: CellRef::new(to.row + a.end.row - a.start.row, to.col + a.end.col - a.start.col) };
                let mut touched = self.inside(sheet, a);
                touched.extend(self.inside(sheet, b));
                let old = self.looks(&touched);
                let r = self.0.move_range(sheet, a, to, clock).map_err(fail)?;
                Ok(self.changes(&r, None, touched, old))
            }
            // 자동 필터. range: [줄1, 칸1, 줄2, 칸2] | null(필터를 없앤다), columns: [{ at: 범위의 몇째 열, values: [[그 값이 든 줄, 보는 글], …], blank: 빈칸도 남김 }],
            // rows: [[줄, 개수, 숨길지], …] 조건에 따라 숨기고 보일 줄(어느 줄이 남는지는 보는 글로 정하므로 화면이 센다)
            "filter" => {
                let sheet = SheetId(num(args, "sheet")?);
                let area = args["range"].as_array().map(|a| {
                    let n = |i: usize| a.get(i).and_then(Value::as_u64).unwrap_or(0) as u32;
                    CellRange { start: CellRef::new(n(0), n(1)), end: CellRef::new(n(2), n(3)) }
                });
                let had = self.0.sheet(sheet).map_err(fail)?.auto_filter.clone();
                let mut ops = Vec::new();
                let same = had.as_ref().map(|f| f.range) == area;
                if !same {
                    if had.is_some() { ops.push(Op::SetAutoFilter { sheet, range: None }); }
                    if area.is_some() { ops.push(Op::SetAutoFilter { sheet, range: area }); }
                }
                let columns: Vec<&Value> = args["columns"].as_array().into_iter().flatten().collect();
                let old = same && had.as_ref().is_some_and(|f| f.raw_xml.is_some());
                if let (Some(range), true) = (area, old || !columns.is_empty()) {
                    let mut xml = format!("<autoFilter ref=\"{}\">", range.to_a1());
                    for c in &columns {
                        xml += &format!("<filterColumn colId=\"{}\"><filters{}>", num(c, "at")?, if c["blank"].as_bool() == Some(true) { " blank=\"1\"" } else { "" });
                        // 날짜 칸은 엑셀이 글이 아니라 연·월·일로 견준다. 파일에는 글이 먼저, 날짜가 뒤에 온다
                        let (mut texts, mut days, mut seen) = (String::new(), String::new(), HashSet::new());
                        for v in c["values"].as_array().into_iter().flatten() {
                            let one = match v[0].as_u64().and_then(|r| self.day(sheet, CellRef::new(r as u32, range.start.col + num(c, "at").unwrap_or(0)))) {
                                Some(d) => (d, true),
                                None => (format!("<filter val=\"{}\"/>", escape(v[1].as_str().unwrap_or(""))), false),
                            };
                            if seen.insert(one.clone()) { if one.1 { days += &one.0 } else { texts += &one.0 } }
                        }
                        xml += &texts;
                        xml += &days;
                        xml += "</filters></filterColumn>";
                    }
                    let filter = AutoFilter { range, raw_xml: Some(xml + "</autoFilter>"), source_count: 1, filter_columns: columns.iter().map(|c| num(c, "at")).collect::<Result<_, _>>()?, has_sort_state: false };
                    ops.push(Op::RestoreAutoFilter { sheet, filter: Some(filter) });
                }
                for r in args["rows"].as_array().into_iter().flatten() {
                    let (Some(row), Some(count), Some(hidden)) = (r[0].as_u64(), r[1].as_u64(), r[2].as_bool()) else { return Err(Fail("bad-call", op.into())) };
                    ops.push(Op::SetRowsVisibility { sheet, row: row as u32, count: count as u32, hidden });
                }
                let r = self.0.apply_ops(ops, clock).map_err(fail)?;
                Ok(self.changes(&r, None, vec![], Looks::new()))
            }
            // watch: [[시트, 줄1, 칸1, 줄2, 칸2], …] 그 고치기가 손댔던 곳
            "undo" | "redo" => {
                let touched = self.watched(args);
                let old = self.looks(&touched);
                let r = if op == "undo" { self.0.undo(clock) } else { self.0.redo(clock) }.map_err(fail)?;
                Ok(self.changes(&r, None, touched, old))
            }
            "state" => Ok(json!({ "undo": self.0.can_undo(), "redo": self.0.can_redo(), "sheets": self.0.sheet_info().map_err(fail)?.sheet_names })),
            // 칸을 고칠 때 칸 안에 넣을 글(수식은 =부터)
            "input" => {
                let (sheet, at) = (SheetId(num(args, "sheet")?), CellRef::new(num(args, "row")?, num(args, "col")?));
                // 날짜와 시각은 한국어 엑셀처럼 2026-03-15 13:30 꼴로
                if let Some(CellValue::Number { value }) = self.0.sheet(sheet).ok().and_then(|s| s.cell(at)).filter(|c| c.formula.is_none()).map(|c| c.value.clone()) {
                    if percent(&self.code(sheet, at)) {
                        return Ok(json!(format!("{}%", format!("{:.13}", value * 100.0).trim_end_matches('0').trim_end_matches('.'))));
                    }
                    if value >= 0.0 && openduru_numfmt::shows_date(&self.code(sheet, at)) {
                        let (day, time) = (value.trunc(), value.fract());
                        let as_text = |v: f64, code: &str| format_value(&CellValue::Number { value: v }, code, self.0.model().date_system).text;
                        let clock = as_text(time, "h:mm:ss");
                        let clock = clock.strip_suffix(":00").unwrap_or(&clock);
                        return Ok(json!(if day == 0.0 { clock.to_string() } else if time == 0.0 { as_text(day, "yyyy-mm-dd") } else { format!("{} {clock}", as_text(day, "yyyy-mm-dd")) }));
                    }
                }
                Ok(json!(self.0.cell(sheet, at).map_err(fail)?.input))
            }
            "cells" => {
                let sheet = SheetId(num(args, "sheet")?);
                let r = CellRange { start: CellRef::new(num(args, "r1")?, num(args, "c1")?), end: CellRef::new(num(args, "r2")?, num(args, "c2")?) };
                let plain = json!({}); // 모양을 통째로
                Ok(json!(self.inside(sheet, r).into_iter().map(|(s, at)| self.cell(s, at, Some(&plain))).collect::<Vec<_>>()))
            }
            // 식으로 된 조건부 서식이 맞는 칸들 → [[차례, [줄, 칸, 줄, 칸, …] | null], …]. null: 셈할 수 없는 규칙
            "conds" => {
                let area = CellRange { start: CellRef::new(0, 0), end: CellRef::new(num(args, "r2")?, num(args, "c2")?) };
                let hits = self.0.conditional_hits(SheetId(num(args, "sheet")?), area, clock.now_serial.unwrap_or(0.0), RULES);
                Ok(json!(hits.into_iter().map(|(order, cells)| json!([order, cells.map(|l| l.into_iter().flat_map(|c| [row(c), col(c)]).collect::<Vec<_>>())])).collect::<Vec<_>>()))
            }
            _ => Err(Fail("bad-call", op.into())),
        }
    }

    /// 범위 안의 칸들. 시트 끝까지 고른 범위는 글이나 모양이 있는 데까지만
    fn inside(&self, sheet: SheetId, r: CellRange) -> Vec<(u32, CellRef)> {
        let Ok(s) = self.0.sheet(sheet) else { return vec![] };
        let (mut last_r, mut last_c) = (0u32, 0u32);
        for (at, _) in s.iter_cells() {
            last_r = last_r.max(row(at));
            last_c = last_c.max(col(at));
        }
        let (r1, c1, r2, c2) = (row(r.start), col(r.start), row(r.end).min(last_r.max(row(r.start)) + 200), col(r.end).min(last_c.max(col(r.start)) + 50));
        let mut out = Vec::new();
        for y in r1..=r2 {
            for x in c1..=c2 {
                if out.len() > MOST { return out; }
                out.push((sheet.0, CellRef::new(y, x)));
            }
        }
        out
    }
    fn watched(&self, args: &Value) -> Vec<(u32, CellRef)> {
        let mut out = Vec::new();
        for w in args.get("watch").and_then(Value::as_array).into_iter().flatten() {
            let n = |i: usize| w[i].as_u64().unwrap_or(0) as u32;
            out.extend(self.inside(SheetId(n(0)), CellRange { start: CellRef::new(n(1), n(2)), end: CellRef::new(n(3), n(4)) }));
        }
        out
    }
    fn looks(&self, list: &[(u32, CellRef)]) -> Looks {
        list.iter().map(|(s, at)| ((*s, row(*at), col(*at)), self.style(*s, *at))).collect()
    }
    fn style(&self, sheet: u32, at: CellRef) -> Value {
        let Ok(s) = self.0.sheet(SheetId(sheet)) else { return Value::Null };
        self.look(&self.0.model().styles.resolved_format(s.effective_style(at)))
    }
    fn changes(&self, r: &MutationResult, more: Option<&MutationResult>, touched: Vec<(u32, CellRef)>, old: Looks) -> Value {
        let mut seen = BTreeSet::new();
        let mut cells = Vec::new();
        let list = touched.into_iter().chain(r.changed.iter().chain(more.into_iter().flat_map(|m| m.changed.iter())).map(|a| (a.sheet.0, a.cell)));
        let mut all = false;
        for (s, at) in list {
            if !seen.insert((s, row(at), col(at))) { continue; }
            if cells.len() >= MOST { all = true; break; }
            cells.push(json!([s, self.cell(s, at, old.get(&(s, row(at), col(at))))]));
        }
        let steps = r.applied as u32 + more.is_some_and(|m| m.applied) as u32; // 되돌릴 때 엔진에 몇 번 말해야 하는지
        json!({ "steps": steps, "cells": cells, "all": all, "loops": r.cycle_cells.len() })
    }

    /// 날짜가 든 칸이면 필터에 적을 날짜. 시각만 든 칸(하루 안)은 글로 견준다
    fn day(&self, sheet: SheetId, at: CellRef) -> Option<String> {
        let CellValue::Number { value } = self.0.sheet(sheet).ok()?.cell(at)?.value.clone() else { return None };
        if value < 1.0 || !openduru_numfmt::shows_date(&self.code(sheet, at)) { return None; }
        let text = format_value(&CellValue::Number { value }, "yyyy-m-d-h-mm-ss", self.0.model().date_system).text;
        let n: Vec<u32> = text.split('-').map(str::parse).collect::<Result<_, _>>().ok()?;
        let [y, m, d, h, mi, s] = n[..] else { return None };
        let clock = if h + mi + s == 0 { String::new() } else { format!(" hour=\"{h}\" minute=\"{mi}\" second=\"{s}\"") };
        Some(format!("<dateGroupItem year=\"{y}\" month=\"{m}\" day=\"{d}\"{clock} dateTimeGrouping=\"{}\"/>", if clock.is_empty() { "day" } else { "second" }))
    }

    /// 칸에 든 것. 비어 있으면 줄·칸에 입힌 모양만
    fn state(&self, sheet: SheetId, at: CellRef) -> Result<CellState, Fail> {
        let s = self.0.sheet(sheet).map_err(fail)?;
        Ok(match s.cell(at) { Some(c) => CellState::from(c), None => CellState { style: s.effective_style(at), ..CellState::default() } })
    }
    fn format(&self, sheet: SheetId, at: CellRef) -> styles::ResolvedFormat<'_> {
        self.0.model().styles.resolved_format(self.0.sheet(sheet).ok().and_then(|s| s.effective_style(at)))
    }
    fn code(&self, sheet: SheetId, at: CellRef) -> String {
        match self.format(sheet, at).number_format { styles::FormatCode::Custom(c) => c, styles::FormatCode::Builtin(n) => openduru_numfmt::builtin(n).unwrap_or("General") }.to_string()
    }

    /// [줄, 칸, 보이는 글, 달라진 모양 | null(지워진 것은 null 값), 종류, { v, f, g, k }]
    fn cell(&self, sheet: u32, at: CellRef, old: Option<&Value>) -> Value {
        let (m, id) = (self.0.model(), SheetId(sheet));
        let Ok(s) = self.0.sheet(id) else { return Value::Null };
        let style = s.effective_style(at);
        let f = m.styles.resolved_format(style);
        let code = match f.number_format { styles::FormatCode::Custom(c) => c, styles::FormatCode::Builtin(n) => openduru_numfmt::builtin(n).unwrap_or("General") };
        let c = s.cell(at);
        let value = c.map(|c| c.value.clone()).unwrap_or_default();
        let early = m.date_system == DateSystem::V1904;
        let shown = match &value {
            CellValue::Number { value } => openduru_numfmt::number(*value, code, early),
            CellValue::Text { value } => openduru_numfmt::text(value, code),
            v => openduru_numfmt::Shown { text: format_value(v, code, m.date_system).text, ..Default::default() },
        };
        let mut x = Map::new();
        let kind = match &value {
            CellValue::Number { value } => {
                x.insert("v".into(), json!(value));
                if code.is_empty() || code.eq_ignore_ascii_case("general") { x.insert("g".into(), json!(1)); }
                if code == "@" { x.insert("q".into(), json!(1)); }
                if let Some((at, with)) = shown.fill { x.insert("p".into(), json!([at, with.to_string()])); }
                "n"
            }
            CellValue::Bool { .. } => "b",
            CellValue::Error { .. } => "e",
            _ => "t",
        };
        if let Some(k) = shown.color.as_ref().filter(|c| c.starts_with('#')) { x.insert("k".into(), json!(k)); }
        if let Some(t) = c.and_then(|c| c.formula.as_ref()) { x.insert("f".into(), json!(t)); }
        json!([row(at), col(at), shown.text, old.and_then(|o| differs(o, &self.look(&f))), kind, x])
    }
    fn look(&self, f: &styles::ResolvedFormat) -> Value {
        let ink = |c: &Option<Color>| c.as_ref().and_then(|c| self.0.model().styles.resolve_color(c));
        let mut m = Map::new();
        let mut put = |k: &str, v: Option<Value>| { if let Some(v) = v { m.insert(k.into(), v); } };
        let yes = |b: bool| b.then_some(json!(true));
        put("font", f.font.name.as_ref().map(|n| json!(n)));
        put("size", f.font.size_pt.map(|n| json!(n)));
        put("ink", ink(&f.font.color).map(|c| json!(c)));
        put("bold", yes(f.font.bold));
        put("italic", yes(f.font.italic));
        put("under", yes(f.font.underline != betteroffice_xlsx::RunUnderline::None));
        put("strike", yes(f.font.strike));
        match f.fill {
            styles::Fill::Solid(c) => put("fill", self.0.model().styles.resolve_color(c).map(|c| json!(c))),
            styles::Fill::Pattern { pattern, fg, bg } => put("pattern", Some(json!([title(pattern), ink(fg), ink(bg)]))),
            _ => {}
        }
        for (k, e) in [("bl", &f.border.left), ("br", &f.border.right), ("bt", &f.border.top), ("bb", &f.border.bottom)] {
            put(k, e.as_ref().map(|e| {
                let (k, color) = (thick(&e.style), ink(&e.color));
                match dash(&e.style) { "" => json!([k, color]), d => json!([k, color, d]) }
            }));
        }
        let word = |v: Value| v.as_str().map(str::to_lowercase).unwrap_or_default();
        put("h", f.alignment.h.as_ref().and_then(|h| match word(json!(h)).as_str() { "left" => Some("left"), "center" | "centercontinuous" => Some("center"), "right" => Some("right"), "justify" => Some("justify"), "distributed" => Some("distributed"), _ => None }).map(|h| json!(h)));
        put("across", f.alignment.h.as_ref().filter(|h| word(json!(h)) == "centercontinuous").map(|_| json!(true)));
        put("v", f.alignment.v.as_ref().and_then(|v| match word(json!(v)).as_str() { "top" => Some("top"), "bottom" => Some("bottom"), "center" => Some("middle"), _ => None }).map(|v| json!(v)));
        put("wrap", yes(f.alignment.wrap_text));
        put("fit", yes(f.alignment.shrink_to_fit));
        // 파일에는 아래로 돌린 각도가 91~180으로 적혀 있다
        put("turn", f.alignment.text_rotation.filter(|t| *t != 0).map(|t| json!(if (91..=180).contains(&t) { 90 - t as i32 } else { t as i32 })));
        put("indent", f.alignment.indent.filter(|n| *n != 0).map(|n| json!(n)));
        Value::Object(m)
    }
}

type Looks = HashMap<(u32, u32, u32), Value>;
/// 달라진 것만. 없어진 것은 null로
fn differs(old: &Value, new: &Value) -> Option<Value> {
    let (a, b) = (old.as_object()?, new.as_object()?);
    let mut out: Map<String, Value> = b.iter().filter(|(k, v)| a.get(*k) != Some(v)).map(|(k, v)| (k.clone(), v.clone())).collect();
    out.extend(a.keys().filter(|k| !b.contains_key(*k)).map(|k| (k.clone(), Value::Null)));
    (!out.is_empty()).then_some(Value::Object(out))
}
/// 번호로만 적힌 형식 가운데 한국어 엑셀에서 다르게 보이는 것(ECMA-376 18.8.30의 ko-kr)
fn percent(code: &str) -> bool {
    code.split('"').step_by(2).any(|s| s.contains('%'))
}
/// XML 속성에 넣을 글. 줄 바꿈은 엑셀처럼 번호로 적는다
fn escape(s: &str) -> String {
    s.chars().map(|c| match c { '&' => "&amp;".into(), '<' => "&lt;".into(), '>' => "&gt;".into(), '"' => "&quot;".into(), '\n' => "&#10;".into(), '\t' => "&#9;".into(), c if c < ' ' => String::new(), c => c.to_string() }).collect()
}
fn row(c: CellRef) -> u32 { c.row }
fn col(c: CellRef) -> u32 { c.col }
fn title(p: &styles::PatternType) -> String {
    let s = json!(p).as_str().unwrap_or("").to_string();
    s.chars().take(1).flat_map(char::to_uppercase).chain(s.chars().skip(1)).collect()
}
/// 점선의 종류. 보기 엔진의 line()과 같은 이름
fn dash(s: &styles::BorderStyle) -> &'static str {
    match json!(s).as_str().unwrap_or("").to_lowercase().as_str() {
        "hair" => "hair", "dotted" => "dotted", "dashed" => "dashed", "dashdot" | "mediumdashdot" => "dashDot", "dashdotdot" | "mediumdashdotdot" => "dashDotDot",
        "mediumdashed" => "mediumDashed", "slantdashdot" => "slantDashDot", _ => "",
    }
}
fn thick(s: &styles::BorderStyle) -> u8 {
    match json!(s).as_str().unwrap_or("").to_lowercase().as_str() { "medium" | "mediumdashed" | "mediumdashdot" | "mediumdashdotdot" | "slantdashdot" => 2, "thick" => 3, "double" => 4, _ => 1 }
}

#[cfg(target_arch = "wasm32")]
mod web {
    use super::{Book, Fail};
    use wasm_bindgen::prelude::*;

    /// 자바스크립트로는 { code, message } 글로 넘긴다
    fn js(f: Fail) -> JsValue {
        serde_json::json!({ "code": f.0, "message": f.1 }).to_string().into()
    }
    #[wasm_bindgen(js_name = EditBook)]
    pub struct WebBook(Book);
    #[wasm_bindgen(js_class = EditBook)]
    impl WebBook {
        #[wasm_bindgen(constructor)]
        pub fn new(bytes: &[u8]) -> Result<WebBook, JsValue> {
            Book::open(bytes).map(WebBook).map_err(js)
        }
        pub fn call(&mut self, op: &str, args: &str) -> Result<String, JsValue> {
            let args = serde_json::from_str(args).map_err(|e| js(Fail("bad-call", e.to_string())))?;
            self.0.call(op, &args).map(|v| v.to_string()).map_err(js)
        }
        pub fn save(&self) -> Result<Vec<u8>, JsValue> {
            self.0.save().map_err(js)
        }
    }
}
