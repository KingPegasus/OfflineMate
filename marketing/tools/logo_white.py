"""Make the white logo for the feature graphic from the app icon.

    python tools/logo_white.py            (from marketing/)

Reads ../assets/icon.png (a blue bubble and lock on dark navy) and writes video/feature-logo.png: the same shape in
white on a transparent background, cropped to the logo. Run it again whenever the icon changes.
"""
from pathlib import Path

import numpy as np
from PIL import Image

here = Path(__file__).resolve().parent
icon = Image.open(here.parent.parent / "assets" / "icon.png").convert("RGB")
rgb = np.asarray(icon).astype(float)
background = np.median(rgb.reshape(-1, 3), axis=0)
# How much bluer than the background each pixel is: 0 on the navy, 1 on the bright blue logo.
strength = np.clip((rgb[..., 2] - background[2]) / (255 - background[2]), 0, 1)
alpha = (np.clip((strength - 0.15) / 0.5, 0, 1) * 255).astype(np.uint8)
logo = Image.new("RGBA", icon.size, (255, 255, 255, 0))
logo.putalpha(Image.fromarray(alpha))
box = logo.getbbox()
if box is None:
    raise SystemExit("No logo found: the icon's logo must be brighter blue than its background.")
logo = logo.crop(box)
out = here.parent / "video" / "feature-logo.png"
logo.save(out)
print(f"wrote {out} ({logo.width}x{logo.height})")
