#!/usr/bin/env python3
"""폴더(또는 파일들)를 zip으로 묶는다. 한글 등 ASCII가 아닌 이름에는 UTF-8 파일 이름 표시(일반 목적 비트 11)를
켜서, 한국어 윈도우(탐색기·.NET ZipFile 기본 CP949)에서도 이름이 깨지지 않게 한다.
Info-ZIP zip은 빌드에 따라 이 비트를 켜지 않는다.

  scripts/zip-utf8.py 출력.zip 폴더          # 폴더 안 내용을 zip 맨 위에
  scripts/zip-utf8.py 출력.zip 파일1 파일2 …  # 파일들을 zip 맨 위에
"""
import os
import sys
import zipfile


def add(z, path, arc):
    if os.path.isdir(path):
        for name in sorted(os.listdir(path)):
            add(z, os.path.join(path, name), f"{arc}/{name}" if arc else name)
    else:
        z.write(path, arc)  # 파이썬 zipfile은 ASCII가 아닌 이름에 비트 11을 켠다


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    out, srcs = sys.argv[1], sys.argv[2:]
    if os.path.exists(out):
        os.remove(out)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        if len(srcs) == 1 and os.path.isdir(srcs[0]):
            add(z, srcs[0], "")
        else:
            for s in srcs:
                add(z, s, os.path.basename(s.rstrip("/")))
    with zipfile.ZipFile(out) as z:
        bad = [i.filename for i in z.infolist() if not i.filename.isascii() and not i.flag_bits & 0x800]
    if bad:
        sys.exit(f"UTF-8 표시가 안 켜진 이름: {bad}")


if __name__ == "__main__":
    main()
