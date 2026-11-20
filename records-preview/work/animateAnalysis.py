from PIL import Image, ImageDraw, ImageFilter
import numpy as np, json, os
W,H=1080,1920; FPS=30
fr=Image.open("frame_overlay.png").convert("RGBA")
fa=np.array(fr); fa[1700:1800,:,3]=0; FRAME=Image.fromarray(fa)
CW=json.load(open("cw.json"))["CW"]; CX0=56

def ease(t): return 1-(1-t)**3
def ease_io(t): return 3*t*t-2*t*t*t
def ease_back(t):
    c=1.9; return 1+(c+1)*(t-1)**3+c*(t-1)**2
def clamp(x,a=0.0,b=1.0): return max(a,min(b,x))

_c={}
def ld(p):
    if p not in _c: _c[p]=Image.open(p).convert("RGBA")
    return _c[p]
def cam(bg,z,dy=0):
    nw,nh=int(W*z),int(H*z); im=bg.resize((nw,nh),Image.BILINEAR)
    return im.crop(((nw-W)//2,(nh-H)//2+int(dy),(nw-W)//2+W,(nh-H)//2+int(dy)+H))
n=0
def emit(im):
    global n
    im.convert("RGB").save(f"fr_{n:04d}.jpg",quality=92); n+=1
def fade(img,a):
    if a>=1: return img
    o=img.copy(); o.putalpha(img.split()[3].point(lambda v:int(v*clamp(a)))); return o
def pop(img,sc):
    if sc<=1.001: return img
    nw,nh=int(img.width*sc),int(img.height*sc)
    t=Image.new("RGBA",(img.width,img.height),(0,0,0,0))
    t.alpha_composite(img.resize((nw,nh),Image.BILINEAR),((img.width-nw)//2,(img.height-nh)//2)); return t
def comp(bgcrop,base,layers,cy,t=1.0):
    out=bgcrop.convert("RGBA").copy()
    sh=Image.new("RGBA",(W,H),(0,0,0,0))
    ImageDraw.Draw(sh).rectangle([CX0+12,cy+18,CX0+CW+12,cy+base.height+18],fill=(0,0,0,195))
    out.alpha_composite(sh.filter(ImageFilter.GaussianBlur(30)))
    b=base
    if t<1: b=base.copy(); b.putalpha(base.split()[3].point(lambda v:int(v*clamp(t))))
    out.alpha_composite(b,(CX0,cy))
    for L in layers: out.alpha_composite(L,(CX0,cy))
    out.alpha_composite(FRAME); return out

# ═══════════ المقدمة (4.5s) ═══════════
bgI=Image.open("intro_bg.png").convert("RGB")
logoI=ld("intro_logo.png"); wordI=ld("intro_word.png"); recI=ld("intro_rec.png")
epI=ld("intro_ep.png"); ttlI=ld("intro_ttl.png"); subI=ld("intro_sub.png"); footI=ld("intro_foot.png")
T0=0.0; T1=4.6
NI=int(T1*FPS)
for f in range(NI):
    t=f/FPS
    z=1.03+0.05*(t/T1)
    o=cam(bgI,z).convert("RGBA")
    # لوجو: pop عند 0.15s
    p1=clamp((t-0.15)/0.6); s1=1.0+0.22*(1-ease_back(min(p1*1.5,1)))
    lg=pop(logoI,s1)
    o.alpha_composite(fade(lg,ease_io(clamp((t-0.15)/0.35))),((W-lg.width)//2,520))
    # KOROVA wordmark
    o.alpha_composite(fade(wordI,ease_io(clamp((t-0.75)/0.5))),((W-wordI.width)//2,1200))
    o.alpha_composite(fade(recI, ease_io(clamp((t-0.95)/0.5))),((W-recI.width)//2,1262))
    # خط ذهبي يكبر
    lw=int(240*ease_io(clamp((t-1.15)/0.6)))
    if lw>1:
        lay=Image.new("RGBA",(W,H),(0,0,0,0)); ImageDraw.Draw(lay).rectangle([W//2-lw//2,1330,W//2+lw//2,1334],fill=(255,209,102,255))
        o.alpha_composite(lay)
    # الحلقة
    o.alpha_composite(fade(epI,ease_io(clamp((t-1.5)/0.5))),((W-epI.width)//2,1390))
    # العنوان
    o.alpha_composite(fade(ttlI,ease_io(clamp((t-1.85)/0.6))),((W-ttlI.width)//2,1450))
    o.alpha_composite(fade(subI,ease_io(clamp((t-2.15)/0.5))),((W-subI.width)//2,1550))
    o.alpha_composite(fade(footI,ease_io(clamp((t-2.4)/0.5))),((W-footI.width)//2,1760))
    o.alpha_composite(FRAME)
    emit(o)
print("✅ intro →",n,flush=True)

# ═══════════ 5 مشاهد (4.2s للمشهد) ═══════════
CARDS=json.load(open(os.environ.get('CARDS_JSON','cards.json')))
for idx,it in enumerate(CARDS):
    m=json.load(open(f"q{idx}_meta.json")); CY=m["CY"]
    bg=Image.open(it["photo"]).convert("RGB")
    base=ld(f"q{idx}_base.png"); num=ld(f"q{idx}_num.png"); name=ld(f"q{idx}_name.png")
    talk=ld(f"q{idx}_talk.png"); foot=ld(f"q{idx}_footer.png")
    n0=int(0.75*FPS)
    for f in range(n0):
        p=f/n0; e=ease(p)
        emit(comp(cam(bg,1.05-0.05*e,26*(1-e)), base, [], int(CY+110*(1-e)), e))
    def stage(t0,t1,lay,fn):
        ns=int((t1-t0)*FPS)
        for f in range(ns):
            p=f/ns; emit(comp(cam(bg,1.0), base, fn(lay,p), CY))
    stage(0.75,1.20,num,  lambda L,p:[fade(pop(L,1.12-0.12*ease_back(min(p*1.4,1))),ease_io(min(p*2,1)))])
    stage(1.20,1.55,name, lambda L,p:[fade(L,ease_io(p))])
    stage(1.55,2.00,talk, lambda L,p:[fade(L,ease_io(p))])
    stage(2.00,2.25,foot, lambda L,p:[fade(L,ease_io(p))])
    nh=int(5.95*FPS)
    for f in range(nh):
        emit(comp(cam(bg,1.0+0.035*(f/nh)), base, [num,name,talk,foot], CY))
    print(f"✅ {idx} {it['name']} → {n}",flush=True)

# ═══════════ CTA ═══════════
cta=Image.open("cta_bg.png").convert("RGB")
nc=int(3.0*FPS)
for f in range(nc):
    p=f/nc; o=cam(cta,1.0+0.04*p).convert("RGBA"); o.alpha_composite(FRAME); emit(o)
print("TOTAL",n,round(n/FPS,2),"s")
