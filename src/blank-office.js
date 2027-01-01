// 새 엑셀(XLSX)과 파워포인트(PPTX) 파일. 규격(ECMA-376)에 맞는 가장 단출한 꾸러미를 여기서 바로 적는다.
import { writeZip } from './tools/zip.js';

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', FONT = '맑은 고딕';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
const rels = (list) => `<Relationships xmlns="${PKG}/relationships">${list.map(([type, to], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`;
const types = (list) => `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([part, type]) => `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join('')}</Types>`;
const pack = (parts) => { const enc = new TextEncoder(); return writeZip(Object.entries(parts).map(([name, xml]) => ({ name, data: enc.encode(HEAD + xml) }))); };

// ---------------- 테마: 두루두루의 솔숲색에 맞춘 색 ----------------
const COLORS = { dk1: '<a:sysClr val="windowText" lastClr="000000"/>', lt1: '<a:sysClr val="window" lastClr="FFFFFF"/>', dk2: '24443A', lt2: 'EEF1EC', accent1: '1F6A52', accent2: 'E08A2E', accent3: '3F6FB0', accent4: '8A5FA8', accent5: 'C4504A', accent6: '6F7F78', hlink: '1F5FA8', folHlink: '7A5C99' };
const face = (tag) => `<a:${tag}><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:${tag}>`;
const solid = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', line = (w) => `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${solid}<a:prstDash val="solid"/><a:miter lim="800000"/></a:ln>`, none = '<a:effectStyle><a:effectLst/></a:effectStyle>';
const THEME = `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="OpenDuru"><a:themeElements><a:clrScheme name="OpenDuru">${Object.entries(COLORS).map(([k, v]) => `<a:${k}>${v[0] === '<' ? v : `<a:srgbClr val="${v}"/>`}</a:${k}>`).join('')}</a:clrScheme><a:fontScheme name="OpenDuru">${face('majorFont')}${face('minorFont')}</a:fontScheme><a:fmtScheme name="OpenDuru"><a:fillStyleLst>${solid.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst><a:effectStyleLst>${none.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${solid.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;

// ---------------- 엑셀 ----------------
export function blankSheet() {
  const main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  return pack({
    '[Content_Types].xml': types([['xl/workbook.xml', 'spreadsheetml.sheet.main'], ['xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet'], ['xl/styles.xml', 'spreadsheetml.styles'], ['xl/theme/theme1.xml', 'theme']]),
    '_rels/.rels': rels([['officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook ${main} xmlns:r="${REL}"><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml'], ['theme', 'theme/theme1.xml']]),
    'xl/worksheets/sheet1.xml': `<worksheet ${main}><dimension ref="A1"/><sheetViews><sheetView tabSelected="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16.5"/><sheetData/><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>`,
    'xl/styles.xml': `<styleSheet ${main}><fonts count="1"><font><sz val="11"/><color theme="1"/><name val="${FONT}"/><family val="3"/><charset val="129"/><scheme val="minor"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"><alignment vertical="center"/></xf></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="center"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`,
    'xl/theme/theme1.xml': THEME,
  });
}

// ---------------- 파워포인트: 16:9, 제목 슬라이드 한 장 ----------------
const W = 12192000, H = 6858000, NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const LEVELS = ['마스터 텍스트 스타일을 편집합니다', '둘째 수준', '셋째 수준', '넷째 수준', '다섯째 수준'];
const LOOK = { title: '제목', ctrTitle: '제목', subTitle: '부제목', body: '텍스트', obj: '내용', dt: '날짜', ftr: '바닥글', sldNum: '슬라이드 번호' };
/** 자리 하나. at: [x, y, w, h], body: <a:bodyPr> 속, list: 글 모양, text: 보이는 글(슬라이드에는 비운다) */
function spot(id, type, { idx = null, at = null, body = '', attr = '', list = '', text = null, half = false } = {}) {
  const ph = `<p:ph${type === 'obj' ? '' : ` type="${type}"`}${half ? ' sz="half"' : ['dt', 'ftr', 'sldNum'].includes(type) ? ' sz="quarter"' : ''}${idx == null ? '' : ` idx="${idx}"`}/>`;
  const p = type === 'sldNum' ? '<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ko-KR"/><a:t>‹#›</a:t></a:fld><a:endParaRPr lang="ko-KR"/></a:p>'
    : text ? text.map((t, i) => `<a:p>${i ? `<a:pPr lvl="${i}"/>` : ''}<a:r><a:rPr lang="ko-KR"/><a:t>${t}</a:t></a:r></a:p>`).join('') : '<a:p><a:endParaRPr lang="ko-KR"/></a:p>';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${LOOK[type]} ${id - 1}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${at ? `<a:xfrm><a:off x="${at[0]}" y="${at[1]}"/><a:ext cx="${at[2]}" cy="${at[3]}"/></a:xfrm>` : ''}</p:spPr><p:txBody><a:bodyPr${attr}>${body}</a:bodyPr><a:lstStyle>${list}</a:lstStyle>${p}</p:txBody></p:sp>`;
}
const T = ['마스터 제목 스타일 편집'], small = (algn) => `<a:lvl1pPr algn="${algn}"><a:defRPr sz="1200"><a:solidFill><a:schemeClr val="accent6"/></a:solidFill></a:defRPr></a:lvl1pPr>`;
const X = 838200, FULL = 10515600, foot = (id) => [spot(id, 'dt', { idx: 10 }), spot(id + 1, 'ftr', { idx: 11 }), spot(id + 2, 'sldNum', { idx: 12 })].join('');
const flat = (sz, color = '') => `<a:lvl1pPr marL="0" indent="0"><a:buNone/><a:defRPr sz="${sz}"${color ? `><a:solidFill><a:schemeClr val="${color}"/></a:solidFill></a:defRPr>` : '/>'}</a:lvl1pPr>`;
/** 배치 [종류, 이름, 자리들] */
const LAYOUTS = [
  ['title', '제목 슬라이드', spot(2, 'ctrTitle', { at: [1524000, 1122363, 9144000, 2387600], attr: ' anchor="b"', list: '<a:lvl1pPr algn="ctr"><a:defRPr sz="6000"/></a:lvl1pPr>', text: T }) + spot(3, 'subTitle', { idx: 1, at: [1524000, 3602038, 9144000, 1655762], list: '<a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"/></a:lvl1pPr>', text: ['클릭하여 마스터 부제목 스타일 편집'] })],
  ['obj', '제목 및 내용', spot(2, 'title', { text: T }) + spot(3, 'obj', { idx: 1, text: LEVELS })],
  ['secHead', '구역 머리글', spot(2, 'title', { at: [831850, 1709738, FULL, 2852737], attr: ' anchor="b"', list: '<a:lvl1pPr><a:defRPr sz="6000"/></a:lvl1pPr>', text: T }) + spot(3, 'body', { idx: 1, at: [831850, 4589463, FULL, 1500187], list: flat(2400, 'accent6'), text: LEVELS.slice(0, 1) })],
  ['twoObj', '콘텐츠 2개', spot(2, 'title', { text: T }) + spot(3, 'obj', { idx: 1, half: true, at: [X, 1825625, 5181600, 4351338], text: LEVELS }) + spot(4, 'obj', { idx: 2, half: true, at: [6172200, 1825625, 5181600, 4351338], text: LEVELS })],
  ['titleOnly', '제목만', spot(2, 'title', { text: T })],
  ['blank', '빈 화면', ''],
];
const para = (n, sz) => `<a:lvl${n}pPr marL="${228600 + 457200 * (n - 1)}" indent="-228600" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="1" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="${n === 1 ? 1000 : 500}"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${sz}" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n}pPr>`;
const other = (n) => `<a:lvl${n}pPr marL="${457200 * (n - 1)}" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="1" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl${n}pPr>`;
const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];

export function blankSlides() {
  const at = LAYOUTS.map((_, i) => `ppt/slideLayouts/slideLayout${i + 1}.xml`);
  const master = `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${TREE}${spot(2, 'title', { at: [X, 365125, FULL, 1325563], attr: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0" anchor="ctr"', body: '<a:normAutofit/>', text: T })}${spot(3, 'body', { idx: 1, at: [X, 1825625, FULL, 4351338], attr: ' vert="horz" lIns="91440" tIns="45720" rIns="91440" bIns="45720" rtlCol="0"', body: '<a:normAutofit/>', text: LEVELS })}${spot(4, 'dt', { idx: 2, half: true, at: [X, 6356350, 2743200, 365125], attr: ' anchor="ctr"', list: small('l') })}${spot(5, 'ftr', { idx: 3, at: [4038600, 6356350, 4114800, 365125], attr: ' anchor="ctr"', list: small('ctr') })}${spot(6, 'sldNum', { idx: 4, at: [8610600, 6356350, 2743200, 365125], attr: ' anchor="ctr"', list: small('r') })}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${LAYOUTS.map((_, i) => `<p:sldLayoutId id="${2147483649 + i}" r:id="rId${i + 1}"/>`).join('')}</p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="1" hangingPunct="1"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPct val="0"/></a:spcBef><a:buNone/><a:defRPr sz="4400" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/><a:cs typeface="+mj-cs"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${nine.map((n) => para(n, [2800, 2400, 2000][n - 1] || 1800)).join('')}</p:bodyStyle><p:otherStyle>${nine.map(other).join('')}</p:otherStyle></p:txStyles></p:sldMaster>`;
  const parts = {
    '[Content_Types].xml': types([['ppt/presentation.xml', 'presentationml.presentation.main'], ['ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster'], ...at.map((p) => [p, 'presentationml.slideLayout']), ['ppt/slides/slide1.xml', 'presentationml.slide'], ['ppt/theme/theme1.xml', 'theme'], ['ppt/presProps.xml', 'presentationml.presProps'], ['ppt/viewProps.xml', 'presentationml.viewProps'], ['ppt/tableStyles.xml', 'presentationml.tableStyles']]),
    '_rels/.rels': rels([['officeDocument', 'ppt/presentation.xml']]),
    'ppt/presentation.xml': `<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="9144000"/><p:defaultTextStyle>${nine.map(other).join('')}</p:defaultTextStyle></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ['slide', 'slides/slide1.xml'], ['presProps', 'presProps.xml'], ['viewProps', 'viewProps.xml'], ['theme', 'theme/theme1.xml'], ['tableStyles', 'tableStyles.xml']]),
    'ppt/presProps.xml': `<p:presentationPr ${NS}/>`, 'ppt/viewProps.xml': `<p:viewPr ${NS}/>`,
    'ppt/tableStyles.xml': '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>',
    'ppt/theme/theme1.xml': THEME, 'ppt/slideMasters/slideMaster1.xml': master,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([...LAYOUTS.map((_, i) => ['slideLayout', `../slideLayouts/slideLayout${i + 1}.xml`]), ['theme', '../theme/theme1.xml']]),
    'ppt/slides/slide1.xml': `<p:sld ${NS}><p:cSld><p:spTree>${TREE}${spot(2, 'ctrTitle')}${spot(3, 'subTitle', { idx: 1 })}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': rels([['slideLayout', '../slideLayouts/slideLayout1.xml']]),
  };
  LAYOUTS.forEach(([type, name, spots], i) => {
    parts[at[i]] = `<p:sldLayout ${NS} type="${type}" preserve="1"><p:cSld name="${name}"><p:spTree>${TREE}${spots}${foot(10)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
    parts[`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`] = rels([['slideMaster', '../slideMasters/slideMaster1.xml']]);
  });
  return pack(parts);
}
