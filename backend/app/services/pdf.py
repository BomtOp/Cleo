"""Printed pages: letters, reports, certificates and plain tables, all under the college's own letterhead."""
from datetime import date, datetime
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

import segno
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas
from reportlab.platypus import CondPageBreak, Image, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from ..core.config import settings
from ..models import Institution

FONTS = Path(__file__).parent.parent / "fonts"
for name, file in (("Body", "Figtree_500Medium"), ("Strong", "Figtree_700Bold"), ("Loud", "Bangers_400Regular")):
    pdfmetrics.registerFont(TTFont(name, FONTS / f"{file}.ttf"))
pdfmetrics.registerFontFamily("Body", normal="Body", bold="Strong", italic="Body", boldItalic="Strong")

INK, MUTE, LINE, LEAD, SAND = HexColor("#1B1830"), HexColor("#5B5670"), HexColor("#D9D3C4"), HexColor("#FF9330"), HexColor("#FFF4DA")
TEXT = ParagraphStyle("text", fontName="Body", fontSize=10.5, leading=15.5, textColor=INK, spaceAfter=7)
SMALL = ParagraphStyle("small", TEXT, fontSize=8.8, leading=12, textColor=MUTE, spaceAfter=3)
CELL = ParagraphStyle("cell", TEXT, fontSize=9.2, leading=12.5, spaceAfter=0)
RIGHT = ParagraphStyle("right", CELL, alignment=2)
HEAD = ParagraphStyle("head", CELL, fontName="Strong", textColor=white)
HEAD_RIGHT = ParagraphStyle("head-right", HEAD, alignment=2)
H1 = ParagraphStyle("h1", TEXT, fontName="Strong", fontSize=19, leading=23, spaceAfter=4)
H2 = ParagraphStyle("h2", TEXT, fontName="Strong", fontSize=13, leading=17, spaceBefore=12, spaceAfter=5)
WIDTH = A4[0] - 40 * mm


def local(t: datetime) -> datetime:
    return t.astimezone(ZoneInfo(settings.campus_tz))


def day(t: datetime | date) -> str:
    t = local(t) if isinstance(t, datetime) else t
    return f"{t.day} {t:%B %Y}"


def clock(t: datetime) -> str:
    return local(t).strftime("%I:%M %p").lstrip("0")


def money(n: int) -> str:
    """₹1,20,000, grouped the Indian way."""
    s, sign = str(abs(n)), "-" if n < 0 else ""
    head, tail = s[:-3], s[-3:]
    while len(head) > 2:
        head, tail = head[:-2], f"{head[-2:]},{tail}"
    return f"{sign}₹{head + ',' if head else ''}{tail}"


def p(text, style: ParagraphStyle = TEXT) -> Paragraph:
    """Everything typed by a person is escaped here, so it can't be read as markup."""
    return Paragraph(escape(str(text)).replace("\n", "<br/>"), style)


def table(head: list[str], rows: list[list], widths: list[float], right: tuple[int, ...] = ()) -> Table:
    """Widths are shares of the page. A long table repeats its heading on each page."""
    whole = sum(widths)
    cells = [[p(h, HEAD_RIGHT if i in right else HEAD) for i, h in enumerate(head)]] + [[p(c, RIGHT if i in right else CELL) for i, c in enumerate(r)] for r in rows]
    t = Table(cells, colWidths=[WIDTH * w / whole for w in widths], repeatRows=1)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), INK), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 1), (-1, -1), 0.5, LINE),
                           ("ROWBACKGROUNDS", (0, 1), (-1, -1), [white, SAND]), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5)]))
    return t


def facts(rows: list[tuple[str, str]]) -> Table:
    t = Table([[p(k, SMALL), p(v, CELL)] for k, v in rows if v], colWidths=[38 * mm, WIDTH - 38 * mm])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (0, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))
    return t


def pictures(photos: list[tuple[bytes, str]]) -> list:
    """Two to a row, each kept whole."""
    box, out = (WIDTH - 8 * mm) / 2, []
    cells = []
    for data, caption in photos:
        w, h = ImageReader(BytesIO(data)).getSize()
        by = min(box / w, 62 * mm / h)
        cells.append([Image(BytesIO(data), w * by, h * by), p(caption, SMALL)])
    for i in range(0, len(cells), 2):
        row = cells[i:i + 2]
        t = Table([[c for c in row] + [""] * (2 - len(row))], colWidths=[box + 4 * mm] * 2)
        t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        out.append(t)
    return out


