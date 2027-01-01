#!/usr/bin/env python3
"""글꼴마다 "모든 글자"(KS X 1001, 한글 음절 전체, 라틴·기호)를 담은 DOCX를 만든다.

사용: python3 word-width-docs.py <빈 폴더>
이 문서들을 글꼴이 깔린 PC의 워드에서 PDF로 내보낸 뒤 word-width-table.py로 폭을 읽는다(클린룸: 출력물만 잰다).
문서와 PDF는 저장소에 넣지 않는다.
"""
import sys, zipfile
from xml.sax.saxutils import escape
out = sys.argv[1]
ks = [bytes([a, b]).decode('euc-kr', 'ignore') for a in range(0xA1, 0xFE) for b in range(0xA1, 0xFF)]
chars = [chr(c) for c in [*range(0x21, 0x7F), *range(0xA1, 0x180), *range(0x2010, 0x2027), *range(0x3041, 0x3097), *range(0x30A1, 0x30FB), *range(0x3131, 0x318F), *range(0xFF01, 0xFF5F), *range(0xAC00, 0xD7A4)]] + [c for c in ks if len(c) == 1]
chars = [c for c in dict.fromkeys(chars) if c.isprintable()]
FONTS = [('맑은 고딕', 0), ('맑은 고딕', 1), ('바탕', 0), ('바탕체', 0), ('굴림', 0), ('굴림체', 0), ('돋움', 0), ('돋움체', 0), ('궁서', 0), ('궁서체', 0), ('나눔고딕', 0), ('나눔고딕', 1),
         ('새굴림', 0), ('Arial', 0), ('Calibri', 0), ('Cambria', 0), ('Times New Roman', 0), ('Verdana', 0), ('Tahoma', 0), ('Georgia', 0), ('Segoe UI', 0), ('Consolas', 0), ('Comic Sans MS', 0), ('Arial Narrow', 0)]
NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
for font, bold in FONTS:
    hangul_font = not font.isascii()
    use = chars if hangul_font else [c for c in chars if ord(c) < 0x2030]
    rpr = f'<w:rPr><w:rFonts w:ascii="{font}" w:hAnsi="{font}" w:eastAsia="{font}" w:cs="{font}"{" w:hint=\"eastAsia\"" if hangul_font else ""}/>{"<w:b/>" if bold else ""}<w:sz w:val="20"/></w:rPr>'
    paras = ['a b 가 나'] + [''.join(use[i:i + 40]) for i in range(0, len(use), 40)]
    body = ''.join(f'<w:p><w:pPr><w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/></w:pPr><w:r>{rpr}<w:t xml:space="preserve">{escape(p)}</w:t></w:r></w:p>' for p in paras)
    with zipfile.ZipFile(f'{out}/{font}{"-굵게" if bold else ""}.docx', 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr('word/document.xml', f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document {NS}><w:body>{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>')
print(len(FONTS), '문서, 한글 글꼴 글자', len(chars))
