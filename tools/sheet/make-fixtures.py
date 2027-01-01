#!/usr/bin/env python3
"""엑셀 시험 파일을 만든다: python3 tools/sheet/make-fixtures.py tests/fixtures/sheet
필요한 것: pip install openpyxl xlwt msoffcrypto-tool, LibreOffice(ODS). 모두 여기서 지어낸 값이라 개인 정보가 없다."""
import datetime, io, os, struct, subprocess, sys, zlib
import openpyxl, xlwt
from openpyxl.chart import BarChart, LineChart, PieChart, Reference
from openpyxl.comments import Comment
from openpyxl.drawing.image import Image
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, DataBarRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

out = sys.argv[1]; os.makedirs(out, exist_ok=True)
NAMES = ['김하늘', '이바다', '박구름', '최나무', '정별', '강달', '조노을', '윤바람', '장숲', '임샘']

def png(w, h):
    raw = b''.join(b'\0' + b''.join(bytes((x * 255 // w, 120, y * 255 // h)) for x in range(w)) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress(raw)) + ch(b'IEND', b'')

wb = openpyxl.Workbook(); ws = wb.active; ws.title = '성적표'
thin, thick = Side(style='thin', color='808080'), Side(style='medium', color='000000')
ws.merge_cells('A1:H1'); ws['A1'] = '6학년 1반 1학기 성적표'; ws['A1'].font = Font(name='맑은 고딕', size=18, bold=True, color='1F3864'); ws['A1'].alignment = Alignment(horizontal='center', vertical='center'); ws.row_dimensions[1].height = 36
ws['A2'] = '만든 날'; ws['B2'] = datetime.date(2026, 7, 20); ws['B2'].number_format = 'yyyy"년" m"월" d"일"'; ws['H2'] = '(단위: 점)'; ws['H2'].alignment = Alignment(horizontal='right')
for i, h in enumerate(['번호', '이름', '국어', '수학', '과학', '합계', '평균', '비고'], 1):
    c = ws.cell(4, i, h); c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='4472C4'); c.alignment = Alignment(horizontal='center', vertical='center'); c.border = Border(left=thin, right=thin, top=thick, bottom=thick)
for r, n in enumerate(NAMES):
    row = 5 + r; s = [70 + (r * 7) % 31, 60 + (r * 13) % 41, 65 + (r * 11) % 36]
    vals = [r + 1, n, *s, sum(s), sum(s) / 3, '긴 비고 글은 옆 칸이 비어 있으면 넘쳐 보여야 해요' if r == 2 else '줄을\n바꾼 글' if r == 4 else None]
    for i, v in enumerate(vals, 1):
        c = ws.cell(row, i, v); c.border = Border(left=thin, right=thin, top=thin, bottom=thin)
        if i == 7: c.number_format = '0.0'
        if i == 8 and r == 4: c.alignment = Alignment(wrap_text=True, vertical='top')
ws.row_dimensions[9].height = 34
ws['A16'] = 1234567.891; ws['A16'].number_format = '#,##0.00'; ws['B16'] = 0.256; ws['B16'].number_format = '0.0%'; ws['C16'] = -5300; ws['C16'].number_format = '#,##0;[Red]-#,##0'; ws['D16'] = datetime.datetime(2026, 7, 20, 14, 5); ws['D16'].number_format = 'yyyy-mm-dd hh:mm'; ws['E16'] = '=1/0'; ws['F16'] = True; ws['G16'] = '돌린 글'; ws['G16'].alignment = Alignment(text_rotation=45)
for col, w in zip('ABCDEFGH', [12, 12, 9, 9, 9, 9, 9, 18]): ws.column_dimensions[col].width = w
ws.conditional_formatting.add('C5:E14', CellIsRule(operator='lessThan', formula=['70'], fill=PatternFill(bgColor='FFC7CE'), font=Font(color='9C0006')))
ws.conditional_formatting.add('F5:F14', DataBarRule(start_type='min', end_type='max', color='63C384'))
ws.conditional_formatting.add('G5:G14', ColorScaleRule(start_type='min', start_color='F8696B', mid_type='percentile', mid_value=50, mid_color='FFEB84', end_type='max', end_color='63BE7B'))
ws.freeze_panes = 'C5'; ws['B5'].comment = Comment('칭찬 도장 10개', '담임'); ws['B6'].hyperlink = 'https://openduru.com'
ws.column_dimensions['J'].hidden = True; ws.row_dimensions[15].hidden = True

s2 = wb.create_sheet('그림과 차트'); s2.sheet_view.showGridLines = False; s2.sheet_properties.tabColor = '00B050'
s2.append(['달', '책 읽은 수', '걸은 수']); [s2.append([f'{m}월', 20 + m * 7 % 23, 40 - m * 3 % 17]) for m in range(3, 9)]
for kind, at, title in [(BarChart, 'E2', '책 읽은 수'), (LineChart, 'E18', '달마다 바뀐 것'), (PieChart, 'N2', '달마다 나눈 몫')]:
    ch = kind(); ch.title = title; ch.width, ch.height = 14, 7
    ch.add_data(Reference(s2, min_col=2, max_col=2 if kind is PieChart else 3, min_row=1, max_row=7), titles_from_data=True); ch.set_categories(Reference(s2, min_col=1, min_row=2, max_row=7)); s2.add_chart(ch, at)
img = Image(io.BytesIO(png(160, 100))); s2.add_image(img, 'A10')
wb.create_sheet('숨긴 시트').sheet_state = 'hidden'
wb.save(f'{out}/성적표.xlsx')

import msoffcrypto
from msoffcrypto.format.ooxml import OOXMLFile
with open(f'{out}/성적표.xlsx', 'rb') as f, open(f'{out}/암호.xlsx', 'wb') as g: OOXMLFile(f).encrypt('비밀1234', g)

x = xlwt.Workbook(encoding='utf-8'); s = x.add_sheet('옛 엑셀')
head = xlwt.easyxf('font: name 굴림, bold on, height 280, colour white; pattern: pattern solid, fore_colour dark_blue; align: horiz center, vert center; borders: left thin, right thin, top thin, bottom medium')
body = xlwt.easyxf('borders: left thin, right thin, top thin, bottom thin'); day = xlwt.easyxf('borders: left thin, right thin, top thin, bottom thin', num_format_str='yyyy-mm-dd'); won = xlwt.easyxf('borders: left thin, right thin, top thin, bottom thin', num_format_str='"₩"#,##0')
s.write_merge(0, 0, 0, 2, '체험 학습비 납부', head)
for r, n in enumerate(NAMES): s.write(r + 1, 0, n, body); s.write(r + 1, 1, datetime.date(2026, 4, 1 + r), day); s.write(r + 1, 2, 15000 + r * 500, won)
s.col(0).width = 256 * 14; s.col(1).width = 256 * 14; s.col(2).width = 256 * 16; s.row(0).height_mismatch = True; s.row(0).height = 600
s.set_panes_frozen(True); s.set_horz_split_pos(1); x.save(f'{out}/옛엑셀.xls')

subprocess.run(['soffice', '--headless', '--convert-to', 'ods', '--outdir', out, f'{out}/옛엑셀.xls'], check=True, stdout=subprocess.DEVNULL)
# 업무 시스템이 내주는 '이름만 .xls'인 웹 표
open(f'{out}/웹표.xls', 'wb').write('<html><head><meta charset="euc-kr"><style>.t{background:#ddebf7;font-weight:bold}</style></head><body><table border="1"><tr><th colspan="2" class="t">학생 명단</th><th>전화</th></tr><tr><td rowspan="2">6-1</td><td>김하늘</td><td style="mso-number-format:\'\\@\'">0101</td></tr><tr><td>이바다</td><td>02&amp;03<script>alert(1)</script></td></tr></table></body></html>'.encode('cp949'))
