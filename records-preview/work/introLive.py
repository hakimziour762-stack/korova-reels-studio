# -*- coding: utf-8 -*-
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np, json, os

W, H = 1080, 1920
F = "../assets/fonts/"
FONT_B = F + "Tajawal-Bold.ttf"
FONT_R = F + "Tajawal-Regular.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
GOLD = (255, 209, 102, 255)
WHITE = (246, 247, 250, 255)
MUTED = (202, 206, 216, 255)

def strip_emoji_for_tajawal(s):
    out = []
    for ch in str(s or ""):
        o = ord(ch)
        if ch.isspace() or ch in "-–—·:!/().,،؟" or (0x0600 <= o <= 0x06FF) or (0x0030 <= o <= 0x007A):
            out.append(ch)
    return " ".join("".join(out).split()).strip()

def ar_block(text, size, color=WHITE, wrap=None, font=FONT_B, linesp=1.42):
    text = strip_emoji_for_tajawal(text)
    if not text:
        return Image.new("RGBA", (2, 2), (0, 0, 0, 0))
    f = ImageFont.truetype(font, size)
    lines = []
    if wrap:
        cur = ""
        for w_ in text.split():
            tt = (cur + " " + w_).strip()
            if f.getlength(tt) <= wrap:
                cur = tt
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
    im = Image.new("RGBA", (wd + 32, lh * len(lines) + 28), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for i, l in enumerate(lines):
        lw = int(f.getlength(l))
        x = 16 + (wd - lw) // 2
        d.text((x, 10 + i * lh), l, font=f, fill=color, direction="rtl", language="ar")
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

def mono(s, size, color=WHITE, font=MONO):
    f = ImageFont.truetype(font, size)
    b = f.getbbox(s)
    im = Image.new("RGBA", (b[2] - b[0] + 20, b[3] - b[1] + 20), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((10 - b[0], 10 - b[1]), s, font=f, fill=color)
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

sec = {}
try:
    sec = json.load(open("section.json", encoding="utf-8"))
except Exception:
    sec = {}

bg_path = os.environ.get("INTRO_BG", "r0.png")
bg = Image.open(bg_path).convert("RGB")
sc = max(W / bg.width, H / bg.height)
bg = bg.resize((int(bg.width * sc) + 1, int(bg.height * sc) + 1), Image.LANCZOS)
x = (bg.width - W) // 2
y = (bg.height - H) // 2
bg = bg.crop((x, y, x + W, y + H)).filter(ImageFilter.GaussianBlur(2))
a = np.array(bg).astype(np.float32) * 0.34
yy = np.linspace(0, 1, H)[:, None, None]
a *= np.clip(1.05 - 0.88 * yy, 0.16, 1.0)
bg = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))

ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(ov)
od.ellipse([W // 2 - 480, 420, W // 2 + 480, 1240], fill=(255, 195, 90, 22))
bg = Image.alpha_composite(bg.convert("RGBA"), ov.filter(ImageFilter.GaussianBlur(120)))

logo = Image.open("k_mark.png").convert("RGBA")
bbox = logo.getbbox()
if bbox:
    logo = logo.crop(bbox)
logo = logo.resize((176, int(176 * logo.height / logo.width)), Image.LANCZOS)
word = mono("KOROVA", 46, GOLD, MONOB)

ep_txt = os.environ.get("INTRO_EP") or str(sec.get("category") or "أرقام اليوم")
ep_clean = strip_emoji_for_tajawal(ep_txt) or "أرقام اليوم"
ttl_txt = os.environ.get("INTRO_T") or str(sec.get("title") or "أرقام اليوم")
sub_txt = os.environ.get("INTRO_S") or "حقائق موثّقة بالأرقام — شاهد للنهاية"

ep_inner = ar_block(ep_clean, 30, GOLD, font=FONT_B)
pw = max(ep_inner.width + 64, 240)
ph = ep_inner.height + 28
ep = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
epd = ImageDraw.Draw(ep)
epd.rounded_rectangle([0, 0, pw - 1, ph - 1], radius=ph // 2, fill=(24, 24, 30, 225), outline=(255, 209, 102, 220), width=2)
ep.alpha_composite(ep_inner, ((pw - ep_inner.width) // 2, (ph - ep_inner.height) // 2))

ttl_inner = ar_block(ttl_txt, 62, WHITE, wrap=W - 190, font=FONT_B, linesp=1.35)
box_w = min(W - 96, max(ttl_inner.width + 88, 680))
box_h = ttl_inner.height + 64
ttl = Image.new("RGBA", (box_w, box_h), (0, 0, 0, 0))
td = ImageDraw.Draw(ttl)
td.rounded_rectangle([0, 0, box_w - 1, box_h - 1], radius=28, fill=(14, 16, 22, 228), outline=(255, 209, 102, 165), width=2)
td.rectangle([box_w // 2 - 90, 0, box_w // 2 + 90, 5], fill=GOLD)
ttl.alpha_composite(ttl_inner, ((box_w - ttl_inner.width) // 2, (box_h - ttl_inner.height) // 2))

sub = ar_block(sub_txt, 36, MUTED, wrap=W - 160, font=FONT_R, linesp=1.35)
foot = mono("KOROVA · @korova", 24, (175, 178, 188, 255))

# حساب مواقع Y ديناميكياً من الأعلى للأسفل — مستحيل أي تداخل ويبقى في المنطقة الآمنة
y_logo = 260
y_word = y_logo + logo.height + 18
y_ep = y_word + word.height + 44
y_ttl = y_ep + ep.height + 34
y_sub = y_ttl + ttl.height + 34
y_foot = min(1335, max(y_sub + sub.height + 48, 1180))

layout = {
    "y_logo": y_logo,
    "y_word": y_word,
    "y_ep": y_ep,
    "y_ttl": y_ttl,
    "y_sub": y_sub,
    "y_foot": y_foot,
}
json.dump(layout, open("intro_layout.json", "w"))

bg.save("intro_bg.png")
logo.save("intro_logo.png")
word.save("intro_word.png")
ep.save("intro_ep.png")
ttl.save("intro_ttl.png")
sub.save("intro_sub.png")
foot.save("intro_foot.png")
print("✅ intro layers + layout:", layout)
