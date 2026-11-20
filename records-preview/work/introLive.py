# -*- coding: utf-8 -*-
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np, os
W,H=1080,1920
F="../assets/fonts/"
MONO="/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB="/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
GOLD=(255,209,102,255); WHITE=(244,244,244,255); GREY=(160,160,160,255)

def ar(t,size,color=WHITE,wrap=None,font=F+"Tajawal-Bold.ttf",linesp=1.5):
    f=ImageFont.truetype(font,size); lines=[]
    if wrap:
        cur=""
        for w_ in t.split():
            tt=(cur+" "+w_).strip()
            if f.getlength(tt)<=wrap: cur=tt
            else: lines.append(cur); cur=w_
        if cur: lines.append(cur)
    else: lines=[t]
    lh=int(size*linesp); wd=max(int(f.getlength(l)) for l in lines)
    im=Image.new("RGBA",(wd+24,lh*len(lines)+24),(0,0,0,0)); d=ImageDraw.Draw(im)
    for i,l in enumerate(lines):
        d.text((12,12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")
    return im.crop(im.getbbox())
def mono(s,size,color=WHITE,font=MONO):
    f=ImageFont.truetype(font,size); b=f.getbbox(s)
    im=Image.new("RGBA",(b[2]+16,b[3]+16),(0,0,0,0))
    ImageDraw.Draw(im).text((8,8),s,font=f,fill=color); return im.crop(im.getbbox())

# خلفية: صورة المحتوى نفسه (للاعبين: صورة احتفال اللاعب) معتمة بزاف + تدرّج
# INTRO_BG يحدد صورة الخلفية؛ الافتراضي r0.png لمحتوى الملاعب فقط.
bg_path=os.environ.get("INTRO_BG","r0.png")
bg=Image.open(bg_path).convert("RGB")
sc=max(W/bg.width,H/bg.height)
bg=bg.resize((int(bg.width*sc)+1,int(bg.height*sc)+1),Image.LANCZOS)
x=(bg.width-W)//2; y=(bg.height-H)//2
bg=bg.crop((x,y,x+W,y+H)).filter(ImageFilter.GaussianBlur(2))
a=np.array(bg).astype(np.float32)*0.32
yy=np.linspace(0,1,H)[:,None,None]
a*=np.clip(1-0.9*yy,0.18,1)
bg=Image.fromarray(np.clip(a,0,255).astype(np.uint8))
# تدرّج ذهبي خفيف فـالوسط
ov=Image.new("RGBA",(W,H),(0,0,0,0)); od=ImageDraw.Draw(ov)
od.ellipse([W//2-460,620,W//2+460,1300],fill=(255,190,90,14))
bg=Image.alpha_composite(bg.convert("RGBA"),ov.filter(ImageFilter.GaussianBlur(120)))

# طبقات
logo=Image.open("k_mark.png").convert("RGBA"); logo=logo.crop(logo.getbbox())
logo=logo.resize((300,int(300*logo.height/logo.width)),Image.LANCZOS)

word=mono("KOROVA",64,GOLD,MONOB)
rec =mono("R E C O R D S",30,(210,210,210,255))
import os
ep  =ar(os.environ.get("INTRO_EP","الحلقة الرابعة"),30,GREY)
ttl =ar(os.environ.get("INTRO_T","خمسة معاقل"),70,WHITE,wrap=W-140)
sub =ar(os.environ.get("INTRO_S","لا تُنسى"),38,(205,205,205,255))
foot=mono("KOROVA · @korova",24,(150,150,150,255))

bg.save("intro_bg.png")
logo.save("intro_logo.png"); word.save("intro_word.png"); rec.save("intro_rec.png")
ep.save("intro_ep.png"); ttl.save("intro_ttl.png"); sub.save("intro_sub.png"); foot.save("intro_foot.png")
print("✅ intro layers:", [x for x in (logo.size,word.size,rec.size,ep.size,ttl.size,sub.size,foot.size)])
