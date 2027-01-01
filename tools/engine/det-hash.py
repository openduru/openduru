"""엔진 소스의 HashMap·HashSet을 늘 같은 차례로 도는 crate::det_hash의 것으로 바꾼다(패치 0010).

원본을 합칠 때 원본 두 판에 먼저 입히면 이름만 다른 줄에서 부딪치지 않는다. 몇 번 돌려도 결과가 같다.
쓰는 법: python det-hash.py <엔진 폴더>
"""
import pathlib, re, sys

SKIP = ('src/cli/', 'src/bin/')  # 명령줄 도구는 배치와 상관없다
SKIP_FILES = {'src/main.rs', 'src/mcp_serve.rs', 'src/det_hash.rs'}


def grouped(m):
    """use std::collections::{BTreeMap, HashMap}; 를 둘로 나눈다"""
    lead, names = m[1], [n.strip() for n in m[2].split(',') if n.strip()]
    ours = [n for n in names if n in ('HashMap', 'HashSet')]
    rest = [n for n in names if n not in ('HashMap', 'HashSet')]
    if not ours:
        return m[0]
    pack = lambda path, v: f'{lead}use {path}::{v[0]};' if len(v) == 1 and '::' not in v[0] else f'{lead}use {path}::{{{", ".join(v)}}};'
    return '\n'.join([pack('crate::det_hash', ours)] + ([pack('std::collections', rest)] if rest else []))


def convert(s):
    s = re.sub(r'^([ \t]*(?:pub(?:\([^)]*\))? )?)use std::collections::\{([^{}]*)\};', grouped, s, flags=re.M)
    s = re.sub(r'\bstd::collections::(Hash(?:Map|Set))\b', r'crate::det_hash::\1', s)
    s = re.sub(r'\b(Hash(?:Map|Set)(?:::<(?:[^<>]|<(?:[^<>]|<[^<>]*>)*>)*>)?)::new\(\)', r'\1::default()', s)
    for kind, name in (('Map', 'map'), ('Set', 'set')):
        s = re.sub(rf'(?:crate::det_hash::)?\bHash{kind}::with_capacity\(', f'crate::det_hash::{name}_with_capacity(', s)
        s = re.sub(rf'(?:crate::det_hash::)?\bHash{kind}::from\(', f'crate::det_hash::{name}_from(', s)
    return re.sub(r'(Hash(?:Map|Set))::new(?=[),])', r'\1::default', s)  # get_or_insert_with(HashMap::new)


def run(root):
    n = 0
    for f in sorted(root.glob('src/**/*.rs')):
        rel = f.relative_to(root).as_posix()
        if rel.startswith(SKIP) or rel in SKIP_FILES:
            continue
        old = f.read_text(encoding='utf-8')
        # 제 해시를 따로 정한 파일은 이미 차례가 늘 같다
        if 'BuildHasherDefault' in old:
            continue
        new = convert(old)
        if new != old:
            f.write_text(new, encoding='utf-8', newline='\n')
            n += 1
    return n


if __name__ == '__main__':
    print(run(pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.')), '개 파일을 바꿈')
