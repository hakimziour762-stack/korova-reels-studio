# -*- coding: utf-8 -*-
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np, json, os

W, H = 1080, 1920
F = "../assets/fonts/"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB_LATIN = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
FONT_B = F + "Tajawal-Bold.ttf"
FONT_R = F + "Tajawal-Regular.ttf"
GOLD = (255, 209, 102, 255)
WHITE = (244, 245, 248, 255)
GREY = (172, 176, 186, 255)
LINE = (52, 54, 62, 255)
CX0, CX1 = 52, 1028
CW = CX1 - CX0

SCENES_CARDS = json.load(open(os.environ.get("CARDS_JSON", "cards.json"), encoding="utf-8"))
N = len(SCENES_CARDS)
SECTION = {}
try:
    SECTION = json.load(open("section.json", encoding="utf-8"))
except Exception:
    SECTION = {}
SECTION_TITLE = os.environ.get("SECTION_TITLE") or str(SECTION.get("title") or "أرقام اليوم")
if len(SECTION_TITLE) > 54:
    SECTION_TITLE = SECTION_TITLE[:51].rstrip() + "..."

def strip_emoji_for_tajawal(s):
    out = []
    for ch in str(s or ""):
        o = ord(ch)
        if ch.isspace() or ch in "-–—·:!/().,،؟+" or (0x0600 <= o <= 0x06FF) or (0x0030 <= o <= 0x007A):
            out.append(ch)
    return " ".join("".join(out).split()).strip()

