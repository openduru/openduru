// 엔진 0038: XML 문서(HWPML) 읽기, 제목 차례 표시, 쪽 배경의 그러데이션·첫 쪽만, 옛한글 코드
import assert from 'node:assert/strict';
import fs from 'node:fs';
const m = await import('../vendor/rhwp-core/rhwp.js'); m.initSync({ module: fs.readFileSync(new URL('../vendor/rhwp-core/rhwp_bg.wasm', import.meta.url)) });
const J = JSON.parse;

// ---------- XML 문서: 손으로 지은 것 ----------
const langs = (tag, v) => `<${tag} ${['Hangul', 'Latin', 'Hanja', 'Japanese', 'Other', 'Symbol', 'User'].map((k) => `${k}="${v}"`).join(' ')}/>`;
const face = ['Hangul', 'Latin', 'Hanja', 'Japanese', 'Other', 'Symbol', 'User'].map((l) => `<FONTFACE Count="1" Lang="${l}"><FONT Id="0" Name="함초롬바탕" Type="ttf"/></FONTFACE>`).join('');
const border = (id, type) => `<BORDERFILL Id="${id}">${['LEFT', 'RIGHT', 'TOP', 'BOTTOM'].map((s) => `<${s}BORDER Type="${type}" Width="0.12mm"/>`).join('')}</BORDERFILL>`;
const char = (id, more = '') => `<CHARSHAPE BorderFillId="1" Height="1000" Id="${id}" ShadeColor="4294967295" TextColor="0">${langs('FONTID', 0)}${langs('RATIO', 100)}${langs('CHARSPACING', 0)}${langs('RELSIZE', 100)}${langs('CHAROFFSET', 0)}${more}</CHARSHAPE>`;
const para = (id, left) => `<PARASHAPE Align="Justify" HeadingType="None" Id="${id}" Level="0" TabDef="0"><PARAMARGIN Indent="0" Left="${left}" LineSpacing="160" LineSpacingType="Percent" Next="0" Prev="0" Right="0"/><PARABORDER BorderFill="1"/></PARASHAPE>`;
const P = (t, shape = 0, cs = 0) => `<P ParaShape="${shape}" Style="0"><TEXT CharShape="${cs}">${t}</TEXT></P>`;
const cell = (r, c, t, wrap) => `<CELL BorderFill="2" ColAddr="${c}" ColSpan="1" Height="1000" RowAddr="${r}" RowSpan="1" Width="10000"><CELLMARGIN Bottom="141" Left="510" Right="510" Top="141"/><PARALIST LineWrap="${wrap}" TextDirection="0" VertAlign="Center">${P(`<CHAR>${t}</CHAR>`)}</PARALIST></CELL>`;
const xml = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?><HWPML Style="embed" SubVersion="10.0.0.0" Version="2.91"><HEAD SecCnt="1"><MAPPINGTABLE><FACENAMELIST>${face}</FACENAMELIST>
<BORDERFILLLIST Count="2">${border(1, 'None')}${border(2, 'Dot')}</BORDERFILLLIST><CHARSHAPELIST Count="3">${char(0)}${char(1, '<UNDERLINE Color="255" Shape="Dash" Type="Bottom"/>')}${char(2, '<STRIKEOUT Color="0" Shape="3D" Type="Continuous"/>')}</CHARSHAPELIST>
<TABDEFLIST Count="1"><TABDEF Id="0"/></TABDEFLIST><PARASHAPELIST Count="2">${para(0, 0)}${para(1, '2.0ch')}</PARASHAPELIST><STYLELIST Count="1"><STYLE CharShape="0" EngName="Normal" Id="0" LangId="1042" Name="바탕글" NextStyle="0" ParaShape="0" Type="Para"/></STYLELIST></MAPPINGTABLE></HEAD>
<BODY><SECTION Id="0"><P ParaShape="0" Style="0"><TEXT CharShape="0"><SECDEF><PAGEDEF GutterType="LeftOnly" Height="84188" Landscape="0" Width="59528"><PAGEMARGIN Bottom="4251" Footer="2834" Gutter="0" Header="2834" Left="8504" Right="8504" Top="5668"/></PAGEDEF></SECDEF><COLDEF Count="1" Type="Newspaper"/><PAGENUM FormatType="Digit" Pos="BottomCenter" SideChar="-"/><CHAR>첫 줄<LINEBREAK/>둘째 줄<TAB/>탭 뒤</CHAR></TEXT></P>
${P('<CHAR>밑줄</CHAR>', 1, 1)}${P('<CHAR>취소선 없음</CHAR>', 0, 2)}
<P ParaShape="0" Style="0"><TEXT CharShape="0"><TABLE BorderFill="2" CellSpacing="0" ColCount="2" PageBreak="None" RepeatHeader="false" RowCount="1"><SHAPEOBJECT InstId="1" Lock="false" TextWrap="TopAndBottom" ZOrder="0"><SIZE Height="1000" HeightRelTo="Absolute" Width="20000" WidthRelTo="Absolute"/><POSITION HorzAlign="Left" HorzOffset="0" HorzRelTo="Para" TreatAsChar="true" VertAlign="Top" VertOffset="0" VertRelTo="Para"/></SHAPEOBJECT><INSIDEMARGIN Bottom="141" Left="141" Right="141" Top="141"/><ROW>${cell(0, 0, '자람', 'Squeeze')}${cell(0, 1, '도담', 'Break')}</ROW></TABLE><CHAR/></TEXT></P></SECTION></BODY><TAIL/></HWPML>`;
const h = new m.HwpDocument(new TextEncoder().encode(xml));
assert.equal(h.getTextRange(0, 0, 0, 40), '첫 줄\n둘째 줄\t탭 뒤');
const u = J(h.getCharPropertiesAt(0, 1, 0)), s = J(h.getCharPropertiesAt(0, 2, 0));
assert.equal(u.underline, true); assert.equal(u.underlineShape, 1); assert.equal(s.strikethrough, false);
assert.ok(J(h.getParaPropertiesAt(0, 1)).marginLeft > 0, '글자 수로 적은 여백');
const { readZip } = await import('../src/tools/zip.js'), z = await readZip(h.exportHwpx()), part = (n) => new TextDecoder().decode(z.find((e) => e.name === n).data);
const out = part('Contents/section0.xml'), head = part('Contents/header.xml');
assert.match(out, /pageNum pos="BOTTOM_CENTER"/); assert.match(out, /<hp:tbl [^>]*pageBreak="NONE" repeatHeader="0"/); assert.match(out, /lineWrap="SQUEEZE"/); assert.match(head, /leftBorder type="DASH"/);
h.free();

// ---------- 제목 차례 표시 ----------
const d = m.HwpDocument.createEmpty(); d.createBlankDocument(); d.insertText(0, 0, 0, '첫째 마당'); d.setTitleMark(0, 0, 1);
const marks = (x) => J(x.getTitleMarks()).map((t) => [t.para, t.kind]);
assert.deepEqual(marks(d), [[0, 1]]);
for (const b of [d.exportHwp(), d.exportHwpx()]) { const x = new m.HwpDocument(b); assert.deepEqual(marks(x), [[0, 1]]); assert.equal(x.getTextRange(0, 0, 0, 20), '첫째 마당'); x.free(); }
d.setTitleMark(0, 0, 2); assert.deepEqual(marks(d), [[0, 2]]); d.setTitleMark(0, 0, 0); assert.deepEqual(marks(d), []);

// ---------- 쪽 배경 ----------
const B = J(d.getPageBorderFillOf(0, 0));
d.setPageBorderFillOf(0, JSON.stringify({ ...B, fillType: 'gradient', gradientType: 1, gradientAngle: 0, gradientCenterX: 0, gradientCenterY: 0, gradientBlur: 100, gradientStepCenter: 50, gradientColor1: '#ffffff', gradientColor2: '#6080e0', firstFill: true }), 0);
for (const b of [d.exportHwp(), d.exportHwpx()]) { const x = new m.HwpDocument(b), g = J(x.getPageBorderFillOf(0, 0)); assert.deepEqual([g.fillType, g.gradientColor2, g.firstFill], ['gradient', '#6080e0', true]); assert.match(x.renderPageSvg(0), /Gradient/); x.free(); }
d.free();

// ---------- 옛한글 코드(한양 PUA) → 자모 ----------
assert.match(m.HwpDocument.expandOldHangul('\ue1a7'), /^[\u1100-\u11ff\ua960-\ud7ff]+$/); assert.equal(m.HwpDocument.expandOldHangul('가a'), '가a');
console.log('엔진 0038 통과');
