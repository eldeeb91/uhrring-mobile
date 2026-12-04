"""Draws the app icons into assets/ (needs Pillow: `uv run --with pillow python tools/make_icon.py`).

A ring of coloured LEDs around a dark face with two hands, like the clock itself.
"""
import colorsys
import math
from pathlib import Path

from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent.parent / "assets"
SIZE = 1024
SCALE = 3  # drawn larger, then reduced, for smooth edges
NAVY = (16, 22, 44)
FACE = (10, 14, 30)
LEDS = 24


def hue(i):
    r, g, b = colorsys.hsv_to_rgb(i / LEDS, 0.75, 1.0)
    return int(r * 255), int(g * 255), int(b * 255)


def draw_ring(d, centre, radius, led, shade):
    for i in range(LEDS):
        a = math.radians(i * 360 / LEDS - 90)
        x, y = centre + radius * math.cos(a), centre + radius * math.sin(a)
        colour = (255, 255, 255, 255) if shade == "mono" else hue(i) + (255,)
        d.ellipse([x - led, y - led, x + led, y + led], fill=colour)


def draw_hands(d, centre, length, width, colour):
    for clockwise_from_12, scale in ((305, 0.62), (60, 0.9)):  # hour and minute hand at 10:10
        a = math.radians(clockwise_from_12 - 90)
        tip = (centre + length * scale * math.cos(a), centre + length * scale * math.sin(a))
        d.line([(centre, centre), tip], fill=colour, width=width)
    d.ellipse([centre - width, centre - width, centre + width, centre + width], fill=colour)


def layer(content, background, shade="colour"):
    """The picture at `content` (fraction of the canvas used by the ring), on `background` (None: transparent)."""
    big = SIZE * SCALE
    img = Image.new("RGBA", (big, big), background or (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    c = big / 2
    r = big * content / 2
    if shade != "mono":
        d.ellipse([c - r * 1.12, c - r * 1.12, c + r * 1.12, c + r * 1.12], fill=FACE + (255,))
    draw_ring(d, c, r, big * content * 0.045, shade)
    hand = (255, 255, 255, 255)
    draw_hands(d, c, r * 0.78, int(big * content * 0.035), hand)
    return img.resize((SIZE, SIZE), Image.LANCZOS)


def main():
    icon = layer(0.66, NAVY + (255,)).convert("RGB")  # iOS wants no transparency; it rounds the corners itself
    icon.save(ASSETS / "icon.png")
    layer(0.50, None).save(ASSETS / "android-icon-foreground.png")  # adaptive icons crop to the middle 66 %
    Image.new("RGBA", (SIZE, SIZE), NAVY + (255,)).save(ASSETS / "android-icon-background.png")
    layer(0.50, None, "mono").save(ASSETS / "android-icon-monochrome.png")
    layer(0.50, None).resize((512, 512), Image.LANCZOS).save(ASSETS / "splash-icon.png")
    icon.resize((48, 48), Image.LANCZOS).save(ASSETS / "favicon.png")


if __name__ == "__main__":
    main()