def ar(text, size, color=WHITE, wrap=None, font=FONT_B, linesp=1.5, align="right"):
    text = strip_emoji_for_tajawal(text) or " "
    f = ImageFont.truetype(font, size)
    lines = []
    if wrap:
        cur = ""
        for w_ in text.split():
            t = (cur + " " + w_).strip()
            if f.getlength(t) <= wrap:
                cur = t
            else:
                if cur:
                    lines.append(cur)
                cur = w_
        if cur:
            lines.append(cur)
    else:
        lines = [text]
    lh = int(size * linesp)
    wd = max(max(int(f.getlength(l)), 1) for l in lines)
    im = Image.new("RGBA", (wd + 24, lh * len(lines) + 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for i, l in enumerate(lines):
        lw = int(f.getlength(l))
        x = 12 + (wd - lw if align == "right" else (wd - lw) // 2)
        d.text((x, 12 + i * lh), l, font=f, fill=color, direction="rtl", language="ar")
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

def mono(s, size, color=WHITE, font=MONO):
    f = ImageFont.truetype(font, size)
    b = f.getbbox(str(s))
    im = Image.new("RGBA", (b[2] - b[0] + 16, b[3] - b[1] + 16), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((8 - b[0], 8 - b[1]), str(s), font=f, fill=color)
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

PFX = os.environ.get("PFX", "q")
LOGO = Image.open("avatar.png").convert("RGBA").resize((70, 70), Image.LANCZOS)

def build(i, it):
    HEAD = 142
    PH = 625

    num = mono(it["n"], 114, GOLD, MONOB_LATIN)
    unit_label = {"هدفًا": "الأهداف", "صناعة": "التمريرات الحاسمة"}.get(it["unit"], it["unit"])
    unit = ar(unit_label, 34, WHITE, font=FONT_R)
    NW = CW - 50 - num.width - 46
    name = ar(it["name"], 54, WHITE, wrap=max(260, NW), linesp=1.24)
    place = ar(it.get("place", ""), 26, GREY, font=FONT_R)
    talk = ar(it["talk"], 40, (232, 234, 240, 255), wrap=CW - 96, font=FONT_B, linesp=1.52)
    src_text = "المصدر: " + str(it.get("src", "KOROVA"))
    if it.get("photoFallbackUsed"):
        src_text += " · رسم توضيحي"
    src = ar(src_text, 22, GREY, wrap=CW - 96, font=FONT_R)

    py = HEAD + 6
    BLOCK = py + PH + 32
    right_h = unit.height + 8 + name.height + 6 + place.height
    CH = int(BLOCK + max(num.height, right_h) + 26 + talk.height + 22 + src.height + 30 + 84)

    base = Image.new("RGBA", (CW, CH), (12, 13, 17, 255))
    d = ImageDraw.Draw(base)
    base.paste(LOGO, (CW - 96, 32), LOGO)

    # رأس البطاقة: عنوان الموضوع + شارة الرقم (1 / N) باش المشاهد يفهم القصة فوراً
    ctx_title = ar(SECTION_TITLE, 26, GOLD, wrap=CW - 320, font=FONT_B, linesp=1.22)
    ctx_sub = mono("korova  ·  @korova", 20, GREY, MONO)
    base.alpha_composite(ctx_title, (CW - 114 - ctx_title.width, 30))
    base.alpha_composite(ctx_sub, (CW - 114 - ctx_sub.width, min(98, 30 + ctx_title.height + 8)))

    badge_txt = mono(f"{i + 1} / {N}", 26, (16, 17, 22, 255), MONOB_LATIN)
    bw = badge_txt.width + 36
    bh = 46
    d.rounded_rectangle([32, 42, 32 + bw, 42 + bh], radius=23, fill=GOLD)
    base.alpha_composite(badge_txt, (32 + (bw - badge_txt.width) // 2, 42 + (bh - badge_txt.height) // 2))
    d.line([(0, HEAD - 6), (CW, HEAD - 6)], fill=LINE, width=1)

    s_im = Image.open(it.get("photo", "r0.png")).convert("RGB")
    sc = max(CW / s_im.width, PH / s_im.height)
    s_im = s_im.resize((int(s_im.width * sc) + 1, int(s_im.height * sc) + 1), Image.LANCZOS)
    l = (s_im.width - CW) // 2
    t = int((s_im.height - PH) * it.get("focus", 0.35))
    s_im = s_im.crop((l, t, l + CW, t + PH))
    g = np.array(s_im).astype(np.float32)
    lum = g.mean(axis=2, keepdims=True)
    g = lum * 0.24 + g * 0.76
    yy = np.linspace(0, 1, PH)[:, None, None]
    g *= np.clip(1.0 - 0.92 * np.clip((yy - 0.56) / 0.44, 0, 1), 0.16, 1)
    base.paste(Image.fromarray(np.clip(g, 0, 255).astype(np.uint8)), (0, py))

    mask = Image.new("L", (CW, CH), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, CW - 1, CH - 1], radius=26, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(1.5))
    base.putalpha(mask)
    base.save(f"{PFX}{i}_base.png")

    nl = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    nl.paste(num, (46, BLOCK), num)
    nl.putalpha(Image.composite(nl.split()[3], Image.new("L", (CW, CH), 0), mask))
    nl.save(f"{PFX}{i}_num.png")

    ml = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    y = BLOCK + 4
    ml.paste(unit, (CW - 46 - unit.width, y), unit)
    y += unit.height + 8
    ml.paste(name, (CW - 46 - name.width, y), name)
    y += name.height + 6
    if place.width > 2:
        ml.paste(place, (CW - 46 - place.width, y), place)
    ml.putalpha(Image.composite(ml.split()[3], Image.new("L", (CW, CH), 0), mask))
    ml.save(f"{PFX}{i}_name.png")

    tk = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    td = ImageDraw.Draw(tk)
    y1 = BLOCK + max(num.height, right_h) + 22
    td.line([(46, y1), (CW - 46, y1)], fill=LINE, width=1)
    tk.paste(talk, (CW - 48 - talk.width, y1 + 20), talk)
    y2 = y1 + 20 + talk.height + 16
    tk.paste(src, (CW - 48 - src.width, y2), src)
    tk.putalpha(Image.composite(tk.split()[3], Image.new("L", (CW, CH), 0), mask))
    tk.save(f"{PFX}{i}_talk.png")

    fy = CH - 80
    fl = Image.new("RGBA", (CW, CH), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fl)
    fd.line([(46, fy), (CW - 46, fy)], fill=LINE, width=1)
    f1 = ar("حقائق كرة القدم · كوروفا", 22, GREY, font=FONT_R)
    fl.paste(f1, (CW - 46 - f1.width, fy + 22), f1)
    f2 = mono(f"{i + 1}/{N} · @korova", 21, GOLD)
    fl.paste(f2, (46, fy + 24), f2)
    for k in range(N):
        x = CW // 2 - (N * 14) + k * 28
        fd.ellipse([x, fy + 26, x + 10, fy + 36], fill=GOLD if k == i else (64, 68, 76, 255))
    fl.putalpha(Image.composite(fl.split()[3], Image.new("L", (CW, CH), 0), mask))
    fl.save(f"{PFX}{i}_footer.png")

    cy = max(130, min(250, (1560 - CH) // 2))
    json.dump({"CH": CH, "CY": cy, "CW": CW}, open(f"{PFX}{i}_meta.json", "w"))
    print(f"✅ {i} {it['name']} CH={CH} CY={cy} end={cy + CH}")

json.dump({"CW": CW}, open("cw.json", "w"))
for i, it in enumerate(SCENES_CARDS):
    build(i, it)
