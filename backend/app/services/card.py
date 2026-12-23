"""Pictures for sharing: a wide card that shows up when a link is pasted, and a tall one for stories."""
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image, ImageDraw, ImageFont, ImageOps

from ..core.config import settings

FONTS = Path(__file__).parent.parent / "fonts"
INK, PAPER = "#1B1830", "#FFF4DA"
COLOURS = {"cyan": "#27A8FF", "pink": "#FF6FB1", "yellow": "#FFD23F", "purple": "#A98BFF", "orange": "#FF9330", "green": "#2FB574"}


def _font(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONTS / f"{name}.ttf", size)


def _wrap(d: ImageDraw.ImageDraw, text: str, font, width: int) -> list[str]:
    lines = [""]
    for word in text.split():
        longer = f"{lines[-1]} {word}".strip()
        if d.textlength(longer, font=font) <= width or not lines[-1]:
            lines[-1] = longer
        else:
            lines.append(word)
    return lines


def _title(d, text: str, at: tuple[int, int], width: int, tall: int, biggest: int) -> int:
    """The name as large as it fits. Returns where the next thing can go."""
    for size in range(biggest, 34, -6):
        font = _font("Bangers_400Regular", size)
        lines = _wrap(d, text, font, width)
        if len(lines) * size * 1.02 <= tall and all(d.textlength(x, font=font) <= width for x in lines):
            break
    y = at[1]
    for line in lines[: int(tall // size) or 1]:
        d.text((at[0], y), line, font=font, fill=INK)
        y += int(size * 1.02)
    return y


def draw(name: str, club: str, colour: str, starts_at, price: int, poster: bytes | None, *, story: bool) -> bytes:
    w, h = (1080, 1920) if story else (1200, 630)
    img = Image.new("RGB", (w, h), COLOURS.get(colour, "#FF9330"))
    d = ImageDraw.Draw(img)
    for y in range(20, h, 44):  # the printed dots
        for x in range(20 + (y // 44 % 2) * 22, w, 44):
            r = 3 + 6 * y / h
            d.ellipse((x - r, y - r, x + r, y + r), fill=PAPER)
    t = starts_at.astimezone(ZoneInfo(settings.campus_tz))
    when = f"{t:%A} {t.day} {t:%B}, {t.strftime('%I:%M %p').lstrip('0')}"
    cost = f"₹{price:,}" if price else "Free"

    def box(x0, y0, x1, y1, fill="white"):
        d.rounded_rectangle((x0 + 12, y0 + 12, x1 + 12, y1 + 12), 40, fill=INK)
        d.rounded_rectangle((x0, y0, x1, y1), 40, fill=fill, outline=INK, width=8)

    def picture(x0, y0, x1, y1):
        box(x0, y0, x1, y1)
        art = ImageOps.fit(Image.open(BytesIO(poster)).convert("RGB"), (x1 - x0 - 16, y1 - y0 - 16))
        mask = Image.new("L", art.size)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, *art.size), 32, fill=255)
        img.paste(art, (x0 + 8, y0 + 8), mask)

    small = _font("Figtree_700Bold", 46 if story else 36)
    if story:
        if poster:
            picture(110, 210, w - 110, 1230)
        top = 1290 if poster else 560
        box(80, top, w - 80, top + 440 if poster else top + 700, "white")
        y = _title(d, name, (130, top + 44), w - 260, 190 if poster else 440, 130 if poster else 190)
        lines = [when, f"{club}. {cost}."]
    else:
        left = 60
        if poster:
            picture(50, 45, 440, 573)
            left = 490
        box(left, 85, w - 60, 545)
        y = _title(d, name, (left + 44, 120), w - left - 150, 250, 120)
        lines = [when, f"{club}. {cost}."]
    x = 130 if story else left + 44
    for line in lines:
        y += 12
        for part in _wrap(d, line, small, w - x - 120):
            d.text((x, y), part, font=small, fill=INK)
            y += small.size + 8
    d.text((w - 70, 22 if not story else 90), "Cleo", font=_font("Bangers_400Regular", 54), fill=INK, anchor="ra")
    out = BytesIO()
    img.save(out, "JPEG", quality=84)
    return out.getvalue()
