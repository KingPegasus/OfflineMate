"""Make every app, store and website icon from one file: assets/logo-mark.png (the bubble and lock, white on transparent).

    python tools/make_icons.py            (from marketing/)

The icon matches the feature graphic: the white mark on a 3D blue orb (a gradient lit from the top left, a soft warm
shadow and a thin white ring) on solid yellow (#ffcf3f). Chosen by the owner on 2026-12-04 over a flat version, a pale
glow and a yellow orb on blue. All the shading is inside the artwork: Play and iOS add their own mask and shadow.
Writes:
  ../assets/icon.png                1024, full square, no transparency (iOS and Expo's icon)
  ../assets/adaptive-icon.png       1024 = 108 dp: the orb on transparent, inside Android's safe zone (background: yellow)
  ../assets/adaptive-monochrome.png the mark alone, for Android 13+ themed icons
  ../assets/splash-icon.png         1024, the orb on transparent, without the ring (splash screen)
  ../assets/play-store-listing/store-icon-512.png   512, full square
  ../website/apple-touch-icon.png   180, full square (iOS rounds it)
  ../website/icon-192.png, icon-512.png, offlinemate.png (384), offlinemate-s.png (64), favicon.ico (16, 32, 48):
                                    rounded squares on transparent
  video/feature-logo.png            the mark, for feature.html and promo.html
  video/logo.png                    512 rounded square, for the demo and use-case videos, thumbnails and the social image
Look at the results small too: the mark must stay clear at 16 and 48 px.
"""
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

YELLOW = (255, 207, 63)
ORB = [(0, (90, 155, 255)), (0.55, (31, 94, 240)), (1, (18, 56, 201))]  # feature.html's #orb gradient
SHADOW = (138, 90, 0)  # feature.html's warm drop shadow
ORB_R, MARK_H, RING = 0.44, 0.48, 1.08  # orb radius and mark height (shares of the visible icon), ring radius (x orb)

here = Path(__file__).resolve().parent
root = here.parent.parent
src = Image.open(root / "assets" / "logo-mark.png").convert("RGBA")
src = src.crop(src.getbbox())
mark = Image.new("RGBA", src.size, (255, 255, 255, 0))
mark.putalpha(src.getchannel("A"))  # pure white with the source's alpha
SS = 2  # draw bigger, then shrink, for smooth edges


def fit(m, height):
    return m.resize((round(m.width * height / m.height), round(height)), Image.LANCZOS)


def centre(canvas, m):
    canvas.alpha_composite(m, ((canvas.width - m.width) // 2, (canvas.height - m.height) // 2))
    return canvas


def radial(n, cx, cy, r, stops):
    y, x = np.mgrid[0:n, 0:n]
    d = np.clip(np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / r, 0, 1)
    at, cols = np.array([s[0] for s in stops]), np.array([s[1] for s in stops], float)
    rgb = np.stack([np.interp(d, at, cols[:, k]) for k in range(3)], -1)
    return Image.fromarray(rgb.astype(np.uint8), "RGB").convert("RGBA")


def orb(n, visible=1.0, ring=True):
    """The shadow, orb, ring (unless ring=False) and mark on transparent. visible: the share of the canvas that is the visible icon."""
    v = n * visible
    r, c = v * ORB_R, n / 2
    out = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    sh = Image.new("L", (n, n), 0)
    ImageDraw.Draw(sh).ellipse((c - r, c - r + v * 0.035, c + r, c + r + v * 0.035), fill=int(255 * 0.38))
    shadow = Image.new("RGBA", (n, n), SHADOW + (0,))
    shadow.putalpha(sh.filter(ImageFilter.GaussianBlur(v * 0.03)))
    out.alpha_composite(shadow)
    ball = radial(n, c - 0.28 * r, c - 0.4 * r, 1.6 * r, ORB)
    m = Image.new("L", (n, n), 0)
    ImageDraw.Draw(m).ellipse((c - r, c - r, c + r, c + r), fill=255)
    ball.putalpha(m)
    out.alpha_composite(ball)
    rr = r * RING
    if ring:
        ImageDraw.Draw(out).ellipse((c - rr, c - rr, c + rr, c + rr), outline=(255, 255, 255, 150), width=max(1, round(v * 0.012)))
    return centre(out, fit(mark, v * MARK_H))


def square(size, rounded=0.0, opaque=True):
    big = size * SS
    c = Image.new("RGBA", (big, big), YELLOW + (255,))
    c.alpha_composite(orb(big))
    if rounded:
        m = Image.new("L", (big, big), 0)
        ImageDraw.Draw(m).rounded_rectangle((0, 0, big - 1, big - 1), radius=round(big * rounded), fill=255)
        c.putalpha(m)
    c = c.resize((size, size), Image.LANCZOS)
    return c.convert("RGB") if opaque else c


def shrink(im, size):
    return im.resize((size, size), Image.LANCZOS)


assets, web, video = root / "assets", root / "website", here.parent / "video"
square(1024).save(assets / "icon.png")
# Android shows the middle 72 of 108 dp; the ring (0.475 of the visible width from the centre) stays inside the
# 72 dp circle, so round, squircle and square launchers all show the whole orb (bigger on 2026-12-04, owner's request).
shrink(orb(2048, visible=72 / 108), 1024).save(assets / "adaptive-icon.png")
centre(Image.new("RGBA", (1024, 1024), (255, 255, 255, 0)), fit(mark, 1024 * 72 / 108 * MARK_H)).save(assets / "adaptive-monochrome.png")
# No ring on the splash screen (owner's request, 2026-12-04): the orb alone on the dark background.
shrink(orb(2048, visible=1 / (ORB_R * 2 + 0.06), ring=False), 1024).save(assets / "splash-icon.png")
square(512, opaque=False).save(assets / "play-store-listing" / "store-icon-512.png")  # 32-bit PNG, fully opaque
square(180).save(web / "apple-touch-icon.png")
for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("offlinemate.png", 384), ("offlinemate-s.png", 64)):
    square(size, rounded=0.22, opaque=False).save(web / name, optimize=True)
fav = [square(s, rounded=0.22, opaque=False) for s in (48, 32, 16)]
fav[0].save(web / "favicon.ico", sizes=[(48, 48), (32, 32), (16, 16)], append_images=fav[1:])
shutil.copy(assets / "logo-mark.png", video / "feature-logo.png")
square(512, rounded=0.22, opaque=False).save(video / "logo.png")
print("wrote the icons")
