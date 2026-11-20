from PIL import Image, ImageFilter
from pathlib import Path
import numpy as np

# La source est le logo fourni par l'utilisateur.
img = Image.open('korova-logo.jpg').convert('RGB')
a = np.asarray(img).astype('float32')
# Enlever seulement le noir quasi neutre du fond, garder les parties dorees.
brightness = a.max(axis=2)
alpha = np.clip((brightness - 12) * 255 / 38, 0, 255).astype('uint8')
logo = img.convert('RGBA')
logo.putalpha(Image.fromarray(alpha).filter(ImageFilter.GaussianBlur(0.5)))
logo.save('k_mark.png')
logo.save('avatar.png')

# Dans l'introduction, ne plus afficher RECORDS.
p = Path('introLive.py')
s = p.read_text(encoding='utf-8')
s = s.replace('rec =mono("R E C O R D S",30,(210,210,210,255))',
              'rec = Image.new("RGBA", (1, 1), (0, 0, 0, 0))')
p.write_text(s, encoding='utf-8')

# Nom du compte visible sur chaque carte.
p = Path('buildFrames-analysis.py')
s = p.read_text(encoding='utf-8').replace('"korova.records"', '"korova"')
p.write_text(s, encoding='utf-8')

# Align each RTL line and paragraph to the right.
p = Path('buildFrames-analysis.py')
s = p.read_text(encoding='utf-8')
s = s.replace('d.text((12,12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")', 'd.text((12+wd-int(f.getlength(l)),12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")')
s = s.replace('tk.paste(talk,((CW-talk.width)//2,y1+26),talk)', 'tk.paste(talk,(CW-50-talk.width,y1+26),talk)')
p.write_text(s, encoding='utf-8')
p = Path('introLive.py')
s = p.read_text(encoding='utf-8')
s = s.replace('d.text((12,12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")', 'd.text((12+wd-int(f.getlength(l)),12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")')
p.write_text(s, encoding='utf-8')

# Remplacer l'ancien K dans l'image de fin sans toucher au texte.
p = Path('cta_bg.png')
cta = Image.open(p).convert('RGBA')
new = logo.resize((250, 250), Image.Resampling.LANCZOS)
cta.alpha_composite(Image.new('RGBA', (270, 270), (3, 4, 5, 255)), (405, 515))
cta.alpha_composite(new, (415, 525))
cta.convert('RGB').save(p)
from PIL import Image, ImageDraw, ImageFont, ImageFilter
im=Image.new('RGB',(1080,1920),(6,6,8)).convert('RGBA')
logo=Image.open('k_mark.png').convert('RGBA').resize((290,290),Image.Resampling.LANCZOS)
im.alpha_composite(logo,(395,510))
d=ImageDraw.Draw(im)
f='../assets/fonts/Tajawal-Bold.ttf'
def line(text,y,size,color):
 font=ImageFont.truetype(f,size)
 d.text((540,y),text,font=font,fill=color,direction='rtl',language='ar',anchor='mt')
line('لكل رقم قصة',850,64,(245,245,245,255))
line('تابعنا لتكتشف المزيد',940,38,(170,170,170,255))
d.rounded_rectangle((310,1160,770,1234),radius=37,outline=(255,209,102,255),width=3)
font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',29)
d.text((540,1197),'FOLLOW  ·  @korova',font=font,fill='white',anchor='mm')
im.convert('RGB').save('cta_bg.png')
