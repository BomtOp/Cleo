"""Turns whatever someone uploads into two small, clean JPEGs."""
import base64
import binascii
from io import BytesIO

from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError

from ..core.errors import AppError, invalid

BIGGEST = 6 * 1024 * 1024  # bytes, before we shrink it
Image.MAX_IMAGE_PIXELS = 40_000_000  # a small file can unpack into a huge picture; refuse those


def shrink(data: str) -> tuple[bytes, bytes, int, int]:
    """Saving the pixels again drops everything else in the file, including where the photo was taken."""
    if len(data) > BIGGEST * 4 / 3 + 100:
        raise AppError(413, "too_big", "That picture is too big. Try one under 6 MB.")
    try:
        raw = base64.b64decode(data.partition(",")[2] if data.startswith("data:") else data, validate=True)
        img = Image.open(BytesIO(raw), formats=("JPEG", "PNG", "WEBP"))
        if img.width * img.height > Image.MAX_IMAGE_PIXELS:
            raise invalid("That picture is too large to open.")
        img.draft("RGB", (1400, 1400))  # lets a big JPEG open at a smaller size, which keeps memory low
        img = ImageOps.exif_transpose(img)
        if img.mode != "RGB":
            flat = Image.new("RGB", img.size, "white")
            rgba = img.convert("RGBA")
            flat.paste(rgba, mask=rgba.getchannel("A"))
            img = flat
    except (binascii.Error, UnidentifiedImageError, Image.DecompressionBombError, OSError, SyntaxError, ValueError):
        raise invalid("That file isn't a picture we can open. Use a JPEG, PNG or WebP.") from None

    def at_most(side: int, quality: int) -> tuple[bytes, Image.Image]:
        small = img.copy()
        small.thumbnail((side, side))
        out = BytesIO()
        small.save(out, "JPEG", quality=quality, progressive=True)
        return out.getvalue(), small

    full, sized = at_most(1400, 80)
    thumb, _ = at_most(480, 72)
    return full, thumb, sized.width, sized.height


BIGGEST_CLIP = 8 * 1024 * 1024  # about half a minute; longer films belong on YouTube


def read_clip(data: str) -> tuple[bytes, str]:
    """A short video, kept as it came. What it is comes from its first bytes, not its name."""
    if len(data) > BIGGEST_CLIP * 4 / 3 + 200:
        raise AppError(413, "too_big", "That video is too big. Try one under 8 MB, about half a minute.")
    try:
        raw = base64.b64decode(data.partition(",")[2] if data.startswith("data:") else data, validate=True)
    except (binascii.Error, ValueError):
        raise invalid("That video didn't arrive in one piece. Try again.") from None
    if raw[4:8] == b"ftyp":
        return raw, "video/mp4"
    if raw.startswith(b"\x1a\x45\xdf\xa3"):
        return raw, "video/webm"
    raise invalid("Use an MP4, MOV or WebM video.")


def film_cover() -> tuple[bytes, bytes, int, int]:
    """A plain cover with a play sign, for a video that came without a still."""
    img = Image.new("RGB", (960, 540), "#17131F")
    d = ImageDraw.Draw(img)
    d.ellipse((390, 180, 570, 360), fill="#FF9330")
    d.polygon([(455, 225), (455, 315), (530, 270)], fill="#17131F")
    out = BytesIO()
    img.save(out, "JPEG", quality=80)
    return out.getvalue(), out.getvalue(), 960, 540
