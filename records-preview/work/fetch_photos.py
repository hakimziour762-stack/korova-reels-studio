import os, json, re, html, unicodedata
import urllib.parse, urllib.request
import time, hashlib
from pathlib import Path
from io import BytesIO
from PIL import Image, ImageOps

UA = "KorovaRecords/1.0"
KEYWORDS = re.compile(
    r"celebrat(?:e[ds]?|ing|ion)|jubel|celebrando|celebracion|celebração",
    re.I
)

# الأسماء الحالية في ملف المعاينة.
# لأي لاعب جديد، أضف nameEn إلى بطاقته في cards.json.
NAMES = {
    "إيرلينغ هالاند": "Erling Haaland",
    "رافينيا": "Raphinha",
    "غوستاڤو ڤاريلي": "Gustavo Varela",
    "نيكلاس فولكروغ": "Niclas Füllkrug",
    "لاسين سينايوكو": "Lassine Sinayoko",
}

def normal(s):
    s = html.unescape(re.sub(r"<[^>]*>", " ", s or ""))
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()

def valid(name, caption):
    n, c = normal(name), normal(caption)
    match = re.search(
        r"(?<![a-z0-9])" + re.escape(n) + r"(?![a-z0-9])",
        c
    )
    return bool(n and match and KEYWORDS.search(caption))

def get_json(url):
    request = urllib.request.Request(
        url,
        headers={"User-Agent": UA, "Accept": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)

def pixabay(name):
    key = os.environ.get("PIXABAY_API_KEY")
    if not key:
        raise ValueError("PIXABAY_API_KEY missing")

    cache = Path(
        os.environ.get("PHOTO_CACHE_DIR", "/tmp/korova-photo-cache")
    )
    cache.mkdir(parents=True, exist_ok=True)

    query = name + " goal celebration"
    filename = hashlib.sha256(query.encode()).hexdigest() + ".json"
    cachefile = cache / filename

    if cachefile.exists() and time.time() - cachefile.stat().st_mtime < 86400:
        data = json.loads(cachefile.read_text(encoding="utf-8"))
    else:
        args = {
            "key": key,
            "q": query,
            "image_type": "photo",
            "per_page": 30,
            "safesearch": "true",
        }
        try:
            data = get_json(
                "https://pixabay.com/api/?" + urllib.parse.urlencode(args)
            )
        except Exception:
            # لا نطبع الرابط لأنه يحتوي على المفتاح.
            raise RuntimeError("Pixabay request failed") from None

        cachefile.write_text(
            json.dumps(data, ensure_ascii=False),
            encoding="utf-8"
        )

    for image in data.get("hits", []):
        caption = image.get("tags", "")
        if valid(name, caption):
            yield (
                image.get("largeImageURL") or image.get("webformatURL"),
                image.get("pageURL"),
                "Pixabay",
                caption,
            )

def commons(name):
    args = {
        "action": "query",
        "generator": "search",
        "gsrsearch": f'"{name}" celebration',
        "gsrnamespace": "6",
        "gsrlimit": "20",
        "prop": "imageinfo",
        "iiprop": "url|extmetadata",
        "format": "json",
    }
    data = get_json(
        "https://commons.wikimedia.org/w/api.php?"
        + urllib.parse.urlencode(args)
    )
    for page in data.get("query", {}).get("pages", {}).values():
        info = (page.get("imageinfo") or [{}])[0]
        meta = info.get("extmetadata", {})
        description = meta.get("ImageDescription", {}).get("value", "")
        caption = page.get("title", "") + " " + description

        if valid(name, caption):
            yield (
                info.get("url"),
                info.get("descriptionurl"),
                "Wikimedia Commons",
                caption,
            )

def openverse(name):
    args = {"q": f'"{name}" celebration', "page_size": 20}
    data = get_json(
        "https://api.openverse.org/v1/images/?"
        + urllib.parse.urlencode(args)
    )
    for image in data.get("results", []):
        caption = (image.get("title") or "") + " " + (
            image.get("description") or ""
        )
        if valid(name, caption):
            yield (
                image.get("url"),
                image.get("foreign_landing_url"),
                "Openverse",
                caption,
            )

def save_image(url, dest):
    if not url or urllib.parse.urlparse(url).scheme != "https":
        raise ValueError("HTTPS required")

    request = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(request, timeout=20) as response:
        if urllib.parse.urlparse(response.geturl()).scheme != "https":
            raise ValueError("HTTPS redirect required")
        if not response.headers.get_content_type().startswith("image/"):
            raise ValueError("Not an image")
        data = response.read(12_000_001)

    if len(data) > 12_000_000:
        raise ValueError("Image too large")

    Image.MAX_IMAGE_PIXELS = 40_000_000
    with Image.open(BytesIO(data)) as image:
        image = ImageOps.exif_transpose(image).convert("RGB")
        if min(image.size) < 300:
            raise ValueError("Image too small")
        image.save(dest, "JPEG", quality=90)

def main():
    with open("cards.json", encoding="utf-8") as f:
        cards = json.load(f)

    tmp = Path(os.environ["PHOTO_TMP_DIR"])
    tmp.mkdir(parents=True, exist_ok=True)
    errors = []

    for i, card in enumerate(cards):
        name = card.get("nameEn") or NAMES.get(card.get("name"), "")
        if not name:
            errors.append(f'{card.get("name")}: missing nameEn')
            continue

        selected = None

        for provider in (pixabay, commons, openverse):
            try:
                for url, source, provider_name, caption in provider(name):
                    try:
                        dest = tmp / f"player-{i}.jpg"
                        save_image(url, dest)
                        selected = (source, provider_name, caption)
                        break
                    except Exception as exc:
                        print("Image skipped:", exc, flush=True)
            except Exception as exc:
                print(provider.__name__, exc, flush=True)

            if selected:
                break

        if not selected:
            errors.append(f"{name}: no matching celebration photo")
            continue

        card.update(
            photo=str(dest.resolve()),
            photoKind="celebration",
            photoSource=selected[0],
            photoCaption=selected[2],
            focus=0.3,
        )
        print(name, selected[1], selected[0], flush=True)

    if errors:
        raise SystemExit("NO RENDER: " + "; ".join(errors))

    with open(tmp / "cards-live.json", "w", encoding="utf-8") as f:
        json.dump(cards, f, ensure_ascii=False, indent=2)

if __name__ == "__main__":
    main()
