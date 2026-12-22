# -*- coding: utf-8 -*-
from PIL import Image, ImageDraw, ImageFilter
import numpy as np, json, os

W, H = 1080, 1920
FPS = 30
CW = json.load(open("cw.json"))["CW"]
CX0 = 52
GOLD = (255, 209, 102, 255)

def ease(t): return 1 - (1 - t) ** 3
def ease_io(t): return 3 * t * t - 2 * t * t * t
def ease_back(t):
    c = 1.8
    return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))

_c = {}
def ld(p):
    if p not in _c:
        _c[p] = Image.open(p).convert("RGBA")
    return _c[p]

def cam(bg, z, dy=0):
    nw, nh = int(W * z), int(H * z)
    im = bg.resize((nw, nh), Image.BILINEAR)
    x0 = (nw - W) // 2
    y0 = max(0, min(nh - H, (nh - H) // 2 + int(dy)))
    return im.crop((x0, y0, x0 + W, y0 + H))

def draw_progress_bar(im, progress):
    d = ImageDraw.Draw(im)
    px0, px1, py = 56, W - 56, 86
    d.rounded_rectangle([px0, py, px1, py + 7], radius=4, fill=(255, 255, 255, 42))
    pw = int((px1 - px0) * clamp(progress))
    if pw > 6:
        d.rounded_rectangle([px0, py, px0 + pw, py + 7], radius=4, fill=GOLD)
    return im

CARDS = json.load(open(os.environ.get("CARDS_JSON", "cards.json"), encoding="utf-8"))
N_INTRO = int(2.0 * FPS)
N_CTA = 0  # end screen off; int(2.8 * FPS) brings it back

card_schedules = []
for idx, it in enumerate(CARDS):
    words = len(str(it.get("talk") or "").split())
    hold_s = max(2.6, min(3.2, 1.6 + 0.1 * words))
    card_schedules.append((
        int(0.35 * FPS),
        int(0.25 * FPS),
        int(0.20 * FPS),
        int(0.25 * FPS),
        int(0.15 * FPS),
        int(hold_s * FPS),
    ))

TOTAL_FRAMES = N_INTRO + sum(sum(s) for s in card_schedules) + N_CTA
n = 0

def emit(im):
    global n
    o = im.convert("RGBA")
    draw_progress_bar(o, (n + 1) / max(1, TOTAL_FRAMES))
    o.convert("RGB").save(f"fr_{n:04d}.jpg", quality=90)
    n += 1

def fade(img, a):
    if a >= 1:
        return img
    o = img.copy()
    o.putalpha(img.split()[3].point(lambda v: int(v * clamp(a))))
    return o

def pop(img, sc):
    if sc <= 1.001:
        return img
    nw, nh = int(img.width * sc), int(img.height * sc)
    t = Image.new("RGBA", (img.width, img.height), (0, 0, 0, 0))
    t.alpha_composite(img.resize((nw, nh), Image.BILINEAR), ((img.width - nw) // 2, (img.height - nh) // 2))
    return t

def make_shadow(ch):
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rectangle([CX0 + 10, 16, CX0 + CW + 10, ch + 16], fill=(0, 0, 0, 190))
    return sh.filter(ImageFilter.GaussianBlur(28))

def comp(bgcrop, shadow_layer, card_img, cy, t=1.0):
    out = bgcrop.convert("RGBA").copy()
    if shadow_layer is not None:
        out.alpha_composite(shadow_layer, (0, cy))
    c = card_img if t >= 1 else fade(card_img, t)
    out.alpha_composite(c, (CX0, cy))
    return out

# ═══════════ 1) مقدمة خاطفة 2.5s — العنوان والهوك فوراً ═══════════
bgI = Image.open("intro_bg.png").convert("RGB")
logoI = ld("intro_logo.png")
wordI = ld("intro_word.png")
epI = ld("intro_ep.png")
ttlI = ld("intro_ttl.png")
subI = ld("intro_sub.png")
footI = ld("intro_foot.png")
layout = json.load(open("intro_layout.json"))

T1 = N_INTRO / FPS
for f in range(N_INTRO):
    t = f / FPS
    s = t + 1.0  # logo and title visible from frame 0 (reel cover)
    z = 1.02 + 0.05 * (t / T1)
    o = cam(bgI, z).convert("RGBA")

    p_lg = clamp(s / 0.35)
    lg = pop(logoI, 1.0 + 0.14 * (1 - ease_back(min(p_lg * 1.4, 1))))
    o.alpha_composite(fade(lg, ease_io(clamp(s / 0.25))), ((W - lg.width) // 2, layout["y_logo"]))
    o.alpha_composite(fade(wordI, ease_io(clamp((s - 0.05) / 0.25))), ((W - wordI.width) // 2, layout["y_word"]))
    o.alpha_composite(fade(epI, ease_io(clamp((s - 0.10) / 0.28))), ((W - epI.width) // 2, layout["y_ep"]))

    p_ttl = clamp((s - 0.14) / 0.36)
    dy_ttl = int(28 * (1 - ease(p_ttl)))
    o.alpha_composite(fade(ttlI, ease_io(p_ttl)), ((W - ttlI.width) // 2, layout["y_ttl"] + dy_ttl))

    o.alpha_composite(fade(subI, ease_io(clamp((t - 0.48) / 0.35))), ((W - subI.width) // 2, layout["y_sub"]))
    o.alpha_composite(fade(footI, ease_io(clamp((t - 0.65) / 0.35))), ((W - footI.width) // 2, layout["y_foot"]))
    emit(o)
print("✅ intro →", n, flush=True)

# ═══════════ 2) البطاقات بإيقاع سريع وحركة مستمرة ═══════════
for idx, it in enumerate(CARDS):
    m = json.load(open(f"q{idx}_meta.json"))
    CY = m["CY"]
    bg = Image.open(it["photo"]).convert("RGB")
    base = ld(f"q{idx}_base.png")
    num = ld(f"q{idx}_num.png")
    name = ld(f"q{idx}_name.png")
    talk = ld(f"q{idx}_talk.png")
    foot = ld(f"q{idx}_footer.png")
    n_slide, n_num, n_name, n_talk, n_foot, n_hold = card_schedules[idx]

    # حساب الظل والبطاقات المركّبة مرة واحدة لكل بطاقة لتسريع المعالجة ×4
    sh = Image.new("RGBA", (W, base.height + 80), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rectangle([CX0 + 10, 24, CX0 + CW + 10, base.height + 24], fill=(0, 0, 0, 190))
    sh = sh.filter(ImageFilter.GaussianBlur(24))

    s1 = base.copy(); s1.alpha_composite(num)
    s2 = s1.copy(); s2.alpha_composite(name)
    s3 = s2.copy(); s3.alpha_composite(talk)
    s4 = s3.copy(); s4.alpha_composite(foot)

    for f in range(n_slide):
        p = f / max(1, n_slide)
        e = ease(p)
        cur_cy = int(CY + 95 * (1 - e))
        out = cam(bg, 1.05 - 0.04 * e, 24 * (1 - e)).convert("RGBA")
        out.alpha_composite(fade(sh, e), (0, max(0, cur_cy - 8)))
        out.alpha_composite(fade(base, e), (CX0, cur_cy))
        emit(out)

    for f in range(n_num):
        p = f / max(1, n_num)
        out = comp(cam(bg, 1.01), sh, base, CY)
        out.alpha_composite(fade(pop(num, 1.14 - 0.14 * ease_back(min(p * 1.4, 1))), ease_io(min(p * 2, 1))), (CX0, CY))
        emit(out)

    for f in range(n_name):
        p = f / max(1, n_name)
        out = comp(cam(bg, 1.01 + 0.005 * p), sh, s1, CY)
        out.alpha_composite(fade(name, ease_io(p)), (CX0, CY))
        emit(out)

    for f in range(n_talk):
        p = f / max(1, n_talk)
        out = comp(cam(bg, 1.015 + 0.005 * p), sh, s2, CY)
        out.alpha_composite(fade(talk, ease_io(p)), (CX0, CY))
        emit(out)

    for f in range(n_foot):
        p = f / max(1, n_foot)
        out = comp(cam(bg, 1.02), sh, s3, CY)
        out.alpha_composite(fade(foot, ease_io(p)), (CX0, CY))
        emit(out)

    for f in range(n_hold):
        emit(comp(cam(bg, 1.02 + 0.035 * (f / max(1, n_hold))), sh, s4, CY))
    print(f"✅ {idx} {it['name']} → {n}", flush=True)

# ═══════════ 3) شاشة التفاعل النهائية (CTA) ═══════════
cta = Image.open("cta_bg.png").convert("RGB")
for f in range(N_CTA):
    p = f / max(1, N_CTA)
    emit(cam(cta, 1.0 + 0.04 * p).convert("RGBA"))
print("TOTAL", n, round(n / FPS, 2), "s")
