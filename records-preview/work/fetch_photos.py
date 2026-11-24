import os, json, re, html, unicodedata, urllib.parse, urllib.request, time, hashlib
from pathlib import Path
from io import BytesIO
from PIL import Image, ImageOps

UA = 'KorovaRecords/1.0 (automated football images)'
KEYWORDS = re.compile(r'celebrat(?:e[ds]?|ing|ion)|jubel|celebrando|celebracion|celebração', re.I)
NAMES = {'إيرلينغ هالاند':'Erling Haaland', 'رافينيا':'Raphinha', 'غوستاڤو ڤاريلي':'Gustavo Varela', 'نيكلاس فولكروغ':'Niclas Füllkrug', 'لاسين سينايوكو':'Lassine Sinayoko'}

def normal(s):
    s = unicodedata.normalize('NFKD', html.unescape(re.sub(r'<[^>]*>', ' ', s or '')))
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in s if not unicodedata.combining(c)).lower()).strip()

def valid(name, caption, kind="celebration"):
    n, c = normal(name), normal(caption)
    name_ok = bool(n and re.search(r'(?<![a-z0-9])'+re.escape(n)+r'(?![a-z0-9])', c))
    if kind == 'celebration': return bool(name_ok and KEYWORDS.search(caption))
    if kind == 'stadium': return bool(name_ok and re.search(r'stadium|stadion|estadio|stadio|stad|arena|park|ground', c))
    if kind == 'match': return bool(name_ok and re.search(r'football|soccer|match|champions|league', c))
    return False

def get(url, headers=None):
    # retry/backoff على 429 و5xx — المزوّدين كيحيدو الـIP مؤقتاً
    h = {'User-Agent':UA, 'Accept':'application/json'}
    if headers: h.update(headers)
    last = None
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers=h)
            with urllib.request.urlopen(request, timeout=15) as response: return json.load(response)
        except Exception as e:
            last = e
            code = getattr(e, 'code', None)
            if attempt < 3 and (code in (429, 500, 502, 503, 504) or code is None):
                time.sleep([3, 8, 15][attempt]); continue
            raise
    raise last

def pixabay(name, query, kind):
    key=os.environ.get('PIXABAY_API_KEY')
    if not key: return
    cache=Path(os.environ.get('PHOTO_CACHE_DIR', '/tmp/korova-photo-cache'))
    cache.mkdir(parents=True,exist_ok=True)
    q=query
    cachefile=cache/(hashlib.sha256(q.encode()).hexdigest()+'.json')
    if cachefile.exists() and time.time()-cachefile.stat().st_mtime < 86400:
        data=json.loads(cachefile.read_text(encoding='utf-8'))
    else:
        args={'key':key,'q':q,'image_type':'photo','per_page':30,'safesearch':'true'}
        # Never log the API URL: it contains a secret.
        try: data=get('https://pixabay.com/api/?'+urllib.parse.urlencode(args))
        except Exception: raise RuntimeError('Pixabay request failed') from None
        cachefile.write_text(json.dumps(data,ensure_ascii=False),encoding='utf-8')
    for img in data.get('hits',[]):
        caption=img.get('tags','')
        if valid(name, caption, kind):
            yield (img.get('largeImageURL') or img.get('webformatURL'),img.get('pageURL'),'Pixabay',caption)

