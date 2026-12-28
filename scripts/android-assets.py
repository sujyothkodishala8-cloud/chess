"""Generates the Android launcher icons and splash screens for Chess Lab.

Renders the same navy gradient + white knight used by the web favicon (public/favicon.svg)
into every mipmap density and the drawable splash images. Run from the repo root:

    python scripts/android-assets.py

Requires Pillow and the Windows fonts Segoe UI Symbol (knight glyph) / Segoe UI Bold.
"""

from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")

SYMBOL_FONT = r"C:\Windows\Fonts\seguisym.ttf"
BOLD_FONT = r"C:\Windows\Fonts\segoeuib.ttf"

GRADIENT_START = (0x1F, 0x55, 0x96)
GRADIENT_END = (0x07, 0x1B, 0x36)
NAVY = (0x07, 0x18, 0x30)
LIGHT_BLUE = (0x6E, 0xA8, 0xEB)
TAGLINE = (0x9F, 0xC1, 0xEA)

DENSITIES = {
    "mdpi": 1.0,
    "hdpi": 1.5,
    "xhdpi": 2.0,
    "xxhdpi": 3.0,
    "xxxhdpi": 4.0,
}


def diagonal_gradient(width: int, height: int) -> Image.Image:
    base = Image.new("RGB", (64, 64))
    px = base.load()
    for y in range(64):
        for x in range(64):
            t = (x + y) / 126.0
            px[x, y] = tuple(round(GRADIENT_START[i] + (GRADIENT_END[i] - GRADIENT_START[i]) * t) for i in range(3))
    return base.resize((width, height), Image.LANCZOS)


def knight(size_px: int) -> Image.Image:
    """White chess knight glyph, cropped to its ink and scaled to fit size_px."""
    canvas = 1024
    font = ImageFont.truetype(SYMBOL_FONT, 860)
    layer = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    ImageDraw.Draw(layer).text((canvas // 2, canvas // 2), "\u265E", font=font, fill=(255, 255, 255, 255), anchor="mm")
    layer = layer.crop(layer.getbbox())
    w, h = layer.size
    scale = size_px / max(w, h)
    return layer.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)


def rounded_icon(size: int, round_shape: bool) -> Image.Image:
    ss = 4  # supersampling for smooth edges
    big = size * ss
    gradient = diagonal_gradient(big, big).convert("RGBA")
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    if round_shape:
        draw.ellipse((0, 0, big - 1, big - 1), fill=255)
    else:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=round(big * 0.24), fill=255)
    icon = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    icon.paste(gradient, (0, 0), mask)

    # Subtle light-blue inner outline, matching the favicon.
    outline = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    od = ImageDraw.Draw(outline)
    inset = max(1, round(big * 0.055))
    width = max(1, round(big * 0.032))
    if round_shape:
        od.ellipse((inset, inset, big - 1 - inset, big - 1 - inset), outline=(*LIGHT_BLUE, 115), width=width)
    else:
        r = round(big * 0.19)
        od.rounded_rectangle((inset, inset, big - 1 - inset, big - 1 - inset), radius=r, outline=(*LIGHT_BLUE, 115), width=width)
    icon = Image.alpha_composite(icon, Image.composite(outline, Image.new("RGBA", (big, big), (0, 0, 0, 0)), mask))

    mark = knight(round(big * 0.62))
    icon.alpha_composite(mark, ((big - mark.width) // 2, (big - mark.height) // 2 + round(big * 0.005)))
    return icon.resize((size, size), Image.LANCZOS)


def adaptive_foreground(size: int) -> Image.Image:
    """Transparent foreground for the adaptive icon (knight inside the 66/108 safe zone)."""
    ss = 4
    big = size * ss
    layer = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    mark = knight(round(big * 0.46))
    layer.alpha_composite(mark, ((big - mark.width) // 2, (big - mark.height) // 2))
    return layer.resize((size, size), Image.LANCZOS)


def splash(width: int, height: int) -> Image.Image:
    ss = 2
    w, h = width * ss, height * ss
    img = Image.new("RGBA", (w, h), (*NAVY, 255))

    short = min(w, h)
    badge_size = round(short * 0.30)
    badge = rounded_icon(badge_size, round_shape=False)
    cx = w // 2
    cy = round(h * 0.45)
    img.alpha_composite(badge, (cx - badge_size // 2, cy - badge_size // 2))

    draw = ImageDraw.Draw(img)
    title_size = round(short * 0.085)
    title_font = ImageFont.truetype(BOLD_FONT, title_size)
    tagline_size = round(short * 0.036)
    tagline_font = ImageFont.truetype(BOLD_FONT, tagline_size)

    title_y = cy + badge_size // 2 + round(short * 0.075)
    draw.text((cx, title_y), "Chess Lab", font=title_font, fill=(255, 255, 255, 255), anchor="mm")
    draw.text((cx, title_y + round(title_size * 1.15)), "Play. Learn. Improve.", font=tagline_font, fill=(*TAGLINE, 255), anchor="mm")
    return img.resize((width, height), Image.LANCZOS)


def save(img: Image.Image, *parts: str) -> None:
    path = os.path.join(RES, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "PNG", optimize=True)
    print("wrote", os.path.relpath(path, ROOT), img.size)


def main() -> None:
    for name, scale in DENSITIES.items():
        folder = f"mipmap-{name}"
        save(rounded_icon(round(48 * scale), round_shape=False), folder, "ic_launcher.png")
        save(rounded_icon(round(48 * scale), round_shape=True), folder, "ic_launcher_round.png")
        save(adaptive_foreground(round(108 * scale)), folder, "ic_launcher_foreground.png")

    portrait = {"mdpi": (320, 480), "hdpi": (480, 800), "xhdpi": (720, 1280), "xxhdpi": (960, 1600), "xxxhdpi": (1280, 1920)}
    for name, (width, height) in portrait.items():
        save(splash(width, height), f"drawable-port-{name}", "splash.png")
        save(splash(height, width), f"drawable-land-{name}", "splash.png")
    save(splash(480, 320), "drawable", "splash.png")


if __name__ == "__main__":
    main()
