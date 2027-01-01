#!/usr/bin/env python3
"""설치 프로그램 그림(NSIS) 만들기. 브랜드 지침(docs/BRAND.md)의 색(솔숲 #17483B, 크림 #F7F1E3, 귤 #FF9F43)과 앱 아이콘을 쓴다.

 sidebar*.bmp: 환영·마침 화면 왼쪽 그림 / header*.bmp: 나머지 화면 위 머리 그림
 -100·125·150·175·200: 화면 배율. hooks.nsh의 OdArtShow가 그 PC의 배율에 맞는 그림을 골라 쓴다(늘려서 흐려지지 않게).

쓰는 법: python src-tauri/nsis/make-art.py [나올 폴더]   (Pillow, npm 패키지 pretendard 필요)
"""
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE
FONTS = HERE / '../../node_modules/pretendard/dist/public/static'
ICON = Image.open(HERE / '../icons/icon.png').convert('RGBA')
# 언어마다 이름과 소개 두 줄(docs/BRAND.md 1절)
KO = ('두루두루', '오픈소스', '파일 오프너')
EN = ('OpenDuru', 'Open-source', 'File Opener')
PINE, PINE_TOP, CREAM, TANGERINE, GRAY = '#17483B', '#1E5A4A', '#F7F1E3', '#FF9F43', '#A9BDB2'


def font(weight, size):
    return ImageFont.truetype(str(FONTS / f'Pretendard-{weight}.otf'), size)


def icon(size):
    return ICON.resize((size, size), Image.LANCZOS)


def sidebar(words, w, h, circles, icon_y, title_y, bar_y, line1_y, line2_y, foot):
    """크게(네 배) 그린 옆 그림. 글 자리 *_y는 글줄 위쪽, foot은 아래에서 잰 글줄 아래쪽."""
    im = Image.linear_gradient('L').resize((w, h), Image.BILINEAR)
    im = Image.composite(Image.new('RGB', (w, h), PINE), Image.new('RGB', (w, h), PINE_TOP), im).convert('RGBA')
    glow = Image.new('RGBA', (w * 2, h * 2))
    draw = ImageDraw.Draw(glow)
    for cx, cy, r in circles:
        draw.ellipse([2 * (cx - r), 2 * (cy - r), 2 * (cx + r), 2 * (cy + r)], fill=CREAM + '0D')
    im.alpha_composite(glow.resize((w, h), Image.LANCZOS))
    im.alpha_composite(icon(264), ((w - 264) // 2, icon_y))
    draw = ImageDraw.Draw(im)
    draw.text((w // 2, title_y), words[0], 'white', font('Bold', 100), anchor='ma')
    draw.rounded_rectangle([(w - 120) // 2, bar_y, (w + 120) // 2, bar_y + 8], 4, TANGERINE)
    draw.text((w // 2, line1_y), words[1], CREAM, font('Medium', 52), anchor='ma')
    draw.text((w // 2, line2_y), words[2], CREAM, font('Medium', 52), anchor='ma')
    draw.text((w // 2, h - foot), 'openduru.com', GRAY, font('Regular', 36), anchor='md')
    return im.convert('RGB')


def header(words, w):
    im = Image.new('RGBA', (w, 228), 'white')
    im.alpha_composite(icon(128), (36, 50))
    ImageDraw.Draw(im).text((192, 140), words[0], PINE, font('Bold', 68), anchor='ls')
    return im.convert('RGB')


def save(im, size, name):
    im.resize(size, Image.LANCZOS).save(OUT / name)


# 영어 화면(NSIS 기본 비율)
side = sidebar(EN, 656, 1256, [(600, 1120, 460), (40, 80, 320)], 184, 524, 692, 756, 832, 56)
head = header(EN, 600)
for p in (100, 125, 150, 175, 200):
    save(side, (164 * p // 100, 314 * p // 100), f'sidebar-{p}.bmp')
    save(head, (150 * p // 100, 57 * p // 100), f'header-{p}.bmp')
save(side, (164, 314), 'sidebar.bmp')
save(head, (150, 57), 'header.bmp')

# 한국어 화면(맑은 고딕 9pt)은 배율마다 윈도우 MapDialogRect의 정수 글자 폭·높이가 달라져 그림 칸의 가로세로 비가 조금씩 다르다.
# 배율마다 실측 비율에 맞춘 큰 그림을 따로 그려 줄이면 어느 배율에서도 아이콘·글자가 늘어나지 않는다.
for p, kw, kh, hw, hh in ((100, 191, 290, 175, 53), (125, 218, 362, 200, 66), (150, 273, 434, 250, 79),
                          (175, 300, 507, 275, 92), (200, 354, 579, 325, 105)):
    w = (1160 * kw + kh // 2) // kh
    save(sidebar(KO, w, 1160, [(w - 60, 1034, 424), (42, 74, 296)], 160, 478, 636, 694, 768, 48), (kw, kh), f'sidebar-ko-{p}.bmp')
    save(header(KO, (228 * hw + hh // 2) // hh), (hw, hh), f'header-ko-{p}.bmp')
print('설치 그림을 만들었습니다:', OUT)
