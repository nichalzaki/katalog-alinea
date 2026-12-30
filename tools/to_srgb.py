"""Konversi gambar ke sRGB dengan manajemen warna (CMYK -> sRGB lewat profil ICC)."""
import io, os
from PIL import Image, ImageCms

_HERE = os.path.dirname(os.path.abspath(__file__))
_SRGB = ImageCms.createProfile('sRGB')
_SWOP = os.path.join(_HERE, 'icc', 'USWebCoatedSWOP.icc')

def to_srgb(im):
    """Kembalikan salinan RGB dengan warna yang dipetakan benar."""
    icc = im.info.get('icc_profile')
    if im.mode == 'CMYK':
        src = ImageCms.ImageCmsProfile(io.BytesIO(icc)) if icc else ImageCms.ImageCmsProfile(_SWOP)
        return ImageCms.profileToProfile(im, src, _SRGB, renderingIntent=ImageCms.Intent.PERCEPTUAL, outputMode='RGB')
    if icc and im.mode in ('RGB', 'L'):
        try:
            return ImageCms.profileToProfile(im.convert('RGB'), ImageCms.ImageCmsProfile(io.BytesIO(icc)), _SRGB, outputMode='RGB')
        except Exception:
            pass
    return im.convert('RGB')
