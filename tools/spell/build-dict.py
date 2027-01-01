"""맞춤법 검사에 쓰는 낱말 사전을 만든다: 국립국어원 표준국어대사전·한국어기초사전 XML → public/spell/ko.dic

쓰는 법: python -I tools/spell/build-dict.py 표준국어대사전_폴더 한국어기초사전_폴더
자료: 두 사전의 "사전 전체 내려받기" XML (CC BY-SA 2.0 KR). 표제어·품사·활용·'→' 가리킴만 뽑고
뜻풀이·용례·발음은 넣지 않는다. 만든 파일도 같은 조건(CC BY-SA 2.0 KR)을 따른다(public/spell/README.txt).

꼴(gzip 안의 글): 갈래마다 빈 줄로 나누고, 낱말은 차례대로 늘어놓고 앞 낱말과 같은 앞부분은 길이만 적는다.
  1 낱말: 같은길이(36진수 한 글자) 뒷부분 TAB 표시(16진수)   2 용언: 어간 TAB 갈래(v a)·활용(p s d l r h u)·흔함(c)
  3 표준어가 아닌 말: 틀린 말 TAB 맞는 말 TAB 품사
"""
import gzip, os, re, sys
import xml.etree.ElementTree as ET

FLAG = dict(noun=1, bound=2, pron=4, num=8, det=16, adv=32, excl=64, ha=128, haa=256, doe=512, geori=1024, seu=2048, rop=4096, common=8192, rare=16384, loan=32768, name=65536, suffix=0)
POS = {'명사': 'noun', '의존 명사': 'bound', '대명사': 'pron', '수사': 'num', '관형사': 'det', '부사': 'adv', '감탄사': 'excl'}
NAME = {'인명', '지명', '책명', '고유명 일반'}
JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
std, krd = sys.argv[1], sys.argv[2]
clean = lambda w: re.sub(r'[-^ㆍ·]', '', re.sub(r'\d+$', '', w or '')).strip()
hangul = lambda w: bool(re.fullmatch('[가-힣]+', w))
words, verbs, wrong = {}, {}, {}

# 한국어기초사전: 흔히 쓰는 말의 표시로만 쓴다
common = {}
for fn in sorted(os.listdir(krd)):
    # 자료에 XML로 읽히지 않는 글자가 섞여 있어 필요한 줄만 골라 읽는다
    for ent in open(os.path.join(krd, fn), encoding='utf8', errors='replace').read().split('<LexicalEntry ')[1:]:
        get = lambda k: (re.search(f'att="{k}" val="([^"]*)"', ent) or [0, ''])[1]
        w = clean(get('writtenForm'))
        if get('lexicalUnit') == '단어' and hangul(w): common.setdefault(w, set()).add(get('partOfSpeech'))

def conj(stem, forms):
    """활용 갈래. 자료에 적힌 '-어' 꼴과 '-으니' 꼴을 보고 정한다"""
    j, v = (ord(stem[-1]) - 0xAC00) % 28, (ord(stem[-1]) - 0xAC00) % 588 // 28
    a, n = (forms + ['', ''])[:2]
    b = JONG[j]
    if not a:
        return 'p' if stem[-1] in '답롭럽' and j else 'r' if stem[-1] == '르' else 'h' if b == 'ㅎ' and stem[-1] in '렇갛맣얗랗덯떻' else ''
    kept = a.startswith(stem)
    if b == 'ㅂ' and not kept: return 'p'
    if b == 'ㅅ' and not kept: return 's'
    if b == 'ㄷ' and not kept: return 'd'
    if b == 'ㅎ' and not kept: return 'h'
    if stem[-1] == '르' and not j and len(stem) > 1: # 이르러(러) · 흘러(르) · 따라·치러(그대로)
        return 'l' if a.startswith(stem + '러') else 'r' if a[len(stem) - 2:len(stem) - 1] == chr(ord(stem[-2]) + 8) else ''
    if stem == '푸': return 'u'
    return ''

