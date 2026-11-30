# -*- coding: utf-8 -*-
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from pathlib import Path
import numpy as np

# استخراج الشعار بشفافية نظيفة مع الحفاظ على اللون الذهبي
img = Image.open("korova-logo.jpg").convert("RGB")
a = np.asarray(img).astype("float32")
brightness = a.max(axis=2)
alpha = np.clip((brightness - 12) * 255 / 38, 0, 255).astype("uint8")
logo = img.convert("RGBA")
logo.putalpha(Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(0.5)))
logo.save("k_mark.png")
logo.save("avatar.png")

# شاشة النهاية (CTA) داخل المنطقة الآمنة للريلز مع سؤال تفاعلي واضح
W, H = 1080, 1920
im = Image.new("RGBA", (W, H), (8, 9, 13, 255))
ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
od = ImageDraw.Draw(ov)
od.ellipse([W // 2 - 420, 260, W // 2 + 420, 1080], fill=(255, 200, 90, 24))
im = Image.alpha_composite(im, ov.filter(ImageFilter.GaussianBlur(110)))

logo_cta = logo.resize((220, int(220 * logo.height / logo.width)), Image.Resampling.LANCZOS)
im.alpha_composite(logo_cta, ((W - logo_cta.width) // 2, 340))

d = ImageDraw.Draw(im)
fb = "../assets/fonts/Tajawal-Bold.ttf"
fr = "../assets/fonts/Tajawal-Regular.ttf"
mono_b = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"

def draw_rtl(text, y, size, color, font_path=fb):
    font = ImageFont.truetype(font_path, size)
    d.text((W // 2, y), text, font=font, fill=color, direction="rtl", language="ar", anchor="mt")

draw_rtl("شكون الرقم اللي صدمك أكثر؟", 660, 58, (255, 209, 102, 255), fb)
draw_rtl("اكتب رأيك في التعليقات", 755, 44, (244, 244, 244, 255), fr)
d.rectangle([W // 2 - 140, 845, W // 2 + 140, 849], fill=(255, 209, 102, 160))
draw_rtl("تابعنا يومياً لأرقام وحقائق الكرة", 890, 36, (195, 198, 206, 255), fr)

d.rounded_rectangle((290, 1005, 790, 1088), radius=42, fill=(22, 24, 30, 255), outline=(255, 209, 102, 255), width=3)
font_m = ImageFont.truetype(mono_b, 30)
d.text((W // 2, 1047), "FOLLOW  ·  @korova", font=font_m, fill=(255, 244, 214, 255), anchor="mm")

im.convert("RGB").save("cta_bg.png")
print("✅ apply_brand.py: k_mark, avatar, cta_bg ready")
