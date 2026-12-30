#!/usr/bin/env python3
"""Buat thumbnail WebP ringan untuk semua sampul di covers/.
Hasil: covers/thumb/<nama-file>.webp (lebar 480 px). Sampul yang sudah punya
thumbnail lebih baru dari aslinya dilewati. Dijalankan otomatis oleh GitHub Actions.
"""
import os, sys
from PIL import Image, ImageOps
from to_srgb import to_srgb

SRC, DST, WIDTH, QUALITY = 'covers', 'covers/thumb', 480, 76
os.makedirs(DST, exist_ok=True)
made = 0
for name in sorted(os.listdir(SRC)):
    if not name.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')):
        continue
    src = os.path.join(SRC, name)
    dst = os.path.join(DST, os.path.splitext(name)[0] + '.webp')
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        continue
    try:
        im = ImageOps.exif_transpose(Image.open(src))
        if im.mode in ('RGBA', 'LA', 'P'):
            bg = Image.new('RGB', im.size, 'white')
            im = im.convert('RGBA'); bg.paste(im, mask=im.split()[-1]); im = bg
        else:
            im = to_srgb(im)
        if im.width > WIDTH:
            im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=QUALITY, method=6)
        made += 1
    except Exception as e:
        print('Gagal:', name, e, file=sys.stderr)
print(f'{made} thumbnail dibuat')
