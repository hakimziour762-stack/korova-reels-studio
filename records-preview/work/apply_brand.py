from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np

# الشعار الجديد
img = Image.open("korova-logo.jpg").convert("RGB")
pixels = np.asarray(img).astype("float32")

brightness = pixels.max(axis=2)
alpha = np.clip((brightness - 12) * 255 / 38, 0, 255).astype("uint8")

logo = img.convert("RGBA")
logo.putalpha(
    Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(0.5))
)

logo.save("k_mark.png")
logo.save("avatar.png")

# المقدمة: نحي RECORDS وخلي KOROVA
path = Path("introLive.py")
text = path.read_text(encoding="utf-8")

text = text.replace(
    'rec =mono("R E C O R D S",30,(210,210,210,255))',
    'rec = Image.new("RGBA", (1, 1), (0, 0, 0, 0))'
)

text = text.replace(
    'd.text((12,12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")',
    'd.text((12+wd-int(f.getlength(l)),12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")'
)

path.write_text(text, encoding="utf-8")

# البطاقات: korova فقط والنص محاذٍ لليمين
path = Path("buildFrames-analysis.py")
text = path.read_text(encoding="utf-8")

text = text.replace('"korova.records"', '"korova"')

text = text.replace(
    'd.text((12,12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")',
    'd.text((12+wd-int(f.getlength(l)),12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")'
)

text = text.replace(
    'tk.paste(talk,((CW-talk.width)//2,y1+26),talk)',
    'tk.paste(talk,(CW-50-talk.width,y1+26),talk)'
)

path.write_text(text, encoding="utf-8")

# الخاتمة بالشعار الجديد والعربية الفصحى
image = Image.new("RGBA", (1080, 1920), (6, 6, 8, 255))

mark = logo.resize((290, 290), Image.Resampling.LANCZOS)
image.alpha_composite(mark, (395, 510))

draw = ImageDraw.Draw(image)
arabic_font = "../assets/fonts/Tajawal-Bold.ttf"

def arabic_line(text, y, size, color):
    font = ImageFont.truetype(arabic_font, size)
    draw.text(
        (540, y),
        text,
        font=font,
        fill=color,
        direction="rtl",
        language="ar",
        anchor="mt",
    )

arabic_line("لكل رقم قصة", 850, 64, (245, 245, 245, 255))
arabic_line("تابعنا لتكتشف المزيد", 940, 38, (170, 170, 170, 255))

draw.rounded_rectangle(
    (310, 1160, 770, 1234),
    radius=37,
    outline=(255, 209, 102, 255),
    width=3,
)

font = ImageFont.truetype(
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
    29,
)

draw.text(
    (540, 1197),
    "FOLLOW  ·  @korova",
    font=font,
    fill="white",
    anchor="mm",
)

image.convert("RGB").save("cta_bg.png")
print("✅ KOROVA logo and RTL applied")
