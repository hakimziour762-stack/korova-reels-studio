# -*- coding: utf-8 -*-
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np, json, sys, os

W,H=1080,1920
F="../assets/fonts/"
MONO="/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONOB=F+"Tajawal-Bold.ttf"          # الخط العربي الجديد
MONOR=F+"Tajawal-Regular.ttf"
GOLD=(255,209,102,255); WHITE=(244,244,244,255); GREY=(165,165,165,255); LINE=(48,48,52,255)
CX0,CX1=56,1024; CW=CX1-CX0
SCENES_CARDS=json.load(open(os.environ.get('CARDS_JSON','cards.json')))
N=len(SCENES_CARDS)

def ar(text,size,color=WHITE,wrap=None,font=MONOB,linesp=1.55):
    f=ImageFont.truetype(font,size); lines=[]
    if wrap:
        cur=""
        for w_ in text.split():
            t=(cur+" "+w_).strip()
            if f.getlength(t)<=wrap: cur=t
            else: lines.append(cur); cur=w_
        if cur: lines.append(cur)
    else: lines=[text]
    lh=int(size*linesp); wd=max(int(f.getlength(l)) for l in lines)
    im=Image.new("RGBA",(wd+24,lh*len(lines)+24),(0,0,0,0)); d=ImageDraw.Draw(im)
    for i,l in enumerate(lines):
        d.text((12,12+i*lh),l,font=f,fill=color,direction="rtl",language="ar")
    return im.crop(im.getbbox())
def mono(s,size,color=WHITE,font=MONO):
    f=ImageFont.truetype(font,size); b=f.getbbox(s)
    im=Image.new("RGBA",(b[2]+16,b[3]+16),(0,0,0,0))
    ImageDraw.Draw(im).text((8,8),s,font=f,fill=color); return im.crop(im.getbbox())

PFX=os.environ.get("PFX","q")
LOGO=Image.open("avatar.png").convert("RGBA").resize((78,78),Image.LANCZOS)

def build(i,it):
    HEAD=132                 # هيدر صغير (بلا عنوان متكرر)
    PH=700                   # صورة كبيرة

    num  = mono(it["n"],118,GOLD,MONOB)
    unit = ar(it["unit"],34,WHITE,font=MONOR)
    NW   = CW-50-num.width-46          # العرض المتاح للاسم
    name = ar(it["name"],56,WHITE,wrap=NW,linesp=1.26)
    place= ar(it["place"],26,GREY,font=MONOR)
    talk = ar(it["talk"],42,(230,230,230,255),wrap=CW-80,linesp=1.60)
    src  = ar(it["src"],21,GREY,wrap=CW-80,font=MONOR)

    py=HEAD+8
    BLOCK=py+PH+40
    right_h = unit.height+8+name.height+6+place.height
    CH=int(BLOCK+max(num.height,right_h)+30+talk.height+26+src.height+30+92)

    base=Image.new("RGBA",(CW,CH),(10,10,12,255)); d=ImageDraw.Draw(base)
    base.paste(LOGO,(26,26),LOGO)
    d.text((120,42),"korova.records",font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",28),fill=WHITE)
    d.text((120,84),"@korova",font=ImageFont.truetype(MONO,22),fill=GREY)
    d.text((CW-114,42),"⇧",font=ImageFont.truetype(MONO,34),fill=(202,202,202,255))
    d.text((CW-62,42),"⌄",font=ImageFont.truetype(MONO,34),fill=(202,202,202,255))
    d.line([(0,122),(CW,122)],fill=LINE,width=1)

    # صورة
    s_im=Image.open(it.get("photo","r0.png")).convert("RGB")
    sc=max(CW/s_im.width,PH/s_im.height)
    s_im=s_im.resize((int(s_im.width*sc)+1,int(s_im.height*sc)+1),Image.LANCZOS)
    l=(s_im.width-CW)//2; t=int((s_im.height-PH)*it.get("focus",0.42))
    s_im=s_im.crop((l,t,l+CW,t+PH))
    g=np.array(s_im).astype(np.float32)
    lum=g.mean(axis=2,keepdims=True); g=lum*0.36+g*0.64
    yy=np.linspace(0,1,PH)[:,None,None]
    g*=np.clip(1.0-0.95*np.clip((yy-0.55)/0.45,0,1),0.20,1)
    base.paste(Image.fromarray(np.clip(g,0,255).astype(np.uint8)),(0,py))

    mask=Image.new("L",(CW,CH),0)
    ImageDraw.Draw(mask).rounded_rectangle([0,0,CW-1,CH-1],radius=22,fill=255)
    mask=mask.filter(ImageFilter.GaussianBlur(3))
    base.putalpha(mask); base.save(f"{PFX}{i}_base.png")

    # الرقم (يسار)
    nl=Image.new("RGBA",(CW,CH),(0,0,0,0)); nl.paste(num,(50,BLOCK),num)
    nl.putalpha(Image.composite(nl.split()[3],Image.new("L",(CW,CH),0),mask)); nl.save(f"{PFX}{i}_num.png")

    # الاسم (يمين)
    ml=Image.new("RGBA",(CW,CH),(0,0,0,0)); y=BLOCK+4
    ml.paste(unit,(CW-50-unit.width,y),unit); y+=unit.height+8
    ml.paste(name,(CW-50-name.width,y),name); y+=name.height+6
    ml.paste(place,(CW-50-place.width,y),place)
    ml.putalpha(Image.composite(ml.split()[3],Image.new("L",(CW,CH),0),mask)); ml.save(f"{PFX}{i}_name.png")

    # الهدرة (بعرض كامل)
    tk=Image.new("RGBA",(CW,CH),(0,0,0,0)); td=ImageDraw.Draw(tk)
    y1=BLOCK+max(num.height,right_h)+26
    td.line([(50,y1),(CW-50,y1)],fill=LINE,width=1)
    tk.paste(talk,((CW-talk.width)//2,y1+26),talk)
    y2=y1+26+talk.height+14
    tk.paste(src,(CW-50-src.width,y2),src)
    tk.putalpha(Image.composite(tk.split()[3],Image.new("L",(CW,CH),0),mask)); tk.save(f"{PFX}{i}_talk.png")

    # فوتر
    fy=CH-88
    fl=Image.new("RGBA",(CW,CH),(0,0,0,0)); fd=ImageDraw.Draw(fl)
    fd.line([(46,fy),(CW-46,fy)],fill=LINE,width=1)
    f1=ar("كل رقم بمصدر وتاريخ",22,GREY,font=MONOR); fl.paste(f1,(CW-46-f1.width,fy+20),f1)
    f2=mono("KOROVA · @korova",21,GOLD); fl.paste(f2,(46,fy+22),f2)
    for k in range(N):
        x=CW//2-(N*13)+k*26
        fd.ellipse([x,fy+24,x+9,fy+33],fill=GOLD if k==i else (64,64,68,255))
    fl.putalpha(Image.composite(fl.split()[3],Image.new("L",(CW,CH),0),mask)); fl.save(f"{PFX}{i}_footer.png")

    cy=max(120,(1700-CH)//2)
    json.dump({"CH":CH,"CY":cy},open(f"{PFX}{i}_meta.json","w"))
    print(f"✅ {i} {it['name']:<18} CH={CH} CY={cy} end={cy+CH}")

for i,it in enumerate(SCENES_CARDS): build(i,it)
