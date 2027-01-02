#!/usr/bin/env python3
"""Buat thumbnail WebP ringan untuk semua sampul di covers/.
Hasil: covers/thumb/<nama-file>.webp (lebar 480 px). Sampul yang sudah punya
thumbnail lebih baru dari aslinya dilewati. Dijalankan otomatis oleh GitHub Actions.
"""
import os, sys
from PIL import Image, ImageOps
from to_srgb import to_srgb

SRC, DST, WIDTH, QUALITY = 'covers', 'covers/thumb', 480, 76
# Gambar pratinjau tautan (WhatsApp, Facebook, dll.): JPG 600 px, ringan
OG_DST, OG_WIDTH, OG_QUALITY = 'covers/og', 600, 80
os.makedirs(DST, exist_ok=True); os.makedirs(OG_DST, exist_ok=True)
made = 0
for name in sorted(os.listdir(SRC)):
    if not name.lower().endswith(('.jpg', '.jpeg', '.png', '.webp')):
        continue
    src = os.path.join(SRC, name)
    dst = os.path.join(DST, os.path.splitext(name)[0] + '.webp')
    og = os.path.join(OG_DST, os.path.splitext(name)[0] + '.jpg')
    fresh = lambda p: os.path.exists(p) and os.path.getmtime(p) >= os.path.getmtime(src)
    if fresh(dst) and fresh(og):
        continue
    try:
        im = ImageOps.exif_transpose(Image.open(src))
        if im.mode in ('RGBA', 'LA', 'P'):
            bg = Image.new('RGB', im.size, 'white')
            im = im.convert('RGBA'); bg.paste(im, mask=im.split()[-1]); im = bg
        else:
            im = to_srgb(im)
        o = im.resize((OG_WIDTH, round(im.height * OG_WIDTH / im.width)), Image.LANCZOS) if im.width > OG_WIDTH else im
        o.save(og, 'JPEG', quality=OG_QUALITY, optimize=True, progressive=True)
        if im.width > WIDTH:
            im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=QUALITY, method=6)
        made += 1
    except Exception as e:
        print('Gagal:', name, e, file=sys.stderr)
print(f'{made} thumbnail dibuat')
