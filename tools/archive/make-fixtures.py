#!/usr/bin/env python3
"""압축 시험 파일을 만든다: python3 tools/archive/make-fixtures.py tests/fixtures/archive
필요한 것: pip install py7zr pyzipper, Info-ZIP zip. 모두 여기서 지어낸 글이라 저작권이 없다.
EGG·ALZ는 형식 설명대로 직접 적는다(알집이 만든 파일은 아니다)."""
import bz2, gzip, io, lzma, os, struct, subprocess, sys, tarfile, tempfile, zipfile, zlib

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
KO = '과제 묶음/1반 김하늘.txt'
FILES = [(KO, ('가나다라마바사 ' * 300).encode()), ('과제 묶음/붙임1. 계획(안).csv', '이름,점수\n하늘,90\n'.encode()), ('빈 파일.txt', b'')]
def save(name, data):
    with open(os.path.join(out, name), 'wb') as f: f.write(data)
crc = lambda b: zlib.crc32(b) & 0xffffffff
def raw_deflate(b):
    c = zlib.compressobj(9, zlib.DEFLATED, -15); return c.compress(b) + c.flush()

def zip_raw(items, lie=None):
    """이름을 바이트 그대로 적는 ZIP(옛 윈도우 프로그램처럼 유니코드 표시 없음). lie: 적을 거짓 크기"""
    body, cen = b'', b''
    for name, data in items:
        z, size = raw_deflate(data), lie or len(data)
        head = struct.pack('<HHHHHIIIHH', 20, 0, 8, (9 << 11) | (30 << 5), (46 << 9) | (3 << 5) | 2, crc(data), len(z), size, len(name), 0)
        cen += b'PK\1\2' + struct.pack('<H', 20) + head + struct.pack('<HHHII', 0, 0, 0, 0, len(body)) + name
        body += b'PK\3\4' + head + name + z
    return body + cen + b'PK\5\6' + struct.pack('<HHHHIIH', 0, 0, len(items), len(items), len(cen), len(body), 0)

save('cp949.zip', zip_raw([(n.encode('cp949'), d) for n, d in FILES]))
import unicodedata
save('mac.zip', zip_raw([(unicodedata.normalize('NFD', n).encode(), d) for n, d in FILES]))
save('escape.zip', zip_raw([(b'../../evil.txt', b'x'), (b'C:\\Windows\\evil.txt', b'x'), (b'/etc/evil', b'x'), (b'ok/con.txt', b'x'), (b'a.txt', b'1'), (b'A.TXT', b'2'), (b'run.exe', b'MZ')]))
save('bomb.zip', zip_raw([(b'bomb.bin', bytes(8 << 20))]))
save('liar.zip', zip_raw([(b'liar.bin', bytes(1 << 20))], lie=100))

with tempfile.TemporaryDirectory() as d:
    for n, b in FILES:
        p = os.path.join(d, n); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(b); os.utime(p, (1772411400, 1772411400))
    names = [n for n, _ in FILES]
    subprocess.run(['zip', '-q', '-X', '-P', 'pw1234', '-r', 'l.zip', *names], cwd=d, check=True)
    save('oldlock.zip', open(os.path.join(d, 'l.zip'), 'rb').read())
    import pyzipper, py7zr
    b = io.BytesIO()
    with pyzipper.AESZipFile(b, 'w', compression=pyzipper.ZIP_DEFLATED, encryption=pyzipper.WZ_AES) as z:
        z.setpassword('비밀1234'.encode())
        for n, x in FILES: z.writestr(n, x)
    save('aes.zip', b.getvalue())
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_LZMA) as z: z.writestr(*FILES[0])
    save('lzma.zip', b.getvalue())
    for name, kw in [('plain.7z', {}), ('locked.7z', {'password': 'pw1234'}), ('hidden.7z', {'password': 'pw1234', 'header_encryption': True})]:
        p = os.path.join(d, name)
        with py7zr.SevenZipFile(p, 'w', **kw) as z:
            for n in names: z.write(os.path.join(d, n), n)
        save(name, open(p, 'rb').read())
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode='w') as t:
        for n in names: t.add(os.path.join(d, n), n)
        l = tarfile.TarInfo('바로가기'); l.type = tarfile.SYMTYPE; l.linkname = '/etc/passwd'; t.addfile(l)
    tar = b.getvalue()
