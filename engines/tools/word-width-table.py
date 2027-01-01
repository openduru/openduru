#!/usr/bin/env python3
"""word-width-docs.py 문서를 워드로 내보낸 PDF에서 한글 글꼴의 글자 폭(em)을 재어 docx/word-widths.json을 고친다.

사용: python3 word-width-table.py <PDF 폴더> <word-widths.json>
- 한글 음절과 가나·한자·전각은 가장 흔한 폭을 "hangul"·"cjk"에 적고, 그와 다른 글자만 "w"에 낱낱이 적는다.
- 예전 표에만 있는 글자와 글꼴은 그대로 둔다.
"""
import collections, json, os, sys
from concurrent.futures import ProcessPoolExecutor

FONTS = {'맑은 고딕': 'MalgunGothic', '맑은 고딕-굵게': 'MalgunGothicBold', '바탕': 'Batang', '바탕체': 'BatangChe', '굴림': 'Gulim', '굴림체': 'GulimChe',
         '돋움': 'Dotum', '돋움체': 'DotumChe', '궁서': 'Gungsuh', '궁서체': 'GungsuhChe', '나눔고딕': 'NanumGothic', '나눔고딕-굵게': 'NanumGothicBold', '새굴림': 'New Gulim'}
# engines/docx/src/lib.rs with_widths의 "cjk" 범위와 같아야 한다
CJK = [(0x3000, 0x30FF), (0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xF900, 0xFAFF), (0xFF01, 0xFF60)]


def measure(job):
    from pdfminer.high_level import extract_pages
    from pdfminer.layout import LTChar
    path, font = job
    seen = collections.defaultdict(collections.Counter)

    def walk(o):
        if isinstance(o, LTChar):
            c = o.get_text()
            if len(c) == 1 and o.size > 0 and o.fontname.split('+')[-1] == font:
                seen[c][round(o.adv / o.size, 4)] += 1
        elif hasattr(o, '__iter__'):
            for x in o: walk(x)

    for page in extract_pages(path): walk(page)
    return font, {c: n.most_common(1)[0][0] for c, n in seen.items()}


if __name__ == '__main__':
    folder, out = sys.argv[1:3]
    table = json.load(open(out, encoding='utf-8'))
    jobs = [(os.path.join(folder, n + '.pdf'), key) for n, key in FONTS.items() if os.path.exists(os.path.join(folder, n + '.pdf'))]
    with ProcessPoolExecutor(8) as ex:
        for key, w in ex.map(measure, jobs):
            usual = lambda ok: collections.Counter(v for c, v in w.items() if ok(c)).most_common(1)[0][0]
            hangul, cjk = usual(lambda c: '가' <= c <= '힣'), usual(lambda c: 0x4E00 <= ord(c) <= 0x9FFF)
            rule = lambda c: hangul if '가' <= c <= '힣' else cjk if any(a <= ord(c) <= b for a, b in CJK) else None
            kept = {c: v for c, v in table.get(key, {}).get('w', {}).items() if c not in w}
            table[key] = {'hangul': hangul, 'cjk': cjk, 'samples': len(w), 'w': {**kept, **{c: v for c, v in w.items() if v != rule(c)}}}
            print(key, '잰 글자', len(w), '한글', hangul, '한자', cjk, '따로 적은 글자', len(table[key]['w']))
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(table, f, ensure_ascii=False, indent=0, sort_keys=True); f.write('\n')
