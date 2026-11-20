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

def get(url):
    request = urllib.request.Request(url, headers={'User-Agent':UA, 'Accept':'application/json'})
    with urllib.request.urlopen(request, timeout=15) as response: return json.load(response)

def pixabay(name, query, kind):
    key=os.environ.get('PIXABAY_API_KEY')
    if not key: raise ValueError('PIXABAY_API_KEY missing')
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
    args={'action':'query','generator':'search','gsrsearch':query,'gsrnamespace':'6','gsrlimit':'20','prop':'imageinfo','iiprop':'url|extmetadata','format':'json'}
    data=get('https://commons.wikimedia.org/w/api.php?'+urllib.parse.urlencode(args))
    for page in data.get('query',{}).get('pages',{}).values():
        info=(page.get('imageinfo') or [{}])[0]; meta=info.get('extmetadata',{})
        caption=page.get('title','')+' '+meta.get('ImageDescription',{}).get('value','')
        if valid(name, caption, kind): yield (info.get('url'),info.get('descriptionurl'),'Wikimedia Commons',caption)

def openverse(name, query, kind):
    data=get('https://api.openverse.org/v1/images/?'+urllib.parse.urlencode({'q':query,'page_size':20}))
    for img in data.get('results',[]):
        caption=(img.get('title') or '')+' '+(img.get('description') or '')
        if valid(name, caption, kind): yield (img.get('url'),img.get('foreign_landing_url'),'Openverse',caption)

def save_image(url, dest):
    if not url or urllib.parse.urlparse(url).scheme != 'https': raise ValueError('HTTPS required')
    req=urllib.request.Request(url,headers={'User-Agent':UA})
    with urllib.request.urlopen(req,timeout=20) as r:
        if urllib.parse.urlparse(r.geturl()).scheme != 'https' or not r.headers.get_content_type().startswith('image/'): raise ValueError('not an HTTPS image')
        data=r.read(12000001)
    if len(data)>12000000: raise ValueError('image too large')
    Image.MAX_IMAGE_PIXELS=40000000
    with Image.open(BytesIO(data)) as im:
        im=ImageOps.exif_transpose(im).convert('RGB')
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
        for provider in (pixabay,commons,openverse):
            try:
                for url,source,provider_name,caption in provider(name,query,kind):
                    if not url or url in used: continue
                    try:
                        dest=tmp/f'player-{i}.jpg'; save_image(url,dest)
                        selected=(source,provider_name,caption); break
                    except Exception as exc: print('Image skipped:',exc,flush=True)
            except Exception as exc: print(provider.__name__,exc,flush=True)
            if selected: break
        if not selected: errors.append(f'{name}: no matching celebration photo'); continue
        used.add(url)
        card.update(photo=str(dest.resolve()),photoKind=kind,photoSource=selected[0],photoCaption=selected[2],focus=0.3)
        print(name,selected[1],selected[0],flush=True)
    if errors: raise SystemExit('NO RENDER: '+ '; '.join(errors))
    with open(tmp/'cards-live.json','w',encoding='utf-8') as f: json.dump(cards,f,ensure_ascii=False,indent=2)
if __name__=='__main__': main()