save('plain.tar.gz', gzip.compress(tar, 9, mtime=0)); save('plain.tar.xz', lzma.compress(tar)); save('plain.tbz2', bz2.compress(tar))
save('자료.csv.gz', gzip.compress(FILES[1][1], mtime=0))

def lzh():
    o = b''
    for n, d in FILES:
        if not d: continue
        name = n.replace('/', '\\').encode('cp949')
        c = 0
        for x in d:
            c ^= x
            for _ in range(8): c = (c >> 1) ^ 0xA001 if c & 1 else c >> 1
        h = b'-lh0-' + struct.pack('<IIIBB', len(d), len(d), ((46 << 9) | (3 << 5) | 2) << 16 | (9 << 11) | (30 << 5), 0x20, 0) + bytes([len(name)]) + name + struct.pack('<H', c)
        o += bytes([len(h), sum(h) & 255]) + h + d
    return o + b'\0'
save('plain.lzh', lzh())

def cab():
    names = [(n.replace('/', '\\').encode('cp949') + b'\0', d) for n, d in FILES[:2]]
    data = b''.join(d for _, d in names); blocks, prev = b'', b''
    for i in range(0, len(data), 1500): # 토막마다 앞 토막을 사전으로 쓴다
        part = data[i:i + 1500]; c = zlib.compressobj(9, zlib.DEFLATED, -15, zdict=prev) if prev else zlib.compressobj(9, zlib.DEFLATED, -15)
        z = b'CK' + c.compress(part) + c.flush(); blocks += struct.pack('<IHH', 0, len(z), len(part)) + z; prev = part
    files, off = b'', 0
    for n, d in names: files += struct.pack('<IIHHHH', len(d), off, 0, (46 << 9) | (3 << 5) | 2, (9 << 11) | (30 << 5), 0x20) + n; off += len(d)
    at = 36 + 8 + len(files)
    return b'MSCF' + struct.pack('<IIIIIBBHHHHH', 0, at + len(blocks), 0, 44, 0, 3, 1, 1, len(names), 0, 0, 0) + struct.pack('<IHH', at, -(-len(data) // 1500), 1) + files + blocks
save('plain.cab', cab())

def alz(cut=None):
    o = b'ALZ\1' + struct.pack('<I', 10)
    for n, d in FILES:
        z = raw_deflate(d); name = n.replace('/', '\\').encode('cp949')
        o += b'BLZ\1' + struct.pack('<HBIBB', len(name), 0x20, ((46 << 9) | (3 << 5) | 2) << 16 | (9 << 11) | (30 << 5), 0x40, 0) + struct.pack('<BBIII', 2, 0, crc(d), len(z), len(d)) + name + z
    return o + b'CLZ\1' + bytes(12) + b'CLZ\2'
a = alz(); save('plain.alz', a)
save('split.alz', a[:90] + b'\0' * 16); save('split.a00', b'ALZ\1' + bytes(4) + a[90:])

def egg(solid=False):
    END = struct.pack('<I', 0x08E28222); sub = lambda sig, b, flag=0: struct.pack('<IBH', sig, flag, len(b)) + b
    head = lambda i, p, n, s: b'EGGA' + struct.pack('<HII', 0x100, i, 0) + (sub(0x24F5A262, struct.pack('<II', p, n)) if p or n else b'') + (sub(0x24E5A060, b'') if s else b'') + END
    body = b''
    for i, (n, d) in enumerate(FILES):
        body += struct.pack('<IIQ', 0x0A8590E3, i, len(d)) + sub(0x0A8591AC, n.encode()) + sub(0x2C86950B, struct.pack('<QB', (1772411400 + 11644473600) * 10**7, 0)) + END
        if d:
            z = raw_deflate(d); body += struct.pack('<IBBIII', 0x02B50C13, 1, 0, len(d), len(z), crc(d)) + END + z
    return head, body + END
h, body = egg(); save('plain.egg', h(7, 0, 0, False) + body)
save('split.vol1.egg', h(7, 0, 8, False) + body[:200]); save('split.vol2.egg', h(8, 7, 0, False) + body[200:])
