#!/usr/bin/env python3
"""워드 정답 PDF가 실제로 쓴 글꼴(pdffonts)로 문서를 묶는다: 오픈두루에 폭이 같은 무료 글꼴이 있는지.
쓰는 법: python3 -I word-fonts.py <키트 결과 폴더> <결과.json>"""
import glob, json, os, re, subprocess, sys
# rdocx에 든 폭 맞춤 무료 글꼴로 대신할 수 있는 워드 글꼴
METRIC = {'timesnewroman', 'arial', 'calibri', 'cambria', 'couriernew', 'liberationsans', 'liberationserif', 'liberationmono',
          'symbol', 'wingdings', 'georgia'}  # Georgia → Gelasio
KO = re.compile(r'(^H2|^HY|^Yet|malgun|gulim|dotum|batang|gungsuh|hcr|hamchorom|haansoft|hy|hancom|nanum|휴먼|한양|함초롬|맑은|굴림|돋움|바탕|궁서|나눔)', re.I)
JA = re.compile(r'(mincho|msgothic|ms-gothic|ms-pgothic|mspgothic|msuigothic|yugothic|yu ?gothic|meiryo|明朝|ゴシック|游)', re.I)
out = {}
for pdf in sorted(glob.glob(os.path.join(sys.argv[1], '* (워드변환).pdf'))):
    stem = os.path.basename(pdf)[:-len(' (워드변환).pdf')]
    try:
        t = subprocess.run(['pdffonts', pdf], capture_output=True, text=True, errors='replace', timeout=60).stdout
    except Exception:
        continue
    fonts = set()
    for line in t.splitlines()[2:]:
        n = line[:37].strip()
        n = n.split('+', 1)[-1]
        n = re.sub(r'[,-](Bold|Italic|BoldItalic|Regular|BoldMT|ItalicMT|BoldItalicMT|PSMT|MT)$', '', n)
        n = re.sub(r'(PSMT|MT|PS)$', '', n.replace(' ', ''))
        if n: fonts.add(n)
    norm = {re.sub(r'[^a-z0-9가-힣]', '', f.lower()) for f in fonts}
    ko = sorted(f for f in fonts if KO.search(f)); ja = sorted(f for f in fonts if JA.search(f))
    other = sorted(f for f, nf in zip(sorted(fonts), [re.sub(r'[^a-z0-9가-힣]', '', f.lower()) for f in sorted(fonts)]) if nf not in METRIC and f not in ko and f not in ja)
    kind = 'ja' if ja else ('ko' if ko else ('other' if other else 'metric'))
    out[stem] = {'fonts': sorted(fonts), 'kind': kind, 'ko': ko, 'ja': ja, 'other': other}
json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
import collections; print(collections.Counter(v['kind'] for v in out.values()))
c = collections.Counter(f for v in out.values() for f in v['other']); print(c.most_common(15))
