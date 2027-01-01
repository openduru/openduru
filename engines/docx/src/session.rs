//! 워드 문서를 연 채로 고치기. 문서를 들고 있다가 명령이 올 때마다 원본 XML의 그곳만 바꾸고, 다시 배치해 바뀐 쪽만 돌려준다.
//!
//! 표준 입력과 출력으로 주고받는다: [글 길이 u32][붙임 길이 u32][JSON 글][붙임]. 물음 하나에 답 하나.
//! 커서 자리는 [문단, 글자]다. 문단은 부분 차례 × STEP + 그 부분에서 몇 번째 `<w:p>`인가이다.
use crate::edit::ops::{self, Story};
use crate::edit::package::{Change, Package};
use crate::edit::para::{Kind, Lock, Para, OBJECT};
use crate::edit::props::{char_sets, para_sets, Styles};
use crate::edit::tree::{attr, Tree};
use crate::edit::{blank, cells, object, table};
use crate::geometry::{self, Line, ParaUnits, RawCell, RawLine};
use crate::{installed, normalize, textmap, FontSet, Fonts};
use oxml_layout::{PageFrame, SourceNodeId};
use rdocx_layout::WordLayoutResult;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::io::{Read, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::rc::Rc;
use std::sync::Arc;

mod clip;
mod parts;
mod style;

pub const STEP: u32 = 1_000_000;
type Pos = (u32, usize);
type Res<T> = Result<T, String>;
type FontKey = (BTreeSet<String>, BTreeSet<char>);

struct Undo {
    changes: Vec<Change>,
    before: (Pos, Pos),
    after: (Pos, Pos),
    /// 이어 친 글자처럼 한 번에 되돌릴 묶음의 이름
    group: String,
}

/// 글꼴, 굵게, 기울임, 글
type ArtKey = (String, bool, bool, String);

pub struct Session {
    fonts: Fonts,
    installed: installed::Installed,
    pack: Package,
    /// 글이 든 부분들
    stories: Vec<usize>,
    /// 부분마다 (손질하기 전, 손질한 뒤)
    normal: HashMap<usize, (Arc<Vec<u8>>, Arc<Vec<u8>>)>,
    styles: Styles,
    font_key: FontKey,
    set: FontSet,
    kept: HashMap<(String, u64), Vec<u8>>,
    layout: Option<WordLayoutResult>,
    raw: RefCell<HashMap<usize, Rc<(Vec<RawLine>, Vec<RawCell>)>>>,
    /// 배치의 글꼴 번호마다 어느 글꼴인가
    faces: Vec<u64>,
    /// 쪽마다 모습이 바뀌면 올라가는 번호
    vers: Vec<u32>,
    count: u32,
    undo: Vec<Undo>,
    redo: Vec<Undo>,
    locked: Option<String>,
    /// 이 문서에서 복사한 것인지 알아보는 표
    token: String,
    /// 만들어 둔 글맵시
    arts: RefCell<HashMap<ArtKey, Option<Vec<crate::vmlshape::Seg>>>>,
    /// 고치면서 알릴 말
    word: std::cell::Cell<Option<&'static str>>,
}

fn pos(v: &Value) -> Option<Pos> {
    Some((v[0].as_u64()? as u32, v[1].as_u64()? as usize))
}
fn put(p: Pos) -> Value { json!([p.0, p.1]) }

#[cfg(not(target_arch = "wasm32"))]
fn token() -> String { format!("{}-{:?}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()) }
/// wasm에는 시계도 프로세스 번호도 없어 부르는 쪽이 문서마다 다른 이름을 준다
#[cfg(target_arch = "wasm32")]
fn token() -> String { TOKEN.with(|t| t.borrow().clone()) }
#[cfg(target_arch = "wasm32")]
thread_local! { static TOKEN: RefCell<String> = const { RefCell::new(String::new()) }; }
#[cfg(target_arch = "wasm32")]
pub fn name_session(name: String) { TOKEN.with(|t| *t.borrow_mut() = name) }

impl Session {
    pub fn open(bytes: Vec<u8>, fonts: Fonts) -> Res<Self> {
        oxml_layout::east_asian::openduru_set_editing(true);
        rdocx_layout::openduru_keep_engine(true);
        crate::check_unpacked(&bytes)?;
        let pack = Package::read(bytes).ok_or("워드 문서(DOCX)를 읽지 못했어요. 파일이 깨졌을 수 있어요.")?;
        let stories: Vec<usize> = (0..pack.parts.len()).filter(|k| textmap::is_story(&pack.parts[*k].name)).collect();
        let installed = installed::Installed::scan(&fonts.installed);
        let mut s = Self {
            fonts, installed, pack, stories, normal: HashMap::new(), styles: Styles::default(), font_key: Default::default(),
            set: FontSet { owned: vec![], used: vec![], missing: vec![] }, kept: HashMap::new(), layout: None, raw: Default::default(),
            faces: vec![], vers: vec![], count: 0, undo: vec![], redo: vec![], locked: None,
            arts: Default::default(), word: Default::default(), token: token(),
        };
        s.read_styles();
        s.locked = s.why_locked();
        s.lay_out()?;
        Ok(s)
    }

    /// 되살릴 때: 앞 엔진에서 쓰던 부분 차례를 그대로 따른다(문단 번호가 달라지지 않게)
    fn arrange(&mut self, names: &[&str]) -> Res<()> {
        let mut list: Vec<usize> = vec![];
        for n in names {
            // 저장할 때 빠진(쓰이지 않던) 부분은 빈자리로 둔다
            let k = self.pack.find(n).unwrap_or_else(|| self.pack.add(n, b"<w:hdr></w:hdr>".to_vec()));
            if !list.contains(&k) { list.push(k) }
        }
        let rest: Vec<usize> = self.stories.iter().copied().filter(|k| !list.contains(k)).collect();
        list.extend(rest);
        if list == self.stories { return Ok(()) }
        self.stories = list;
        self.normal.clear();
        self.lay_out()
    }
    fn story_names(&self) -> Vec<&String> { self.stories.iter().map(|k| &self.pack.parts[*k].name).collect() }

    fn read_styles(&mut self) {
        let p = &self.pack;
        let language = p.text_of("word/settings.xml").split_once("<w:themeFontLang").and_then(|x| attr(x.1.split('>').next()?, "w:eastAsia")).unwrap_or_default();
        self.styles = Styles::read(p.text_of("word/styles.xml"), p.text_of("word/theme/theme1.xml"), &language);
        // 본문을 손질할 때 스타일을 보므로 다시 한다
        self.normal.clear();
    }

    /// 스타일이 바뀌었으면 다시 읽는다
    fn styles_if(&mut self, changes: &[Change]) {
        if self.pack.find("word/styles.xml").is_some_and(|k| changes.iter().any(|c| c.part == k)) { self.read_styles() }
    }

    fn why_locked(&self) -> Option<String> {
        let settings = self.pack.text_of("word/settings.xml");
        if let Some(t) = Tree::parse(settings) {
            let on = t.named("w:documentProtection").any(|k| matches!(t.attr(k, "w:enforcement").as_deref(), Some("1" | "true" | "on")));
            if on { return Some("고치지 못하게 보호된 워드 문서예요. 워드에서 편집 제한을 풀면 고칠 수 있어요.".into()) }
        }
        let body = self.stories.iter().find(|k| self.pack.parts[**k].name.to_ascii_lowercase().starts_with("word/document"));
        if body.and_then(|k| self.pack.text(*k)).is_none_or(|x| !Story::read(x).is_ok_and(|s| !s.paras.is_empty())) {
            return Some("이 문서는 짜임이 특이해서 보기만 할 수 있어요.".into());
        }
        None
    }

    // ---------------- 배치 ----------------

    /// 엔진에 넘길 꾸러미. 바뀌지 않은 부분은 앞서 손질해 둔 것을 다시 쓴다.
    fn prepared(&mut self) -> Vec<u8> {
        let normalizer = normalize::Normalizer::new(self.pack.text_of("word/theme/theme1.xml"), self.pack.text_of("word/styles.xml"), self.pack.text_of("word/webSettings.xml"));
        let mut parts: Vec<normalize::Part> = vec![];
        for (k, p) in self.pack.parts.iter().enumerate() {
            let old = self.normal.get(&k).filter(|n| Arc::ptr_eq(&n.0, &p.data)).map(|n| n.1.clone());
            let data = old.unwrap_or_else(|| {
                let stamped = self.stories.iter().position(|s| *s == k).and_then(|i| {
                    Some(textmap::stamp(std::str::from_utf8(&p.data).ok()?, &mut (i as u32 * STEP)).into_bytes())
                });
                let data = stamped.as_deref().unwrap_or(&p.data);
                let art = |name: &str, bold: bool, italic: bool, text: &str| {
                    // 글꼴 파일을 모두 열어 보는 일이라 같은 글맵시는 한 번만 만든다
                    let key = (name.to_string(), bold, italic, text.to_string());
                    if let Some(old) = self.arts.borrow().get(&key) { return old.clone() }
                    let new = crate::word_art(&self.installed, &self.fonts, name, bold, italic, text);
                    self.arts.borrow_mut().insert(key, new.clone());
                    new
                };
                let done = normalizer.part(&p.name, data, &art).map(Arc::new).unwrap_or_else(|| stamped.map_or(p.data.clone(), Arc::new));
                self.normal.insert(k, (p.data.clone(), done.clone()));
                done
            });
            parts.push((p.name.clone(), Some(data.to_vec()), zip::CompressionMethod::Stored));
        }
        normalize::finish(&mut parts);
        let mut w = zip::ZipWriter::new(std::io::Cursor::new(vec![]));
        for (name, data, _) in parts {
            let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            if w.start_file(name, options).is_ok() { let _ = w.write_all(&data.unwrap_or_default()); }
        }
        w.finish().map(|c| c.into_inner()).unwrap_or_default()
    }

    fn lay_out(&mut self) -> Res<()> {
        let first = self.layout.is_none();
        let bytes = self.prepared();
        if first { crate::apply_settings(&bytes, &self.fonts) }
        let key = (crate::font_names(&bytes), crate::document_chars(&bytes));
        // 지운 글꼴 때문에 다시 읽지는 않는다
        if first || !key.0.is_subset(&self.font_key.0) || !key.1.is_subset(&self.font_key.1) {
            let mut set = FontSet::load(&bytes, &self.fonts, &self.installed);
            for (name, data) in &mut set.owned {
                use std::hash::{Hash, Hasher};
                let mut h = std::hash::DefaultHasher::new();
                data.hash(&mut h);
                let id = (name.clone(), h.finish());
                let new = std::mem::take(data);
                *data = self.kept.entry(id).or_insert_with(|| oxml_layout::openduru_keep_font(new)).clone();
            }
            self.set = set;
            self.font_key = key;
            rdocx_layout::openduru_keep_engine(false);
            rdocx_layout::openduru_keep_engine(true);
        }
        let refs = self.set.refs();
        let work = catch_unwind(AssertUnwindSafe(|| {
            let doc = rdocx::Document::from_bytes(&bytes).map_err(|e| format!("DOCX를 열지 못함: {e}"))?;
            doc.layout_with_fonts_and_bundled_fallback(&refs).map_err(|e| format!("쪽 배치 실패: {e}"))
        }));
        let layout = work.unwrap_or_else(|_| {
            rdocx_layout::openduru_keep_engine(false);
            rdocx_layout::openduru_keep_engine(true);
            Err("쪽을 나누다 멈춤".into())
        })?;
        let faces: Vec<u64> = layout.layout.fonts.iter().map(|f| {
            use std::hash::{Hash, Hasher};
            let mut h = std::hash::DefaultHasher::new();
            (&f.family, f.data.len(), &f.data[..f.data.len().min(4096)], f.bold, f.italic, f.synthetic_bold, f.face_index, format!("{:?}", f.variations)).hash(&mut h);
            h.finish()
        }).collect();
        let old = self.layout.as_ref().map(|l| l.layout.pages.as_slice()).unwrap_or_default();
        self.vers = layout.layout.pages.iter().enumerate().map(|(i, p)| match old.get(i) {
            Some(o) if geometry::same_look(o, p, (&self.faces, &faces)) => self.vers[i],
            _ => { self.count += 1; self.count }
        }).collect();
        self.faces = faces;
        self.layout = Some(layout);
        self.raw.borrow_mut().clear();
        Ok(())
    }

    fn pages(&self) -> &[Arc<PageFrame>] {
        self.layout.as_ref().map(|l| l.layout.pages.as_slice()).unwrap_or_default()
    }

    fn pdf(&self, pages: impl Iterator<Item = usize>, whole: bool) -> Res<Vec<u8>> {
        let l = &self.layout.as_ref().ok_or("배치한 쪽이 없음")?.layout;
        let mut one = l.clone();
        one.pages = pages.filter_map(|i| l.pages.get(i)).map(|p| Arc::new(geometry::without_marks(p))).collect();
        if !whole {
            one.outlines.clear();
            one.structure = None;
        }
        catch_unwind(AssertUnwindSafe(|| oxml_pdf::render_to_pdf_checked(&one))).map_err(|_| "쪽을 그리다 멈춤".to_string())?.map_err(|e| format!("PDF 만들기 실패: {e}"))
    }

    // ---------------- 글자 자리 ----------------

    fn part_of(&self, para: u32) -> Res<(usize, usize)> {
        let k = *self.stories.get((para / STEP) as usize).ok_or("없는 문단이에요.")?;
        Ok((k, (para % STEP) as usize))
    }
    fn story(&self, para: u32) -> Res<(Story<'_>, usize)> {
        let (k, n) = self.part_of(para)?;
        Ok((Story::read(self.pack.text(k).ok_or("글을 읽지 못했어요.")?)?, n))
    }
    fn mark(&self, node: u32) -> Option<(u32, &str)> {
        let (mark, text) = self.layout.as_ref()?.openduru_paragraph(SourceNodeId::new(node)?)?;
        Some((mark?, text))
    }
    fn raw(&self, page: usize) -> Rc<(Vec<RawLine>, Vec<RawCell>)> {
        self.raw.borrow_mut().entry(page).or_insert_with(|| Rc::new(self.pages().get(page).map_or((vec![], vec![]), |p| geometry::raw_lines(p)))).clone()
    }

    /// 여러 쪽의 표 칸 자리: [문단, 밖으로 나간 수, x, y, w, h, 표, 줄, 칸, 줄 수, 칸 수, 표의 줄 수, 표의 칸 수]
    fn cells(&self, pages: &[usize]) -> Vec<Vec<Value>> {
        let found: Vec<_> = pages.iter().map(|p| geometry::cells(&self.raw(*p))).collect();
        let mut out: Vec<Vec<Value>> = vec![vec![]; pages.len()];
        for (i, part) in self.stories.iter().enumerate() {
            let here: Vec<(usize, u32, usize, [f64; 4])> = found.iter().enumerate().flat_map(|(k, l)| l.iter().map(move |c| (k, c))).filter_map(|(k, c)| {
                let para = self.mark(c.0)?.0;
                (para / STEP == i as u32).then_some((k, para, c.1, c.2))
            }).collect();
            if here.is_empty() { continue }
            let Some(s) = self.pack.text(*part).and_then(|x| Story::read(x).ok()) else { continue };
            let mut spots = cells::Spots::new();
            for (k, para, level, rect) in here {
                let Some(spot) = spots.find(&s, (para % STEP) as usize, level) else { continue };
                let mut row = vec![json!(para), json!(level)];
                row.extend(rect.iter().map(|v| json!((v * 100.0).round() / 100.0)));
                row.push(json!(format!("{i}:{}", spot[0])));
                row.extend(spot.as_array().into_iter().flatten().skip(1).cloned());
                out[k].push(json!(row));
            }
        }
        out
    }

    /// 쪽에 띄운 그림들: [문단, 글자, x, y, w, h, 두는 방법]. 원본의 그림과 그린 그림을 크기와 내용으로 짝짓는다.
    fn floats(&self, page: usize, lines: &[Line]) -> Vec<Value> {
        let Some(frame) = self.pages().get(page) else { return vec![] };
        let mut drawn = geometry::images(frame);
        if drawn.is_empty() { return vec![] }
        // 글자처럼 놓인 그림은 이미 줄이 안다
        for o in lines.iter().flat_map(|l| &l.objects) {
            if let Some(i) = drawn.iter().position(|d| (d.0[0] - o.1).abs() < 1.0 && (d.0[2] - o.3).abs() < 1.0 && (d.0[3] - o.4).abs() < 1.0) { drawn.remove(i); }
        }
        let paras: BTreeSet<u32> = self.raw(page).0.iter().filter_map(RawLine::node).filter_map(|n| self.mark(n).map(|m| m.0)).collect();
        let mut out = vec![];
        for (i, part) in self.stories.iter().enumerate() {
            let here: Vec<u32> = paras.iter().copied().filter(|p| p / STEP == i as u32).collect();
            let Some(xml) = self.pack.text(*part).filter(|x| !here.is_empty() && x.contains("<wp:anchor")) else { continue };
            let Ok(s) = Story::read(xml) else { continue };
            for para in here {
                let Ok(p) = s.para((para % STEP) as usize) else { continue };
                let top = lines.iter().find(|l| l.para == para).map_or(0.0, |l| l.top());
                for (at, u) in p.units.iter().enumerate().filter(|(_, u)| u.kind == Kind::Object && u.atom.is_none()) {
                    let inner = &xml[u.range.clone()];
                    if !inner.starts_with("<w:drawing") || !inner.contains("<wp:anchor") || inner.matches("<pic:pic").count() != 1 { continue }
                    let size = |a: &str| inner.split_once("<wp:extent").and_then(|x| attr(&format!("<a{}", x.1.split('>').next()?), a)?.parse::<f64>().ok()).unwrap_or(0.0) / 12700.0;
                    let (w, h) = if object::lies(inner) { (size("cy"), size("cx")) } else { (size("cx"), size("cy")) };
                    let media = inner.split_once("r:embed=\"").and_then(|x| x.1.split('"').next()).and_then(|r| self.pack.target(*part, r)).and_then(|n| self.pack.find(&n)).map(|k| oxml_layout::MediaId::from_bytes(&self.pack.parts[k].data).0);
                    let score = |d: &([f64; 4], u64)| (if Some(d.1) == media { 0.0 } else { 1e5 }) + (d.0[1] - top).abs();
                    let hit = drawn.iter().enumerate().filter(|(_, d)| (d.0[2] - w).abs() < 1.0 && (d.0[3] - h).abs() < 1.0).min_by(|a, b| score(a.1).total_cmp(&score(b.1))).map(|x| x.0);
                    let Some(k) = hit else { continue };
                    let [x, y, w, h] = drawn.remove(k).0.map(|v| (v * 100.0).round() / 100.0);
                    out.push(json!([para, at, x, y, w, h, crate::edit::object::wrap_of(inner)]));
                }
            }
        }
        out
    }

    /// 여러 쪽의 줄 자리
    fn lines(&self, pages: &[usize]) -> Vec<Vec<Line>> {
        let raws: Vec<_> = pages.iter().map(|p| self.raw(*p)).collect();
        let nodes: BTreeSet<u32> = raws.iter().flat_map(|r| r.0.iter().filter_map(RawLine::node)).collect();
        let mut found: HashMap<u32, Rc<ParaUnits>> = HashMap::new();
        for (i, part) in self.stories.iter().enumerate() {
            let here: Vec<(u32, u32, &str)> = nodes.iter().filter_map(|n| self.mark(*n).map(|m| (*n, m.0, m.1))).filter(|m| m.1 / STEP == i as u32).collect();
            if here.is_empty() { continue }
            let Some(s) = self.pack.text(*part).and_then(|x| Story::read(x).ok()) else { continue };
            for (node, para, text) in here {
                let Ok(p) = s.para((para % STEP) as usize) else { continue };
                let heights = p.units.iter().enumerate().filter(|(_, u)| u.kind == Kind::Object).filter_map(|(k, u)| {
                    let t = &s.tree;
                    let ext = t.child(u.holder, "wp:inline").and_then(|i| t.child(i, "wp:extent"))?;
                    Some((k, t.attr(ext, if object::lies(t.outer(u.holder)) { "cx" } else { "cy" })?.parse::<f64>().ok()? / 12700.0))
                }).collect();
                found.insert(node, Rc::new(ParaUnits::new(para, p.units, text, heights)));
            }
        }
        raws.iter().map(|r| geometry::lines(&r.0, &|n| found.get(&n).cloned())).collect()
    }

    /// 자리가 놓인 쪽
    fn page_of(&self, p: Pos) -> Option<usize> {
        let nodes: HashSet<u32> = (1..).map_while(|n| self.layout.as_ref()?.source_node(SourceNodeId::new(n)?).map(|_| n)).filter(|n| self.mark(*n).is_some_and(|m| m.0 == p.0)).collect();
        let pages: Vec<usize> = (0..self.pages().len()).filter(|i| self.raw(*i).0.iter().any(|l| l.node().is_some_and(|n| nodes.contains(&n)))).collect();
        if pages.len() < 2 { return pages.first().copied() }
        let lines = self.lines(&pages);
        let hit = lines.iter().position(|l| l.iter().any(|l| l.para == p.0 && l.start <= p.1 && p.1 < l.end().max(l.start + 1)));
        hit.or_else(|| lines.iter().rposition(|l| l.iter().any(|l| l.para == p.0 && l.start <= p.1))).map(|k| pages[k])
    }

    /// 쪽에 그려진 문단들(번호 차례)
    fn drawn(&self) -> BTreeSet<u32> {
        (1..).map_while(|n| self.layout.as_ref()?.source_node(SourceNodeId::new(n)?).map(|_| n)).filter_map(|n| self.mark(n).map(|m| m.0)).collect()
    }

    // ---------------- 고치기 ----------------

    fn set(&mut self, part: usize, xml: String, out: &mut Vec<Change>) {
        out.extend(self.pack.set(part, xml));
    }

    fn delete(&mut self, a: Pos, b: Pos, out: &mut Vec<Change>) -> Res<Pos> {
        let (a, b) = (a.min(b), a.max(b));
        if a == b { return Ok(a) }
        let ((k, n1), (k2, n2)) = (self.part_of(a.0)?, self.part_of(b.0)?);
        if k != k2 { return Err("본문과 머리말을 함께 고를 수는 없어요.".into()) }
        let (xml, at) = ops::delete(self.pack.text(k).unwrap_or(""), (n1, a.1), (n2, b.1))?;
        self.set(k, xml, out);
        Ok((a.0 - n1 as u32 + at.0 as u32, at.1))
    }

    /// 자르는 창에 보일 그림의 지금 모습과, 자르기 전 그림 파일(보이는 대로 돌린 것)
    fn picture_look(&self, p: Pos) -> Res<(Value, Vec<u8>)> {
        let fail = "이 그림은 돌리거나 자를 수 없습니다.";
        let (s, n) = self.story(p.0)?;
        let para = s.para(n)?;
        let u = para.units.get(p.1).filter(|u| u.kind == Kind::Object && u.atom.is_none()).ok_or(fail)?;
        let xml = &s.tree.xml[u.range.clone()];
        let media = self.can_look(self.part_of(p.0)?.0, xml)?;
        let look = object::look_of(xml).ok_or(fail)?;
        let turn = look["turn"].as_u64().unwrap_or(0) as u8 | if look["flipH"] == true { 4 } else { 0 } | if look["flipV"] == true { 8 } else { 0 };
        let image = crate::crop::turned_file(&self.pack.parts[media].data, turn).ok_or(fail)?;
        Ok((look, image))
    }

    /// 이 그림을 돌리거나 자른 모습으로 그릴 수 있는가 → 그림 파일
    fn can_look(&self, part: usize, drawing: &str) -> Res<usize> {
        let fail = "이 그림은 돌리거나 자를 수 없습니다.";
        let name = &self.pack.parts[part].name;
        if !["word/document", "word/header", "word/footer"].iter().any(|n| name.starts_with(n)) { return Err(fail.into()) }
        let id = drawing.split_once("r:embed=\"").and_then(|x| x.1.split('"').next()).ok_or(fail)?;
        let media = self.pack.target(part, id).and_then(|n| self.pack.find(&n)).ok_or(fail)?;
        if crate::crop::can_draw(&self.pack.parts[media].data) { Ok(media) } else { Err(fail.into()) }
    }

    fn command(&mut self, c: &Value, extra: &[u8], sel: &mut (Pos, Pos), out: &mut Vec<Change>) -> Res<()> {
        let what = c["t"].as_str().unwrap_or("");
        // 조합하던 글자 n개를 새 글자로 바꾼다. 모양은 그 글자를 따른다
        if let ("insert", Some(n)) = (what, c["n"].as_u64()) {
            let at = sel.0.max(sel.1);
            *sel = ((at.0, at.1.saturating_sub(n as usize)), at);
            if c["text"] == "" { return self.command(&json!({ "t": "delete" }), extra, sel, out) }
        }
        let (a, b) = (sel.0.min(sel.1), sel.0.max(sel.1));
        // 글이나 개체를 넣으면 고른 글은 지워진다
        if matches!(what, "insert" | "split" | "delete" | "table" | "image" | "note" | "field" | "paste") && a != b {
            // 바꿔 치는 글은 지운 글의 첫 글자 모양을 따른다
            if what == "insert" && c["props"].is_null() && a.0 == b.0 {
                let (k, n) = self.part_of(a.0)?;
                let text = c["text"].as_str().unwrap_or("");
                if !text.is_empty() && !text.contains(['\n', '\r']) {
                    let (xml, done) = ops::replace(self.pack.text(k).unwrap_or(""), &[(n, a.1, b.1)], text)?;
                    if done == 1 {
                        self.set(k, xml, out);
                        let end = (a.0, a.1 + text.chars().filter(|c| *c as u32 >= 0x20 || matches!(c, '\t' | '\u{b}' | '\u{c}')).count());
                        *sel = (end, end);
                        return Ok(());
                    }
                }
            }
            let at = self.delete(a, b, out)?;
            *sel = (at, at);
            if what == "delete" { return Ok(()) }
            return self.command(c, extra, sel, out);
        }
        let (k, n) = self.part_of(a.0)?;
        let base = a.0 - n as u32;
        let last = self.part_of(b.0)?;
        let xml = self.pack.text(k).unwrap_or("").to_string();
        let mut go = |p: Pos| *sel = (p, p);
        // 바이트 자리 뒤의 첫 문단
        let near = |xml: &str, at: usize| -> Res<Pos> { Ok((base + Story::read(xml)?.first_after(at) as u32, 0)) };
        match what {
            "sel" => { let from = pos(&c["from"]).ok_or("없는 자리예요.")?; *sel = (from, pos(&c["to"]).unwrap_or(from)) }
            "delete" => {}
            "insert" => {
                let text = c["text"].as_str().unwrap_or("");
                if text.is_empty() { return Ok(()) }
                let rpr = if c["props"].is_object() {
                    let s = Story::read(&xml)?;
                    let now = s.rpr_at(&s.para(n)?, a.1);
                    Some(ops::with_props(&now, "w:rPr", ops::RPR, &char_sets(&c["props"], &now)))
                } else { None };
                let (new, at) = ops::insert_text(&xml, n, a.1, text, rpr.as_deref())?;
                self.set(k, new, out);
                go((base + at.0 as u32, at.1));
            }
            "split" => {
                let s = Story::read(&xml)?;
                let p = s.para(n)?;
                let ppr = s.ppr_of(&p);
                let now = self.styles.paras(ppr);
                if p.units.is_empty() && !now["list"].is_null() { // 번호만 있는 빈 문단에서 Enter: 번호를 뗀다
                    self.set(k, self.unlisted(&xml, n)?, out);
                    return Ok(());
                }
                let next = if a.1 >= p.units.len() && !p.units.is_empty() { now["style"].as_str().and_then(|s| self.styles.after(s)) } else { None };
                let new = ops::split(&xml, n, a.1, next.as_deref())?;
                let s = Story::read(&new)?;
                let end = s.tree.nodes[s.paras[n]].end;
                let at = near(&new, end)?;
                self.set(k, new, out);
                go(at);
            }
            "erase" => {
                if a != b { let at = self.delete(a, b, out)?; *sel = (at, at); return Ok(()) }
                let s = Story::read(&xml)?;
                let p = s.para(n)?;
                let back = c["dir"].as_i64().unwrap_or(-1) < 0;
                let len = p.units.len();
                let (from, to) = if back && a.1 > 0 {
                    ((a.0, if c["word"] == true { word(&p, a.1, true) } else { a.1 - 1 }), a)
                } else if !back && a.1 < len {
                    (a, (a.0, if c["word"] == true { word(&p, a.1, false) } else { a.1 + 1 }))
                } else {
                    if back && !self.styles.paras(s.ppr_of(&p))["list"].is_null() {
                        self.set(k, self.unlisted(&xml, n)?, out);
                        return Ok(());
                    }
                    let Some(m) = s.beside(n, back) else { return Ok(()) };
                    let other = s.para(m)?.units.len();
                    if back { ((base + m as u32, other), a) } else { (a, (base + m as u32, 0)) }
                };
                if from.0 == to.0 {
                    if let Some(l) = p.units[from.1..to.1].iter().find_map(|u| u.atom) { return Err(p.atoms[l].lock.why().into()) }
                }
                let at = self.delete(from, to, out)?;
                *sel = (at, at);
            }
            "char" => {
                if a == b { return Ok(()) }
                if last.0 != k { return Err("본문과 머리말을 함께 고칠 수는 없어요.".into()) }
                let props = &c["props"];
                self.set(k, ops::format_runs(&xml, (n, a.1), (last.1, b.1), &|old| char_sets(props, old))?, out);
            }
            "para" | "level" => {
                if last.0 != k { return Err("본문과 머리말을 함께 고칠 수는 없어요.".into()) }
                let styles = &self.styles;
                let props = &c["props"];
                let step = c["d"].as_i64().unwrap_or(0);
                let sets = |old: &str| if what == "para" { para_sets(props, old) } else {
                    let l = &styles.paras(old)["list"];
                    if l.is_null() { vec![] } else { para_sets(&json!({ "list": { "id": l["id"], "level": l["level"].as_i64().unwrap_or(0) + step } }), old) }
                };
                self.set(k, ops::format_paras(&xml, n, last.1, &sets)?, out);
            }
            "list" => {
                let id = match c["kind"].as_str() { Some("bullet") => Some(self.numbering(true, out)?), Some("number") => Some(self.numbering(false, out)?), _ => None };
                self.set(k, ops::format_paras(&xml, n, last.1, &|old| match id {
                    Some(id) => para_sets(&json!({ "list": { "id": id, "level": 0 } }), old),
                    None => vec![("w:numPr", Some("<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"0\"/></w:numPr>".into()))],
                })?, out);
            }
            "table" => {
                let (rows, cols) = (c["rows"].as_u64().unwrap_or(2).clamp(1, 200) as usize, c["cols"].as_u64().unwrap_or(2).clamp(1, 50) as usize);
                let width = self.room(&xml, n);
                let (new, m) = ops::insert_block(&xml, n, a.1, &table::new_table(rows, cols, width))?;
                self.set(k, new, out);
                go((base + m as u32, 0));
            }
            "row" | "col" | "rowdel" | "coldel" | "tabledel" => {
                let on = c["after"] != false;
                let (new, at) = match what {
                    "row" => table::add_row(&xml, if on { last.1 } else { n }, on)?,
                    "col" => table::add_col(&xml, if on { last.1 } else { n }, on)?,
                    "rowdel" => table::delete_rows(&xml, n, last.1)?,
                    "coldel" => table::delete_cols(&xml, n, last.1)?,
                    _ => table::delete_table(&xml, n)?,
                };
                let at = near(&new, at.saturating_sub(1))?;
                self.set(k, new, out);
                go(at);
            }
            "merge" | "cellsplit" => {
                let (new, at) = if what == "merge" { cells::merge(&xml, n, last.1)? } else { cells::split(&xml, n, c["rows"].as_u64().unwrap_or(1) as usize, c["cols"].as_u64().unwrap_or(1) as usize)? };
                let at = if what == "merge" { near(&new, at - 1)? } else { a };
                self.set(k, new, out);
                go(at);
            }
            // 고른 칸은 그대로 둔다
            "dress" | "evencols" | "evenrows" => {
                let new = match what {
                    "dress" => cells::dress(&xml, n, last.1, &c["props"])?,
                    "evencols" => cells::even_cols(&xml, n, last.1, &c["edges"])?,
                    _ => cells::even_rows(&xml, n, last.1, twip(&c["h"]))?,
                };
                self.set(k, new, out);
            }
            "fill" => {
                let rows: Vec<Vec<String>> = c["rows"].as_array().into_iter().flatten().map(|r| r.as_array().into_iter().flatten().map(|x| x.as_str().unwrap_or("").to_string()).collect()).collect();
                let (new, _) = cells::fill(&xml, n, &rows)?;
                self.set(k, new, out);
                *sel = (a, a);
            }
            "page" => {
                self.page_set(a, c, out)?;
                // 표 앞에서 구역을 나누면 빈 문단이 하나 든다
                let more = Story::read(self.pack.text(k).unwrap_or(""))?.paras.len() - Story::read(&xml)?.paras.len();
                if more > 0 { *sel = ((sel.0.0 + more as u32, sel.0.1), (sel.1.0 + more as u32, sel.1.1)) }
            }
            "header" | "footer" => { let p = if c["remove"] == true { self.header_remove(what == "footer", out)? } else { self.header(a, what == "footer", out)? }; go(p) }
            "note" => { let p = self.note(a, c["end"] == true, out)?; go(p) }
            "field" => { let p = self.field(a, c["kind"].as_str().unwrap_or(""), out)?; go(p) }
            "paste" => { let p = self.paste(a, extra, out)?; go(p) }
            // 그림을 옮긴 뒤에도 고른 채로 둔다
            "place" => { let p = self.picture_place(a, c, out)?; *sel = (p, (p.0, p.1 + 1)) }
            // 표의 선 끌기: at은 그 표에 든 문단, up은 표 안의 표에서 밖으로 나간 수
            "colline" | "rowline" => {
                let at = c["at"].as_u64().ok_or("없는 자리예요.")? as u32;
                let (k, n) = self.part_of(at)?;
                let xml = self.pack.text(k).unwrap_or("");
                let (up, line) = (c["up"].as_u64().unwrap_or(0) as usize, c["line"].as_u64().unwrap_or(0) as usize);
                let new = if what == "colline" { cells::move_line(xml, n, up, line, twip(&c["d"]), &c["edges"])? } else { cells::row_height(xml, n, up, line, twip(&c["h"]))? };
                self.set(k, new, out);
            }
            "cell" => {
                let s = Story::read(&xml)?;
                let back = c["back"] == true;
                match table::next_cell(&s, n, back)? {
                    Some(m) => go((base + m as u32, 0)),
                    None if back => {}
                    None => { // 마지막 칸에서는 줄을 더하고 그 첫 칸으로
                        self.command(&json!({ "t": "row" }), extra, sel, out)?;
                        let (s, n) = self.story(sel.0.0)?;
                        let row = s.tree.up(s.paras[n], "w:tr").map_or(0, |r| s.tree.nodes[r].start);
                        let at = (base + s.first_after(row) as u32, 0);
                        *sel = (at, at);
                    }
                }
            }
            "image" => {
                let new = self.picture(&xml, k, n, a.1, c, extra, out)?;
                self.set(k, new, out);
                go((a.0, a.1 + 1));
            }
            "size" => {
                let s = Story::read(&xml)?;
                let p = s.para(n)?;
                let u = p.units.get(a.1).filter(|u| u.kind == Kind::Object && u.atom.is_none()).ok_or("그림을 먼저 골라 주세요.")?;
                let new = object::resize(&s.tree.xml[u.range.clone()], c["w"].as_f64().unwrap_or(0.0), c["h"].as_f64().unwrap_or(0.0)).ok_or("이 그림의 크기는 아직 바꿀 수 없어요.")?;
                let new = ops::apply(&xml, 0..xml.len(), vec![(u.range.clone(), new)]);
                self.set(k, new, out);
            }
            "look" => {
                let s = Story::read(&xml)?;
                let p = s.para(n)?;
                let u = p.units.get(a.1).filter(|u| u.kind == Kind::Object && u.atom.is_none()).ok_or("그림을 먼저 골라 주세요.")?;
                let old = &s.tree.xml[u.range.clone()];
                self.can_look(k, old)?;
                let new = object::look(old, c).ok_or("이 그림은 돌리거나 자를 수 없습니다.")?;
                self.set(k, ops::apply(&xml, 0..xml.len(), vec![(u.range.clone(), new)]), out);
                *sel = (a, (a.0, a.1 + 1));
            }
            "style" => {
                let made = c["id"].is_null();
                let id = self.style(a, c, out)?;
                if made { self.command(&json!({ "t": "para", "props": { "style": id } }), extra, sel, out)? }
            }
            "replace" => {
                let mut by: HashMap<usize, Vec<(usize, usize, usize)>> = HashMap::new();
                for x in c["list"].as_array().into_iter().flatten() {
                    let (Some(p), Some(e)) = (pos(x), x[2].as_u64()) else { continue };
                    let (k, n) = self.part_of(p.0)?;
                    by.entry(k).or_default().push((n, p.1, e as usize));
                }
                for (k, list) in by {
                    let (new, _) = ops::replace(self.pack.text(k).unwrap_or(""), &list, c["text"].as_str().unwrap_or(""))?;
                    self.set(k, new, out);
                }
            }
            _ => return Err(format!("모르는 명령: {what}")),
        }
        Ok(())
    }

    fn unlisted(&self, xml: &str, n: usize) -> Res<String> {
        let direct = |old: &str| Tree::parse(old).is_some_and(|t| !t.nodes.is_empty() && t.child(0, "w:numPr").is_some());
        let x = ops::format_paras(xml, n, n, &|old| if direct(old) { vec![("w:numPr", None)] } else { vec![] })?;
        let s = Story::read(&x)?;
        let still = !self.styles.paras(s.ppr_of(&s.para(n)?))["list"].is_null();
        if !still { return Ok(x) }
        ops::format_paras(&x, n, n, &|_| vec![("w:numPr", Some("<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"0\"/></w:numPr>".into()))])
    }

    /// 문단이 놓인 자리의 폭(twip): 칸이면 칸 폭, 본문이면 구역의 글 폭
    fn room(&self, xml: &str, n: usize) -> i64 {
        let find = || -> Option<i64> {
            let s = Story::read(xml).ok()?;
            let t = &s.tree;
            let id = *s.paras.get(n)?;
            let num = |k: usize, a: &str| t.attr(k, a).and_then(|v| v.parse::<i64>().ok());
            if let Some(tc) = t.up(id, "w:tc") {
                return t.child(tc, "w:tcPr").and_then(|p| t.child(p, "w:tcW")).filter(|w| t.attr(*w, "w:type").as_deref() == Some("dxa")).and_then(|w| num(w, "w:w")).map(|w| w - 230);
            }
            let sect = t.named("w:sectPr").find(|k| *k > id)?;
            let (size, margin) = (t.child(sect, "w:pgSz")?, t.child(sect, "w:pgMar")?);
            let wide = num(size, "w:w")? - num(margin, "w:left")? - num(margin, "w:right")?;
            let cols = t.child(sect, "w:cols").and_then(|c| Some((num(c, "w:num")?, num(c, "w:space").unwrap_or(720)))).filter(|c| c.0 > 1);
            Some(cols.map_or(wide, |c| (wide - c.1 * (c.0 - 1)) / c.0))
        };
        find().filter(|w| *w > 400).unwrap_or(9000)
    }

    /// 번호 모양이 든 부분. 없으면 만든다
    fn numbering_part(&mut self, out: &mut Vec<Change>) -> Res<usize> {
        let fail = "이 문서에는 목록을 넣을 수 없어요.";
        const NAME: &str = "word/numbering.xml";
        let kept = self.pack.kept();
        let have = self.pack.find(NAME);
        if let Some(k) = have.filter(|k| kept[*k]) { return self.opened(k, out) }
        // 되돌려서 끊긴 것이 있으면 다시 잇는다
        let k = have.unwrap_or_else(|| self.pack.add(NAME, b"<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:numbering xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"></w:numbering>".to_vec()));
        let (main, _) = self.body()?;
        self.pack.relate(main, "numbering", "numbering.xml", out).ok_or(fail)?;
        self.pack.declare(NAME, "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml", true, out).ok_or(fail)?;
        self.opened(k, out)
    }

    /// 비어서 스스로 닫힌 부분(`<w:numbering/>`)을 연다
    fn opened(&mut self, k: usize, out: &mut Vec<Change>) -> Res<usize> {
        let xml = self.pack.text(k).unwrap_or("");
        let new = Tree::parse(xml).filter(|t| !t.nodes.is_empty() && t.is_empty_tag(0)).and_then(|_| crate::edit::package::put_inside(xml, ""));
        if let Some(new) = new { self.set(k, new, out) }
        Ok(k)
    }

    /// 글머리표·번호 목록. 새 번호는 1부터 센다. → 목록 번호
    fn numbering(&mut self, bullet: bool, out: &mut Vec<Change>) -> Res<i64> {
        let fail = "이 문서에는 목록을 넣을 수 없어요.";
        let k = self.numbering_part(out)?;
        let xml = self.pack.text(k).ok_or(fail)?.to_string();
        let t = Tree::parse(&xml).filter(|t| !t.nodes.is_empty()).ok_or(fail)?;
        let nsid = if bullet { "0D0D0001" } else { "0D0D0002" };
        let ours = t.named("w:nsid").find(|i| t.attr(*i, "w:val").as_deref() == Some(nsid)).and_then(|i| t.nodes[i].parent).and_then(|a| t.attr(a, "w:abstractNumId"));
        let ids = |tag: &str, a: &str| (0..t.nodes.len()).filter(|i| t.name(*i) == tag).filter_map(|i| t.attr(i, a)?.parse::<i64>().ok()).max().unwrap_or(0);
        let new = ids("w:num", "w:numId") + 1;
        if bullet {
            // 글머리표는 하나를 함께 쓴다
            let had = ours.as_ref().and_then(|a| t.named("w:num").find(|i| t.child(*i, "w:abstractNumId").and_then(|c| t.attr(c, "w:val")).as_ref() == Some(a))).and_then(|i| t.attr(i, "w:numId")?.parse().ok());
            if let Some(id) = had { return Ok(id) }
        }
        let mut edits = vec![];
        let abs = ours.unwrap_or_else(|| {
            let id = ids("w:abstractNum", "w:abstractNumId") + 1;
            let levels: String = (0..9).map(|l| {
                let (fmt, text) = if bullet { ("bullet", ["•", "–", "▪"][l % 3].to_string()) } else { ([("decimal"), ("ganada"), ("lowerLetter")][l % 3], format!("%{}{}", l + 1, if l < 3 { "." } else { ")" })) };
                format!("<w:lvl w:ilvl=\"{l}\"><w:start w:val=\"1\"/><w:numFmt w:val=\"{fmt}\"/><w:lvlText w:val=\"{text}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\" w:hanging=\"400\"/></w:pPr></w:lvl>", 400 * (l + 1))
            }).collect();
            let at = t.named("w:num").next().map_or(t.nodes[0].close, |i| t.nodes[i].start);
            edits.push((at..at, format!("<w:abstractNum w:abstractNumId=\"{id}\"><w:nsid w:val=\"{nsid}\"/><w:multiLevelType w:val=\"hybridMultilevel\"/>{levels}</w:abstractNum>")));
            id.to_string()
        });
        let start = if bullet { "" } else { "<w:lvlOverride w:ilvl=\"0\"><w:startOverride w:val=\"1\"/></w:lvlOverride>" };
        let at = t.named("w:numIdMacAtCleanup").next().map_or(t.nodes[0].close, |i| t.nodes[i].start);
        edits.push((at..at, format!("<w:num w:numId=\"{new}\"><w:abstractNumId w:val=\"{abs}\"/>{start}</w:num>")));
        let xml = ops::apply(&xml, 0..xml.len(), edits);
        self.set(k, xml, out);
        Ok(new)
    }

    fn picture(&mut self, xml: &str, part: usize, n: usize, o: usize, c: &Value, data: &[u8], out: &mut Vec<Change>) -> Res<String> {
        let ext = match data { d if d.starts_with(b"\x89PNG") => "png", d if d.starts_with(&[0xFF, 0xD8]) => "jpeg", d if d.starts_with(b"GIF8") => "gif", _ => return Err("PNG·JPG·GIF 그림만 넣을 수 있어요.".into()) };
        let fail = "그림을 넣지 못했어요.";
        let file = (1..).map(|i| format!("openduru{i}.{ext}")).find(|f| self.pack.find(&format!("word/media/{f}")).is_none()).ok_or(fail)?;
        self.pack.add(&format!("word/media/{file}"), data.to_vec());
        self.pack.declare(ext, &format!("image/{ext}"), false, out).ok_or(fail)?;
        let rid = self.pack.relate(part, "image", &format!("media/{file}"), out).ok_or(fail)?;
        let (mut w, mut h) = (c["w"].as_f64().unwrap_or(100.0).max(1.0), c["h"].as_f64().unwrap_or(100.0).max(1.0));
        let room = self.room(xml, n) as f64 / 20.0;
        if w > room { h *= room / w; w = room }
        let (cx, cy) = ((w * 12700.0).round() as i64, (h * 12700.0).round() as i64);
        let id = self.last_drawing() + 1;
        let drawing = format!("<w:drawing><wp:inline xmlns:wp=\"http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing\" distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:docPr id=\"{id}\" name=\"그림 {id}\"/><a:graphic xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:graphicData uri=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:pic xmlns:pic=\"http://schemas.openxmlformats.org/drawingml/2006/picture\"><pic:nvPicPr><pic:cNvPr id=\"{id}\" name=\"{file}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" r:embed=\"{rid}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>");
        // 글자 하나를 넣은 뒤 그 글자를 그림으로 바꾼다
        let holder = ops::insert(xml, n, o, "\t", None)?;
        let s = Story::read(&holder)?;
        let p = s.para(n)?;
        let u = p.units.get(o).filter(|u| u.kind == Kind::Tab).ok_or(fail)?;
        Ok(ops::apply(&holder, 0..holder.len(), vec![(u.range.clone(), drawing)]))
    }

    /// 명령들을 한 번에 하고 다시 배치한다. 하나라도 안 되면 모두 되돌린다.
    fn edit(&mut self, q: &Value, extra: &[u8]) -> Res<(Pos, Pos)> {
        if let Some(why) = &self.locked { return Err(why.clone()) }
        let from = pos(&q["from"]).ok_or("커서 자리가 없어요.")?;
        let mut sel = (from, pos(&q["to"]).unwrap_or(from));
        let before = sel;
        let mut changes = vec![];
        let mut work = Ok(());
        for c in q["cmds"].as_array().into_iter().flatten() {
            work = catch_unwind(AssertUnwindSafe(|| self.command(c, extra, &mut sel, &mut changes))).unwrap_or(Err("이 자리는 고칠 수 없어요.".into()));
            if work.is_err() { break }
        }
        if work.is_ok() && !changes.is_empty() && q["quiet"] != true {
            work = self.lay_out().map_err(|e| { eprintln!("{e}"); "워드 엔진이 고친 모습을 그리지 못해서 되돌렸어요.".into() });
        }
        if let Err(e) = work {
            for c in changes.iter().rev() { self.pack.replay(c, false) }
            self.styles_if(&changes);
            return Err(e);
        }
        if !changes.is_empty() {
            let group = q["group"].as_str().unwrap_or("").to_string();
            self.redo.clear();
            match self.undo.last_mut() {
                Some(u) if !group.is_empty() && u.group == group => { u.changes.extend(changes); u.after = sel }
                _ => self.undo.push(Undo { changes, before, after: sel, group }),
            }
            if self.undo.len() > 500 { self.undo.remove(0); }
        }
        Ok(sel)
    }

    fn step(&mut self, back: bool) -> Res<(Pos, Pos)> {
        let u = if back { self.undo.pop() } else { self.redo.pop() }.ok_or(if back { "되돌릴 것이 없어요." } else { "다시 할 것이 없어요." })?;
        if back { for c in u.changes.iter().rev() { self.pack.replay(c, false) } } else { for c in &u.changes { self.pack.replay(c, true) } }
        let sel = if back { u.before } else { u.after };
        self.styles_if(&u.changes);
        let u = Undo { group: String::new(), ..u };
        if back { self.redo.push(u) } else { self.undo.push(u) }
        self.lay_out()?;
        Ok(sel)
    }

    // ---------------- 답 ----------------

    /// 커서 자리의 모양과, 여기서 할 수 없는 까닭
    fn state(&self, from: Pos, to: Pos) -> Res<Value> {
        let a = from.min(to);
        let (s, n) = self.story(a.0)?;
        let p = s.para(n)?;
        let o = a.1.min(p.units.len());
        let ppr = s.ppr_of(&p);
        // 고른 글은 첫 글자, 커서만 있으면 바로 앞 글자의 모양
        let unit = if from == to { o.checked_sub(1).map_or(p.units.first(), |i| p.units.get(i)) } else { p.units.get(o).or(p.units.last()) };
        let rpr = unit.and_then(|u| u.run).map_or_else(|| s.rpr_at(&p, o), |r| s.tree.child(r, "w:rPr").map_or(String::new(), |k| s.tree.outer(k).into()));
        let korean = unit.is_none_or(|u| u.ch as u32 >= 0x1100);
        let lock = unit.and_then(|u| u.atom).or_else(|| p.units.get(o).and_then(|u| u.atom)).or((!p.atoms.is_empty() && p.units.is_empty()).then_some(0)).map(|k| p.atoms[k].lock);
        Ok(json!({
            "char": self.styles.chars(&rpr, ppr, korean), "para": self.styles.paras(ppr), "len": p.units.len(),
            "table": s.tree.up(p.id, "w:tbl").is_some(), "lock": lock.map(Lock::why),
            "undo": !self.undo.is_empty(), "redo": !self.redo.is_empty(),
        }))
    }

    /// 보고 있는 쪽의 줄 자리와, 앱이 가진 것과 달라진 쪽의 PDF
    fn answer(&self, q: &Value, sel: Option<(Pos, Pos)>) -> Res<(Value, Vec<u8>)> {
        let count = self.pages().len();
        let mut want: BTreeSet<usize> = q["view"].as_array().into_iter().flatten().filter_map(|v| v.as_u64()).map(|v| v as usize).filter(|v| *v < count).collect();
        let mut head = json!({ "pages": self.pages().iter().zip(&self.vers).map(|(p, v)| json!([p.width, p.height, v])).collect::<Vec<_>>() });
        if let Some((from, to)) = sel {
            let page = self.page_of(to);
            want.extend(page);
            head["from"] = put(from);
            head["to"] = put(to);
            head["page"] = json!(page);
            head["state"] = self.state(from, to)?;
            head["stories"] = json!(self.story_names());
            if q["op"] != "look" { head["styles"] = self.styles.names() }
            if let Some(w) = self.word.take() { head["word"] = json!(w) }
        }
        let list: Vec<usize> = want.into_iter().collect();
        let lines = self.lines(&list);
        head["lines"] = list.iter().zip(&lines).map(|(p, l)| json!([p, l.iter().map(Line::json).collect::<Vec<_>>()])).collect();
        head["floats"] = list.iter().zip(&lines).map(|(p, l)| json!([p, self.floats(*p, l)])).filter(|f| f[1].as_array().is_some_and(|l| !l.is_empty())).collect();
        head["cells"] = list.iter().zip(self.cells(&list)).filter(|c| !c.1.is_empty()).map(|(p, c)| json!([p, c])).collect();
        let have: HashMap<u64, u64> = q["have"].as_array().into_iter().flatten().filter_map(|h| Some((h[0].as_u64()?, h[1].as_u64()?))).collect();
        let mut bin = vec![];
        let mut pdfs = vec![];
        if q["draw"] != false {
            for p in list.iter().filter(|p| have.get(&(**p as u64)) != Some(&(self.vers[**p] as u64))) {
                let pdf = self.pdf(std::iter::once(*p), false)?;
                pdfs.push(json!([p, self.vers[*p], bin.len(), pdf.len()]));
                bin.extend(pdf);
            }
        }
        head["pdf"] = json!(pdfs);
        Ok((head, bin))
    }

    /// 자리에서 문단 하나를 건너간 자리. 쪽에 그려지지 않은 문단은 지나친다.
    fn walk(&self, p: Pos, back: bool) -> Res<Pos> {
        let drawn = self.drawn();
        let part = p.0 / STEP;
        let to = if back { drawn.range(..p.0).next_back() } else { drawn.range(p.0 + 1..).next() }.copied().filter(|x| x / STEP == part);
        let Some(to) = to else { return Ok(p) };
        if !back { return Ok((to, 0)) }
        let (s, n) = self.story(to)?;
        Ok((to, s.para(n)?.units.len()))
    }

    /// 이 부분(본문·머리말)의 처음과 끝
    fn ends(&self, p: Pos) -> Res<(Pos, Pos)> {
        let (s, n) = self.story(p.0)?;
        let base = p.0 - n as u32;
        let last = s.paras.iter().rposition(|k| s.tree.nodes[*k].parent.is_some_and(|q| matches!(s.tree.name(q), "w:body" | "w:hdr" | "w:ftr" | "w:footnote" | "w:endnote"))).unwrap_or(s.paras.len() - 1);
        Ok(((base, 0), (base + last as u32, s.para(last)?.units.len())))
    }

    fn text(&self, a: Pos, b: Pos) -> Res<String> {
        let (a, b) = (a.min(b), a.max(b));
        let (s, n) = self.story(a.0)?;
        let last = n + (b.0 - a.0) as usize;
        let drawn = self.drawn();
        let mut out = vec![];
        for m in n..=last.min(s.paras.len() - 1) {
            if m != n && m != last && !drawn.contains(&(a.0 + (m - n) as u32)) { continue }
            let p = s.para(m)?;
            let (x, y) = (if m == n { a.1 } else { 0 }, if m == last { b.1 } else { p.units.len() });
            out.push(p.units.iter().take(y).skip(x).map(|u| u.ch).filter(|c| *c != OBJECT).collect::<String>());
        }
        Ok(out.join("\n"))
    }

    fn find(&self, q: &Value) -> Vec<Value> {
        let fold = |c: char| if q["case"] == true { c } else { c.to_lowercase().next().unwrap_or(c) };
        let want: Vec<char> = q["q"].as_str().unwrap_or("").chars().map(fold).collect();
        let limit = q["limit"].as_u64().unwrap_or(5000) as usize;
        if want.is_empty() { return vec![] }
        let drawn = self.drawn();
        let mut hits = vec![];
        for (i, k) in self.stories.iter().enumerate() {
            let Some(s) = self.pack.text(*k).and_then(|x| Story::read(x).ok()) else { continue };
            for n in 0..s.paras.len() {
                let id = i as u32 * STEP + n as u32;
                if !drawn.contains(&id) { continue }
                let Ok(p) = s.para(n) else { continue };
                let text: Vec<char> = p.units.iter().map(|u| fold(u.ch)).collect();
                let mut at = 0;
                while at + want.len() <= text.len() && hits.len() < limit {
                    let end = at + want.len();
                    let edge = |a: Option<&char>| a.is_none_or(|c| !c.is_alphanumeric());
                    if text[at..end] == want[..] && (q["word"] != true || edge(at.checked_sub(1).and_then(|k| text.get(k))) && edge(text.get(end))) {
                        let around: String = p.units[at.saturating_sub(12)..(end + 24).min(text.len())].iter().map(|u| u.ch).filter(|c| *c != OBJECT).collect();
                        hits.push(json!([id, at, end, around, p.units[at..end].iter().any(|u| u.atom.is_some())]));
                        at = end;
                    } else { at += 1 }
                }
            }
        }
        // 찾은 곳이 놓인 쪽
        let all: Vec<usize> = (0..self.pages().len()).collect();
        if !hits.is_empty() {
            let mut at: HashMap<u32, Vec<(usize, usize)>> = HashMap::new();
            for (page, lines) in self.lines(&all).iter().enumerate() { for l in lines { at.entry(l.para).or_default().push((l.start, page)) } }
            for h in &mut hits {
                let (id, a) = (h[0].as_u64().unwrap_or(0) as u32, h[1].as_u64().unwrap_or(0) as usize);
                let page = at.get(&id).and_then(|l| l.iter().rev().find(|x| x.0 <= a).or(l.first())).map(|x| x.1);
                h.as_array_mut().unwrap().push(json!(page));
            }
        }
        hits
    }

    /// 보이는 모든 문단의 글 [[문단, 글]]. 글자 번호를 지키려고 그림 같은 개체와 필드는 U+FFFC 한 글자로 둔다(맞춤법 검사용)
    fn texts(&self) -> Vec<Value> {
        let drawn = self.drawn();
        let mut out = vec![];
        for (i, k) in self.stories.iter().enumerate() {
            let Some(s) = self.pack.text(*k).and_then(|x| Story::read(x).ok()) else { continue };
            for n in 0..s.paras.len() {
                let id = i as u32 * STEP + n as u32;
                if !drawn.contains(&id) { continue }
                let Ok(p) = s.para(n) else { continue };
                let text: String = p.units.iter().map(|u| if u.atom.is_some() && !u.ch.is_whitespace() { OBJECT } else { u.ch }).collect();
                if !text.is_empty() { out.push(json!([id, text])) }
            }
        }
        out
    }

    pub fn handle(&mut self, q: &Value, extra: &[u8]) -> Res<(Value, Vec<u8>)> {
        let at = || pos(&q["at"]).ok_or("없는 자리예요.".to_string());
        match q["op"].as_str().unwrap_or("") {
            "edit" => { let sel = self.edit(q, extra)?; if q["quiet"] == true { return Ok((json!({}), vec![])) } self.answer(q, Some(sel)) }
            "undo" => { let sel = self.step(true)?; self.answer(q, Some(sel)) }
            "redo" => { let sel = self.step(false)?; self.answer(q, Some(sel)) }
            "layout" => { self.lay_out()?; self.answer(q, pos(&q["from"]).map(|f| (f, pos(&q["to"]).unwrap_or(f)))) }
            "look" => self.answer(q, pos(&q["from"]).map(|f| (f, pos(&q["to"]).unwrap_or(f)))),
            "state" => { let f = pos(&q["from"]).ok_or("없는 자리예요.")?; Ok((self.state(f, pos(&q["to"]).unwrap_or(f))?, vec![])) }
            "cellinfo" => { let (s, n) = self.story(at()?.0)?; Ok((cells::look(&s, n)?, vec![])) }
            "picinfo" => { let p = at()?; self.picture_look(p) }
            "styleinfo" => Ok((self.style_look(q["id"].as_str().unwrap_or(""))?, vec![])),
            "copy" => { let f = pos(&q["from"]).ok_or("없는 자리예요.")?; self.copy(f, pos(&q["to"]).unwrap_or(f)) }
            "page" => Ok((self.page_look(at()?)?, vec![])),
            "walk" => Ok((put(self.walk(at()?, q["back"] == true)?), vec![])),
            "ends" => { let (a, b) = self.ends(at()?)?; Ok((json!([put(a), put(b)]), vec![])) }
            "text" => { let f = pos(&q["from"]).ok_or("없는 자리예요.")?; Ok((json!(self.text(f, pos(&q["to"]).unwrap_or(f))?), vec![])) }
            "find" => Ok((json!(self.find(q)), vec![])),
            "texts" => Ok((json!(self.texts()), vec![])),
            "info" => Ok((json!({ "styles": self.styles.names(), "locked": self.locked, "fonts": self.font_key.0, "stories": self.story_names(), "start": self.drawn().into_iter().next().map(|p| [p, 0]),
                "tracking": Tree::parse(self.pack.text_of("word/settings.xml")).is_some_and(|t| t.named("w:trackRevisions").next().is_some()),
                "signed": self.pack.parts.iter().any(|p| p.name.starts_with("_xmlsignatures/")) }), vec![])),
            "save" => Ok((json!({}), self.pack.save()?)),
            "pdf" => Ok((json!({}), self.pdf(0..self.pages().len(), true)?)),
            x => Err(format!("모르는 물음: {x}")),
        }
    }
}

fn twip(v: &Value) -> i64 { (v.as_f64().unwrap_or(0.0) * 20.0).round() as i64 }

/// 낱말 경계까지
fn word(p: &Para, o: usize, back: bool) -> usize {
    let class = |i: usize| p.units.get(i).map_or(0, |u| if u.ch.is_whitespace() { 1 } else if u.ch.is_alphanumeric() { 2 } else { 3 });
    let mut at = o;
    if back {
        while at > 0 && class(at - 1) == 1 { at -= 1 }
        let c = if at > 0 { class(at - 1) } else { 0 };
        while at > 0 && class(at - 1) == c { at -= 1 }
    } else {
        let (len, c) = (p.units.len(), class(at));
        while at < len && class(at) == c && c != 1 { at += 1 }
        while at < len && class(at) == 1 { at += 1 }
    }
    at
}

/// 물음과 답을 주고받는다. 첫 물음은 `open`(붙임이 문서)이나 `new`다.
pub fn serve(fonts: Fonts, mut input: impl Read, mut output: impl Write) -> std::io::Result<()> {
    let mut server = Server::new(fonts);
    loop {
        let mut head = [0u8; 8];
        if input.read_exact(&mut head).is_err() { return Ok(()) }
        let len = |k: usize| u32::from_le_bytes(head[k..k + 4].try_into().unwrap()) as usize;
        let (mut text, mut extra) = (vec![0; len(0)], vec![0; len(4)]);
        input.read_exact(&mut text)?;
        input.read_exact(&mut extra)?;
        let (text, bin) = server.ask(&text, extra);
        output.write_all(&(text.len() as u32).to_le_bytes())?;
        output.write_all(&(bin.len() as u32).to_le_bytes())?;
        output.write_all(&text)?;
        output.write_all(&bin)?;
        output.flush()?;
    }
}

/// 문서 하나를 맡아 물음마다 답한다
pub struct Server {
    fonts: Option<Fonts>,
    session: Option<Session>,
}

impl Server {
    pub fn new(fonts: Fonts) -> Self { Self { fonts: Some(fonts), session: None } }

    /// (JSON 글, 붙임) → (JSON 글, 붙임)
    pub fn ask(&mut self, text: &[u8], extra: Vec<u8>) -> (Vec<u8>, Vec<u8>) {
        let Self { fonts, session } = self;
        let q: Value = serde_json::from_slice(text).unwrap_or(Value::Null);
        let answer = match (&mut *session, q["op"].as_str()) {
            (_, Some("open" | "new")) => match fonts.take() {
                None => Err("이미 문서를 열었어요.".into()),
                Some(f) => Session::open(if q["op"] == "new" { blank::blank() } else { extra }, f).and_then(|mut s| {
                    if let Some(l) = q["stories"].as_array() { s.arrange(&l.iter().filter_map(|n| n.as_str()).collect::<Vec<_>>())? }
                    let bin = if q["draw"] == false { vec![] } else { s.pdf(0..s.pages().len(), true)? };
                    let (mut a, _) = s.answer(&json!({ "draw": false }), None)?;
                    a["info"] = session.insert(s).handle(&json!({ "op": "info" }), &[])?.0;
                    Ok((a, bin))
                }),
            },
            (Some(s), Some(_)) => catch_unwind(AssertUnwindSafe(|| s.handle(&q, &extra))).unwrap_or(Err("워드 엔진이 이 일을 하다 멈췄어요.".into())),
            _ => Err("문서를 먼저 열어야 해요.".into()),
        };
        let (a, bin) = answer.unwrap_or_else(|e| (json!({ "error": e }), vec![]));
        (a.to_string().into_bytes(), bin)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(s: &mut Session, q: Value) -> Value {
        s.handle(&q, &[]).unwrap_or_else(|e| panic!("{q}: {e}")).0
    }
    fn body(s: &Session) -> Vec<String> {
        let (st, _) = s.story(s.stories.iter().position(|k| s.pack.parts[*k].name == "word/document.xml").unwrap() as u32 * STEP).unwrap();
        (0..st.paras.len()).map(|n| st.para(n).unwrap().text()).collect()
    }

    #[test]
    fn types_saves_and_undoes_in_a_new_document() {
        let mut s = Session::open(blank::blank(), Fonts::default()).unwrap();
        let start = ask(&mut s, json!({ "op": "info" }))["start"].clone();
        let mut at = start.clone();
        for t in ["가", "나", "다"] {
            let a = ask(&mut s, json!({ "op": "edit", "from": at, "cmds": [{ "t": "insert", "text": t }], "group": "typing", "view": [0] }));
            at = a["to"].clone();
            assert_eq!(a["pdf"].as_array().unwrap().len(), 1);
        }
        assert_eq!(body(&s), ["가나다"]);
        let a = ask(&mut s, json!({ "op": "look", "from": at, "view": [0] }));
        let line = &a["lines"][0][1][0];
        assert_eq!((line[1].as_u64(), line[6].as_array().unwrap().len(), line[7].as_str()), (Some(0), 4, Some("가나다")));
        // 조합 중인 글자 바꾸기, 문단 나누기, 서식, 표
        let a = ask(&mut s, json!({ "op": "edit", "from": at, "cmds": [{ "t": "insert", "n": 1, "text": "라" }, { "t": "split" }, { "t": "table", "rows": 2, "cols": 2 }, { "t": "insert", "text": "칸" }] }));
        assert_eq!(body(&s), ["가나라", "칸", "", "", "", ""]);
        assert_eq!(a["state"]["table"], true);
        let a = ask(&mut s, json!({ "op": "edit", "from": a["to"], "cmds": [{ "t": "cell" }, { "t": "cell" }, { "t": "cell" }, { "t": "cell" }, { "t": "insert", "text": "새 줄" }] }));
        assert_eq!(body(&s), ["가나라", "칸", "", "", "", "새 줄", "", ""]);
        ask(&mut s, json!({ "op": "edit", "from": a["to"], "cmds": [{ "t": "rowdel" }] }));
        for _ in 0..4 { ask(&mut s, json!({ "op": "undo" })); }
        assert_eq!(s.pack.text_of("word/document.xml"), Package::read(blank::blank()).unwrap().text_of("word/document.xml"));
        for _ in 0..4 { ask(&mut s, json!({ "op": "redo" })); }
        assert_eq!(body(&s), ["가나라", "칸", "", "", "", ""]);
        let again = Session::open(s.pack.save().unwrap(), Fonts::default()).unwrap();
        assert_eq!(body(&again), body(&s));
    }

    #[test]
    fn makes_and_changes_a_style() {
        let mut s = Session::open(blank::blank(), Fonts::default()).unwrap();
        let start = ask(&mut s, json!({ "op": "info" }))["start"].clone();
        let a = ask(&mut s, json!({ "op": "edit", "from": start, "cmds": [{ "t": "insert", "text": "소제목", "props": { "bold": true } }, { "t": "para", "props": { "align": "center" } }, { "t": "style", "name": "내 제목" }] }));
        assert_eq!(a["state"]["para"]["style"], "내제목");
        let look = ask(&mut s, json!({ "op": "styleinfo", "id": "내제목" }));
        assert_eq!((look["name"].as_str(), look["custom"].as_bool(), look["char"]["bold"].as_bool(), look["para"]["align"].as_str()), (Some("내 제목"), Some(true), Some(true), Some("center")), "{look}");
        let x = s.pack.text_of("word/styles.xml");
        let made = &x[x.find("w:styleId=\"내제목\"").unwrap()..];
        assert!(made.starts_with("w:styleId=\"내제목\"><w:name w:val=\"내 제목\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:rPr><w:b/><w:bCs/></w:rPr></w:style>"), "{made}");
        // 같은 이름은 안 된다
        assert!(s.handle(&json!({ "op": "edit", "from": start, "cmds": [{ "t": "style", "name": "title" }] }), &[]).is_err());
        // 고치면 그 스타일을 쓰는 문단의 모양이 바뀌고, 되돌리면 돌아온다
        ask(&mut s, json!({ "op": "edit", "from": start, "cmds": [{ "t": "style", "id": "Title", "char": { "size": 30.0 }, "para": { "after": 20.0 } }] }));
        let title = |s: &mut Session| { let l = ask(s, json!({ "op": "styleinfo", "id": "Title" })); (l["char"]["size"].as_f64().unwrap(), l["para"]["after"].as_f64().unwrap(), l["para"]["before"].as_f64().unwrap()) };
        assert_eq!(title(&mut s), (30.0, 20.0, 12.0));
        ask(&mut s, json!({ "op": "undo" }));
        assert_eq!(title(&mut s), (20.0, 6.0, 12.0));
        ask(&mut s, json!({ "op": "undo" }));
        assert!(!ask(&mut s, json!({ "op": "info" }))["styles"].to_string().contains("내 제목"));
        assert!(Session::open(s.pack.save().unwrap(), Fonts::default()).is_ok());
    }

    #[test]
    fn turns_and_crops_a_picture_in_the_line_and_beside_it() {
        let mut img = vec![];
        {
            let mut e = png::Encoder::new(&mut img, 4, 2);
            e.set_color(png::ColorType::Grayscale);
            e.write_header().unwrap().write_image_data(&[0, 1, 2, 3, 4, 5, 6, 7]).unwrap();
        }
        let mut s = Session::open(blank::blank(), Fonts::default()).unwrap();
        let start = ask(&mut s, json!({ "op": "info" }))["start"].clone();
        s.handle(&json!({ "op": "edit", "from": start, "cmds": [{ "t": "image", "ext": "png", "w": 200.0, "h": 100.0 }] }), &img).unwrap();
        let size = |a: &Value| { let o = &a["lines"][0][1][0][8][0]; (o[3].as_f64().unwrap().round(), o[4].as_f64().unwrap().round()) };
        let edit = |s: &mut Session, c: Value| ask(s, json!({ "op": "edit", "from": start, "cmds": [c], "view": [0] }));
        let a = edit(&mut s, json!({ "t": "look", "turn": 1 }));
        assert_eq!(size(&a), (100.0, 200.0), "{a}");
        let a = edit(&mut s, json!({ "t": "look", "crop": [0.0, 0.25, 0.0, 0.25] }));
        assert_eq!(size(&a), (100.0, 100.0), "{a}");
        let (look, png) = s.handle(&json!({ "op": "picinfo", "at": start }), &[]).unwrap();
        assert_eq!((look["w"].as_f64().unwrap().round(), look["h"].as_f64().unwrap().round(), look["crop"][1].as_f64()), (100.0, 200.0, Some(0.25)), "{look}");
        let mut r = png::Decoder::new(std::io::Cursor::new(png)).read_info().unwrap();
        let mut px = vec![0; r.output_buffer_size().unwrap()];
        r.next_frame(&mut px).unwrap();
        assert_eq!(&px[..8], &[4, 0, 5, 1, 6, 2, 7, 3]);
        // 띄워도 보이는 크기와 자리가 같다
        edit(&mut s, json!({ "t": "look", "crop": [0.0, 0.0, 0.0, 0.0] }));
        let a = edit(&mut s, json!({ "t": "place", "wrap": "square", "x": 30.0, "y": 0.0 }));
        let f = &a["floats"][0][1][0];
        let left = a["lines"][0][1][0][6][0].as_f64().unwrap_or(0.0);
        assert_eq!((f[4].as_f64().unwrap().round(), f[5].as_f64().unwrap().round()), (100.0, 200.0), "{a}");
        assert!(f[2].as_f64().unwrap() > 30.0 && left >= 0.0, "{a}");
        let x = s.pack.text_of("word/document.xml");
        assert!(x.contains("rot=\"5400000\"") && !x.contains("odTurn"));
    }

    #[test]
    fn a_self_closed_numbering_part_is_opened_for_new_lists() {
        let mut s = Session::open(blank::blank(), Fonts::default()).unwrap();
        s.pack.add("word/numbering.xml", b"<w:numbering xmlns:w=\"w\"/>".to_vec());
        s.numbering(false, &mut vec![]).unwrap();
        let x = s.pack.text_of("word/numbering.xml");
        assert!(x.starts_with("<w:numbering xmlns:w=\"w\"><w:abstractNum ") && x.ends_with("</w:num></w:numbering>"), "{x}");
    }

    #[test]
    fn a_pasted_list_brings_the_spaces_of_its_numbering_part() {
        let mut from = Session::open(blank::blank(), Fonts::default()).unwrap();
        let start = ask(&mut from, json!({ "op": "info" }))["start"].clone();
        let a = ask(&mut from, json!({ "op": "edit", "from": start, "cmds": [{ "t": "insert", "text": "하나" }, { "t": "list", "kind": "number" }, { "t": "split" }, { "t": "insert", "text": "둘" }] }));
        let k = from.pack.find("word/numbering.xml").unwrap();
        let x = from.pack.text(k).unwrap().replacen("<w:numbering ", "<w:numbering xmlns:w15=\"w15\" ", 1).replacen("<w:abstractNum ", "<w:abstractNum w15:restartNumberingAfterBreak=\"0\" ", 1);
        from.set(k, x, &mut vec![]);
        let (_, bin) = from.handle(&json!({ "op": "copy", "from": start, "to": a["to"] }), &[]).unwrap();
        let mut s = Session::open(blank::blank(), Fonts::default()).unwrap();
        s.pack.add("word/numbering.xml", b"<w:numbering xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"/>".to_vec());
        let mut at = ask(&mut s, json!({ "op": "info" }))["start"].clone();
        for _ in 0..2 { at = s.handle(&json!({ "op": "edit", "from": at, "cmds": [{ "t": "paste" }] }), &bin).unwrap().0["to"].clone() }
        let x = s.pack.text_of("word/numbering.xml");
        assert!(x.starts_with("<w:numbering ") && x.ends_with("</w:num></w:numbering>") && x.matches("</w:numbering>").count() == 1, "{x}");
        assert!(x[..x.find('>').unwrap()].contains("xmlns:w15=\"w15\"") && x.contains(" w15:restart") && x.matches("<w:num ").count() == 2, "{x}");
    }

    #[test]
    fn lists_pictures_and_failed_edits() {
        let mut s = Session::open(blank::blank(), Fonts::default()).unwrap();
        let start = ask(&mut s, json!({ "op": "info" }))["start"].clone();
        let a = ask(&mut s, json!({ "op": "edit", "from": start, "cmds": [{ "t": "insert", "text": "하나" }, { "t": "list", "kind": "number" }, { "t": "split" }] }));
        assert!(!a["state"]["para"]["list"].is_null());
        let a = ask(&mut s, json!({ "op": "edit", "from": a["to"], "cmds": [{ "t": "split" }] }));
        assert!(a["state"]["para"]["list"].is_null(), "{a}");
        let png = include_bytes!("../tests/dot.png");
        let q = json!({ "op": "edit", "from": a["to"], "view": [0], "cmds": [{ "t": "image", "w": 50, "h": 40 }] });
        let (a, _) = s.handle(&q, png).unwrap();
        assert_eq!(a["to"][1], 1);
        let objects = a["lines"][0][1].as_array().unwrap().iter().flat_map(|l| l[8].as_array().unwrap().clone()).collect::<Vec<_>>();
        assert_eq!((objects.len(), objects[0][3].as_f64(), objects[0][4].as_f64()), (1, Some(50.0), Some(40.0)), "{a}");
        let before = s.pack.text_of("word/document.xml").to_string();
        assert!(s.handle(&json!({ "op": "edit", "from": start, "cmds": [{ "t": "insert", "text": "x" }, { "t": "rowdel" }] }), &[]).is_err());
        assert_eq!(s.pack.text_of("word/document.xml"), before);
        let hits = ask(&mut s, json!({ "op": "find", "q": "하나" }));
        assert_eq!((hits.as_array().unwrap().len(), hits[0][5].as_u64()), (1, Some(0)));
        // 모든 문단의 글: 개체는 한 글자, 빈 문단은 빠진다
        let texts = ask(&mut s, json!({ "op": "texts" }));
        assert_eq!(texts.as_array().unwrap().iter().map(|t| t[1].as_str().unwrap()).collect::<Vec<_>>(), ["하나", "\u{fffc}"]);
    }
}