def commons(name, query, kind):
    # حتى 3 صيغ بحث — ملفات المشاهير كاينة فالكومونز بأسماء مختلفة
    for q in dict.fromkeys([query, name + ' football', name]):
        args={'action':'query','generator':'search','gsrsearch':q,'gsrnamespace':'6','gsrlimit':'40','prop':'imageinfo','iiprop':'url|extmetadata','format':'json'}
        try: data=get('https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(args))
        except Exception: continue
        for page in data.get('query',{}).get('pages',{}).values():
            info=(page.get('imageinfo') or [{}])[0]; meta=info.get('extmetadata',{})
            caption=page.get('title','')+' '+meta.get('ImageDescription',{}).get('value','')
            if valid(name, caption, kind): yield (info.get('url'),info.get('descriptionurl'),'Wikimedia Commons',caption)

def openverse(name, query, kind):
    try: data=get('https://api.openverse.org/v1/images/?'+urllib.parse.urlencode({'q':query,'page_size':50}))
    except Exception: return
    for img in data.get('results',[]):
        caption=(img.get('title') or '')+' '+(img.get('description') or '')
        if valid(name, caption, kind): yield (img.get('url'),img.get('foreign_landing_url'),'Openverse',caption)

def pexels(name, query, kind):
    key=os.environ.get('PEXELS_API_KEY')
    if not key: return
    data=get('https://api.pexels.com/v1/search?'+urllib.parse.urlencode({'query':query,'per_page':30}), headers={'Authorization':key})
    for img in data.get('photos',[]):
        caption=(img.get('alt') or '')+' pexels'
        if valid(name, caption, kind):
            src=img.get('src') or {}
            yield (src.get('large2x') or src.get('large') or src.get('original'), img.get('url'), 'Pexels', caption)

def unsplash(name, query, kind):
    key=os.environ.get('UNSPLASH_API_KEY')
    if not key: return
    data=get('https://api.unsplash.com/search/photos?'+urllib.parse.urlencode({'query':query,'per_page':30}), headers={'Authorization':'Client-ID '+key})
    for img in data.get('results',[]):
        caption=(img.get('alt_description') or img.get('description') or '')+' unsplash'
        if valid(name, caption, kind):
            urls=img.get('urls') or {}
            yield (urls.get('full') or urls.get('regular'), (img.get('links') or {}).get('html'), 'Unsplash', caption)

def thesportsdb(name, query, kind):
    # لاعبين/فرق/ملعب — بدون مفتاح (TheSportsDB free tier)
    q=urllib.parse.quote(name)
    try: data=get('https://www.thesportsdb.com/api/v1/json/3/searchplayers.php?p='+q)
    except Exception: data=None
    for p in (data or {}).get('players') or []:
        if str(p.get('strSport') or '').lower() not in ('soccer','football'): continue
        caption=' '.join([str(p.get('strPlayer') or ''), str(p.get('strTeam') or ''), 'soccer football', str(p.get('strDescriptionEN') or '')[:200]])
        if valid(name, caption, kind):
            for u in (p.get('strCutout'), p.get('strRender'), p.get('strThumb'), p.get('strBanner')):
                if u:
                    yield (u, 'https://www.thesportsdb.com/', 'TheSportsDB', caption); break
    try: data=get('https://www.thesportsdb.com/api/v1/json/3/searchteams.php?t='+q)
    except Exception: data=None
    for t in (data or {}).get('teams') or []:
        caption=' '.join([str(t.get('strTeam') or ''), str(t.get('strStadium') or ''), 'stadium soccer football'])
        if valid(name, caption, kind):
            for u in (t.get('strStadiumThumb'), t.get('strThumb'), t.get('strBadge'), t.get('strBanner')):
                if u:
                    yield (u, 'https://www.thesportsdb.com/', 'TheSportsDB', caption); break

# 6 مصادر — الأحرار أولاً ثم TheSportsDB ثم صورة محايدة أخيرة
PROVIDERS = (pixabay, commons, openverse, pexels, unsplash, thesportsdb)

def save_image(url, dest):
    if not url or urllib.parse.urlparse(url).scheme != 'https': raise ValueError('HTTPS required')
    req=urllib.request.Request(url,headers={'User-Agent':UA})
    with urllib.request.urlopen(req,timeout=20) as r:
        if urllib.parse.urlparse(r.geturl()).scheme != 'https' or not r.headers.get_content_type().startswith('image/'): raise ValueError('not an HTTPS image')
        data=r.read(12000001)
    if len(data)>12000000: raise ValueError('image too large')
    Image.MAX_IMAGE_PIXELS=40000000
    with Image.open(BytesIO(data)) as im:
        im=ImageOps.exif_transpose(im)
        if im.mode in ('RGBA','LA','P'):
            im=im.convert('RGBA')
            bg=Image.new('RGB', im.size, (255,255,255))
            bg.paste(im, mask=im.split()[-1])
            im=bg
        else:
            im=im.convert('RGB')
        if min(im.size)<300: raise ValueError('image too small')
        im.save(dest,'JPEG',quality=90)

def main():
    cards=json.load(open('cards.json',encoding='utf-8'))
    tmp=Path(os.environ['PHOTO_TMP_DIR']); tmp.mkdir(parents=True,exist_ok=True)
    errors=[]
    used=set()
    for i, card in enumerate(cards):
        name=card.get('nameEn') or NAMES.get(card.get('name'), '')
        if not name: errors.append(f'{card.get("name")}: missing nameEn'); continue
        kind=card.get('photoKind','celebration')
        query=card.get('photoSearch') or name+' goal celebration'
        selected=None
        for provider in PROVIDERS:
            try:
                for url,source,provider_name,caption in provider(name,query,kind):
                    if not url or url in used: continue
                    try:
                        dest=tmp/f'player-{i}.jpg'; save_image(url,dest)
                        selected=(source,provider_name,caption); break
                    except Exception as exc: print('Image skipped:',exc,flush=True)
            except Exception as exc: print(provider.__name__,exc,flush=True)
            if selected: break
        if not selected:
            # أخير أخير: صورة محايدة من مزوّد حرّ (ملعب/كرة) مُتحقَّق منها — «ما يحبسش أبداً»
            fb = card.get('photoFallback') or {'name':'stadium','query':'football stadium night','kind':'stadium'}
            for provider in PROVIDERS:
                try:
                    for url,source,provider_name,caption in provider(fb.get('name','stadium'), fb.get('query','football stadium night'), fb.get('kind','stadium')):
                        if not url or url in used: continue
                        try:
                            dest=tmp/f'player-{i}.jpg'; save_image(url,dest)
                            selected=(source,provider_name,caption); break
                        except Exception as exc: print('Image skipped:',exc,flush=True)
                except Exception as exc: print(provider.__name__,exc,flush=True)
                if selected: break
            if selected:
                card['photoFallbackUsed']=True
                print(f'{name}: fallback neutral photo ({selected[1]})',flush=True)
        if not selected: errors.append(f'{name}: no matching {kind} photo'); continue
        used.add(url)
        card.update(photo=str(dest.resolve()),photoKind=kind,photoSource=selected[0],photoCaption=selected[2],focus=0.3)
        print(name,selected[1],selected[0],flush=True)
    if errors: raise SystemExit('NO RENDER: '+ '; '.join(errors))
    with open(tmp/'cards-live.json','w',encoding='utf-8') as f: json.dump(cards,f,ensure_ascii=False,indent=2)
if __name__=='__main__': main()