def signatures(names: list[tuple[str, str]]) -> KeepTogether:
    each = WIDTH / max(3, len(names))
    t = Table([[[Spacer(1, 16 * mm), p(n, ParagraphStyle("sn", CELL, fontName="Strong")), p(r, SMALL)] for n, r in names]], colWidths=[each] * len(names), hAlign="LEFT")
    t.setStyle(TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return KeepTogether([t])


def page(inst: Institution, title: str, story: list, *, club: str = "", foot: str = "") -> bytes:
    """A4 with the college's name on top of the first page and page numbers below."""
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=20 * mm - 6, rightMargin=20 * mm - 6, topMargin=18 * mm, bottomMargin=20 * mm, title=title, author=inst.name, creator="Cleo")

    def below(c: Canvas, d):
        c.setFont("Body", 8)
        c.setFillColor(MUTE)
        c.drawString(20 * mm, 11 * mm, foot[:110])
        c.drawRightString(A4[0] - 20 * mm, 11 * mm, f"Page {d.page}")

    def first(c: Canvas, d):
        c.saveState()
        x, top = 20 * mm, A4[1] - 15 * mm
        if inst.logo:
            pic = ImageReader(BytesIO(inst.logo))
            w, h = pic.getSize()
            by = min(32 * mm / w, 17 * mm / h)
            c.drawImage(pic, x, top - h * by, w * by, h * by, mask="auto")
            x += w * by + 5 * mm
        c.setFillColor(INK)
        c.setFont("Strong", 16)
        c.drawString(x, top - 5 * mm, inst.name)
        c.setFont("Body", 8.8)
        c.setFillColor(MUTE)
        for i, line in enumerate(x for x in (inst.address, inst.contact, club) if x):
            c.drawString(x, top - (10 + 4.2 * i) * mm, line[:115])
        c.setStrokeColor(LEAD)
        c.setLineWidth(2)
        c.line(20 * mm, A4[1] - 37 * mm, A4[0] - 20 * mm, A4[1] - 37 * mm)
        below(c, d)
        c.restoreState()

    def later(c: Canvas, d):
        c.saveState()
        below(c, d)
        c.restoreState()

    whole: list = [Spacer(1, 24 * mm, isGlue=False)]  # room for the letterhead, on the first page only
    for i, x in enumerate(story):
        if getattr(x, "style", None) is H2 and i + 1 < len(story):
            whole.append(CondPageBreak(38 * mm))  # a heading never sits alone at the foot of a page
        whole.append(x)
    doc.build(whole, onFirstPage=first, onLaterPages=later)
    return out.getvalue()


def letter(inst: Institution, *, ref: str, on: datetime, to: str, subject: str, body: str, club: str, signed: list[tuple[str, str]], noc: bool, state: str, outside: bool = False) -> bytes:
    """`state` is printed small, so a draft can't be mistaken for a letter that was sent."""
    story = [facts([("Reference", ref), ("Date", day(on))]), Spacer(1, 6 * mm), p("To"), p(to), *([] if outside else [p(inst.name)]), Spacer(1, 3 * mm),
             p(f"Subject: {subject}", ParagraphStyle("subject", TEXT, fontName="Strong")), Spacer(1, 1 * mm)]
    story += [p(part) for part in body.split("\n\n")]
    story += [Spacer(1, 3 * mm), p("Yours sincerely,"), signatures(signed), Spacer(1, 8 * mm)]
    if outside:  # it goes to a guest, so there's no box for the office
        return page(inst, subject, story, club=club, foot=ref)
    office = Table([[p("No objection certificate" if noc else "For office use", ParagraphStyle("o", CELL, fontName="Strong")), ""],
                    [p("There is no objection to the event described above. / Objection:" if noc else "Approved / Not approved / Approved with conditions:"), ""],
                    [Spacer(1, 14 * mm), ""], [p("Signature and seal", SMALL), p("Name and date", SMALL)]], colWidths=[WIDTH * .6, WIDTH * .4])
    office.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 1, INK), ("SPAN", (0, 0), (-1, 0)), ("SPAN", (0, 1), (-1, 1))]))
    story.append(KeepTogether([office]))
    return page(inst, subject, story, club=club, foot=f"{ref}. {state}")