for fn in sorted(os.listdir(std)):
    for _, it in ET.iterparse(os.path.join(std, fn)):
        if it.tag != 'item': continue
        info = it.find('word_info')
        raw, unit = info.findtext('word'), info.findtext('word_unit')
        w = clean(raw)
        forms = [clean(c.findtext('conjugation')) for c in info.iter('conjugation_info')]
        if unit == '단어' and hangul(w):
            for p in info.iter('pos_info'):
                pos = p.findtext('pos') or ''
                sense = [(s.findtext('definition') or '', {c.text for c in s.iter('cat')} - {'없음'}) for s in p.iter('sense_info')]
                if not sense: continue
                to = re.match(r'→ ?([^.]+?)\.?$', sense[0][0].strip())
                cats = set().union(*(c for _, c in sense))
                verb = pos in ('동사', '형용사', '보조 동사', '보조 형용사') and w.endswith('다')
                if to:
                    t = clean(re.sub(r'「\d+」', '', to.group(1)))
                    if hangul(t) and t != w and not cats & NAME: wrong.setdefault(w, (t, 'v' if verb else 'n'))
                    continue
                old = all(re.search(r'옛말|예스럽게|북한어|방언|전 용어|이전 말', d) for d, _ in sense)
                if verb:
                    stem = w[:-1]
                    kind = 'a' if '형용사' in pos else 'v'
                    com = bool(common.get(w, set()) & {'동사', '형용사', '보조 동사', '보조 형용사'})
                    for end, fl in (('하', 'haa' if kind == 'a' else 'ha'), ('되', 'doe'), ('거리', 'geori'), ('대', 'geori'), ('스럽', 'seu'), ('롭', 'rop')):
                        if stem.endswith(end) and len(stem) > len(end) + (end == '대') and ('-' + end in raw or end in ('거리', '스럽')):
                            root = stem[:-len(end)]
                            words[root] = words.get(root, 0) | FLAG[fl] | (FLAG['common'] if com and fl != 'geori' and root in common else 0)
                            break
                    else:
                        verbs.setdefault((stem, kind), [set(), False])
                        verbs[stem, kind][0].add(conj(stem, forms)); verbs[stem, kind][1] |= com
                elif pos in POS:
                    f = FLAG[POS[pos]]
                    if w in common: f |= FLAG['common']
                    elif old or all(c for _, c in sense): f |= FLAG['rare']
                    if info.findtext('word_type') == '외래어': f |= FLAG['loan']
                    if cats and cats <= NAME: f |= FLAG['name']
                    if w in words and not f & FLAG['rare']: words[w] &= ~FLAG['rare']
                    elif w in words and words[w] & 127 and not words[w] & FLAG['rare']: f &= ~FLAG['rare']
                    words[w] = words.get(w, 0) | f
        it.clear()

for w, ps in common.items():
    if w in wrong and w not in words: continue # 기초사전에는 표준어가 아닌 말도 올라 있다
    for p in ps:
        if p in POS and not words.get(w, 0) & FLAG[POS[p]]: words[w] = words.get(w, 0) | FLAG[POS[p]] | FLAG['common']
ok = lambda w: w in words and words[w] & 127 or w.endswith('다') and ((w[:-1], 'v') in verbs or (w[:-1], 'a') in verbs or w.endswith(('하다', '되다', '거리다', '대다', '스럽다', '롭다')) and re.sub('(하다|되다|거리다|대다|스럽다|롭다)$', '', w) in words)
wrong = {w: t for w, t in wrong.items() if not ok(w) and ok(t[0])}
out, prev = [], ''
D = '0123456789abcdefghijklmnopqrstuvwxyz'
for w in sorted(words):
    n = 0
    while n < min(len(prev), len(w), 35) and prev[n] == w[n]: n += 1
    out.append(f'{D[n]}{w[n:]}\t{words[w]:x}'); prev = w
sec2 = [f"{s}\t{k}{''.join(sorted(c)) if '' not in c else ''.join(sorted(c)) and '-' + ''.join(sorted(c))}{'c' if com else ''}" for (s, k), (c, com) in sorted(verbs.items())]
sec3 = [f'{w}\t{t}\t{p}' for w, (t, p) in sorted(wrong.items())]
text = '\n'.join(out) + '\n\n' + '\n'.join(sec2) + '\n\n' + '\n'.join(sec3)
os.makedirs('public/spell', exist_ok=True)
open('public/spell/ko.dic', 'wb').write(gzip.compress(text.encode(), 9, mtime=0))
print('낱말', len(words), '용언', len(verbs), '비표준', len(wrong), '흔한 말', sum(1 for f in words.values() if f & 8192), '크기', os.path.getsize('public/spell/ko.dic'))