def certificate(inst: Institution, *, name: str, line: str, detail: str, code: str, link: str, on: datetime, signed: list[tuple[str, str]], heading: str) -> bytes:
    out = BytesIO()
    w, h = landscape(A4)
    c = Canvas(out, pagesize=(w, h))
    c.setTitle(f"{heading}, {name}")
    c.setFillColor(SAND)
    c.rect(0, 0, w, h, stroke=0, fill=1)
    c.setFillColor(INK)
    c.roundRect(16 * mm, 12 * mm, w - 28 * mm, h - 28 * mm, 8 * mm, stroke=0, fill=1)
    c.setFillColor(white)
    c.setStrokeColor(INK)
    c.setLineWidth(3)
    c.roundRect(13 * mm, 15 * mm, w - 28 * mm, h - 28 * mm, 8 * mm, stroke=1, fill=1)
    if inst.logo:
        pic = ImageReader(BytesIO(inst.logo))
        iw, ih = pic.getSize()
        by = min(40 * mm / iw, 18 * mm / ih)
        c.drawImage(pic, 26 * mm, h - 25 * mm - ih * by, iw * by, ih * by, mask="auto")
    mid = w / 2
    c.setFillColor(MUTE)
    c.setFont("Strong", 13)
    c.drawCentredString(mid, h - 34 * mm, inst.name)
    c.setFillColor(INK)
    c.setFont("Loud", 42)
    c.drawCentredString(mid, h - 56 * mm, heading)
    c.setFont("Body", 13)
    c.drawCentredString(mid, h - 72 * mm, "This is to say that")
    size = 34
    while pdfmetrics.stringWidth(name, "Strong", size) > w - 90 * mm and size > 14:
        size -= 1
    c.setFont("Strong", size)
    c.drawCentredString(mid, h - 89 * mm, name)
    c.setStrokeColor(LEAD)
    c.line(mid - 55 * mm, h - 94 * mm, mid + 55 * mm, h - 94 * mm)
    for text, style, y in ((line, ParagraphStyle("l", TEXT, alignment=1, fontSize=14, leading=19), 98), (detail, ParagraphStyle("d", SMALL, alignment=1, fontSize=10.5, leading=14), 120)):
        para = p(text, style)
        _, tall = para.wrap(w - 90 * mm, 40 * mm)
        para.drawOn(c, 45 * mm, h - y * mm - tall)
    for i, (who, role) in enumerate(signed[:2]):
        x = 58 * mm + i * 70 * mm
        c.setStrokeColor(INK)
        c.setLineWidth(.8)
        c.line(x - 26 * mm, 42 * mm, x + 26 * mm, 42 * mm)
        c.setFont("Strong", 10.5)
        c.setFillColor(INK)
        c.drawCentredString(x, 37 * mm, who[:34])
        c.setFont("Body", 9)
        c.setFillColor(MUTE)
        c.drawCentredString(x, 32.5 * mm, role[:40])
    qr = BytesIO()
    segno.make(link, error="m").save(qr, kind="png", scale=6, border=1)
    c.drawImage(ImageReader(qr), w - 60 * mm, 30 * mm, 28 * mm, 28 * mm)
    c.setFont("Body", 8)
    c.drawCentredString(w - 46 * mm, 26 * mm, "Scan to check it's real")
    c.drawCentredString(w - 46 * mm, 22 * mm, f"{code}, {day(on)}")
    c.save()
    return out.getvalue()


def stickers(owner: str, items: list[tuple[str, str, str]]) -> bytes:
    """Three across and seven down, sized for ordinary label paper."""
    out = BytesIO()
    w, h = A4
    c = Canvas(out, pagesize=A4)
    c.setTitle(f"{owner} kit stickers")
    each_w, each_h = 63 * mm, 38 * mm
    for i, (name, tag, link) in enumerate(items):
        if i and i % 21 == 0:
            c.showPage()
        x, y = 10.5 * mm + (i % 3) * each_w, h - 15 * mm - (i % 21 // 3 + 1) * each_h
        c.setStrokeColor(MUTE)
        c.setLineWidth(.3)
        c.roundRect(x + 1 * mm, y + 1 * mm, each_w - 2 * mm, each_h - 2 * mm, 2 * mm)
        qr = BytesIO()
        segno.make(link, error="m").save(qr, kind="png", scale=6, border=1)
        c.drawImage(ImageReader(qr), x + 3 * mm, y + 7 * mm, 25 * mm, 25 * mm)
        c.setFillColor(INK)
        c.setFont("Strong", 12)
        c.drawString(x + 30 * mm, y + 26 * mm, tag)
        para = p(name[:50], ParagraphStyle("tag", SMALL, fontSize=8.5, leading=10))
        _, tall = para.wrap(29 * mm, 22 * mm)
        para.drawOn(c, x + 30 * mm, y + 24 * mm - tall)
        c.setFont("Body", 7)
        c.setFillColor(MUTE)
        c.drawString(x + 30 * mm, y + 6 * mm, owner[:26])
    c.save()
    return out.getvalue()
