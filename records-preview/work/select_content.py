# -*- coding: utf-8 -*-
# ريلز الأرقام — مولّد المحتوى الذاتي (v2.1 — 2026-11-24):
#   يجيب البيانات الحيّة من ووركر كوروفا (هدّافون/صنّاع لكل دوري) ويكتب cards.json + section.json.
#   كل تشغيلة = دوري + نوع مختلف؛ وإذا لقى أقل من 5 أسماء قابلة للتصوير كيتخطى للدوري الموالي.
#   الأسماء: ar.wikipedia (عنوان ثم بحث) ثم Wikidata — مع تطبيع عربي (دونيلول→دونيل).
#   الفشل الآمن: يبقى المحتوى السابق + قسم كلاسيكي بالتناوب — الريلز ما يحبسش أبداً.
import json
import os
import re
import time
import datetime
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
WORKER = (os.environ.get("KOROVA_MATCH_WORKER") or "https://korovasa.hakimziour762.workers.dev").rstrip("/")
UA = "KorovaRecords/1.0 (numbers reels content)"

LEAGUES = [
    {"id": "47", "name": "الدوري الإنجليزي", "en": "premier-league"},
    {"id": "87", "name": "الدوري الإسباني", "en": "la-liga"},
    {"id": "42", "name": "دوري أبطال أوروبا", "en": "ucl"},
    {"id": "55", "name": "الدوري الإيطالي", "en": "serie-a"},
    {"id": "54", "name": "الدوري الألماني", "en": "bundesliga"},
    {"id": "53", "name": "الدوري الفرنسي", "en": "ligue-1"},
    {"id": "516", "name": "الدوري الجزائري", "en": "algeria"},
    {"id": "77", "name": "كأس العالم", "en": "world-cup"},
    {"id": "9806", "name": "دوري الأمم الأوروبية", "en": "nations-league"},
    {"id": "526", "name": "دوري أبطال أفريقيا", "en": "caf-cl"},
]
CLASSIC_SECTIONS = ["stadiums", "quotes", "tactics"]

# ── بنك المواضيع المُوثَّقة (topics.json): مصدرين فأكثر لكل رقم + تاريخ تحديث ──
try:
    with open(os.path.join(HERE, "topics.json"), encoding="utf-8") as _tf:
        TOPICS = (json.load(_tf) or {}).get("topics") or []
except Exception:
    TOPICS = []


def get_json(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def normalize_ar(s):
    s = re.sub(r'[\u064B-\u0652\u0640]', '', s or '')
    for a, b in (('ڤ', 'ف'), ('ك', 'ك'), ('ة', 'ه'), ('ى', 'ي'), ('أ', 'ا'), ('إ', 'ا'), ('آ', 'ا')):
        s = s.replace(a, b)
    s = re.sub(r'وو+', 'و', s)
    s = re.sub(r'يي+', 'ي', s)
    s = re.sub(r'اا+', 'ا', s)
    return re.sub(r'\s+', ' ', s).strip()


def wiki_title_en(title):
    q = urllib.parse.urlencode({
        "action": "query", "titles": title, "prop": "langlinks",
        "lllang": "en", "lllimit": "1", "format": "json", "redirects": "1",
    })
    d = get_json("https://ar.wikipedia.org/w/api.php?" + q, timeout=12)
    for p in (d.get("query", {}).get("pages", {}) or {}).values():
        ll = p.get("langlinks") or []
        if ll:
            return str(ll[0].get("*") or "").strip() or None
    return None


def wiki_search_en(name):
    q = urllib.parse.urlencode({"action": "query", "list": "search", "srsearch": name, "srlimit": "3", "format": "json"})
    d = get_json("https://ar.wikipedia.org/w/api.php?" + q, timeout=12)
    toks = set(normalize_ar(name).split())
    for s in d.get("query", {}).get("search", []):
        t = str(s.get("title") or "")
        if toks & set(normalize_ar(t).split()):
            time.sleep(0.3)
            en = wiki_title_en(t)
            if en:
                return en
    return None


def wikidata_en(name):
    q = urllib.parse.urlencode({
        "action": "wbsearchentities", "search": name, "language": "ar",
        "uselang": "en", "format": "json", "limit": "3", "type": "item",
    })
    d = get_json("https://www.wikidata.org/w/api.php?" + q, timeout=12)
    for s in d.get("search", []):
        lab = str(s.get("label") or "")
        if lab and all(ord(c) < 0x0600 or c == ' ' for c in lab):
            return lab.strip()
    return None


def resolve_en(name_ar):
    nn = normalize_ar(name_ar)
    for step in (
        lambda: wiki_title_en(name_ar),
        lambda: wiki_title_en(nn),
        lambda: wiki_search_en(nn),
        lambda: wikidata_en(nn),
    ):
        try:
            r = step()
            if r:
                return r
        except Exception:
            pass
        time.sleep(0.4)
    return None


def talk_of(p, kind):
    team = p.get("team") or ""
    if kind == "scorers":
        bits = ["%s أهداف" % p.get("goals", 0)]
        if p.get("pen"):
            bits.append("منها %s من ضربات الجزاء" % p["pen"])
        if p.get("assists"):
            bits.append("مع %s صناعة" % p["assists"])
    else:
        bits = ["%s صناعة" % p.get("assists", 0)]
        if p.get("goals"):
            bits.append("وسجّل %s أهداف" % p["goals"])
    return "، ".join(bits) + (" مع %s هذا الموسم." % team if team else " هذا الموسم.")


def build_for_league(lg, kind, season, round_, players):
    cards = []
    for p in players[:12]:
        if len(cards) >= 5:
            break
        name_ar = str(p.get("player_name") or "").strip()
        if not name_ar or not p.get("team_name"):
            continue
        name_en = resolve_en(name_ar)
        if not name_en:
            continue
        val = p.get("goals") if kind == "scorers" else p.get("assists")
        cards.append({
            "tag": "LIVE · %s %s" % ("هدافو" if kind == "scorers" else "صنّاع أهداف", lg["name"]),
            "n": str(val or 0),
            "unit": "هدفًا" if kind == "scorers" else "صناعة",
            "name": name_ar,
            "nameEn": name_en,
            "place": str(p.get("team_name") or ""),
            "talk": talk_of({
                "goals": int(p.get("goals") or 0),
                "assists": int(p.get("assists") or 0),
                "pen": int(p.get("penalty_goals") or 0),
                "team": str(p.get("team_name") or ""),
            }, kind),
            "src": ("%s %s · بعد الجولة %s" % (lg["name"], season, round_)) if season
                   else ("%s · بعد الجولة %s" % (lg["name"], round_)),
            "photoKind": "match",
            "photoSearch": name_en + " football",
        })
    return cards


def build_live(kind=None):
    day = datetime.date.today()
    idx = day.toordinal()
    kind = kind or ["scorers", "assists"][idx % 2]

    # نحاول حتى 4 دوريات بالتالي — دوري بلا أسماء معروفة = يتخطى
    for attempt in range(4):
        lg = LEAGUES[(idx // 2 + attempt) % len(LEAGUES)]
        sc = get_json(WORKER + "/?type=topscorers&league=" + lg["id"] + "&t=" + str(idx))
        if not sc or not sc.get("success"):
            continue
        st = get_json(WORKER + "/?type=standings&league=" + lg["id"] + "&t=" + str(idx))
        standings = (st or {}).get("standings") or []
        round_ = max([int(r.get("played") or 0) for r in standings] or [0])
        season = (st or {}).get("season") or sc.get("season") or ""
        players = sc.get("topscorers") if kind == "scorers" else sc.get("topassists")
        players = [p for p in (players or []) if p.get("player_name") and p.get("team_name")]
        if len(players) < 5:
            continue
        cards = build_for_league(lg, kind, season, round_, players)
        if len(cards) != 5:
            print("skip:", lg["name"], "(%d/5)" % len(cards))
            continue
        title_word = "هدافو" if kind == "scorers" else "صنّاع أهداف"
        title = ("%s %s %s — بعد الجولة %s" % (title_word, lg["name"], season, round_)) if season \
                else ("%s %s — بعد الجولة %s" % (title_word, lg["name"], round_))
        section = {
            "id": kind,
            "title": title,
            "sourceUrl": "https://www.fotmob.com/leagues/%s" % lg["id"],
            "date": day.isoformat(),
            "cards": len(cards),
            "league": lg["name"],
            "season": season,
            "kind": kind,
        }
        return cards, section
    raise RuntimeError("no league produced 5 resolvable cards")


def build_topic():
    """موضوع موثّق من بنك المواضيع — تناوب يومي عبر topics.json."""
    if not TOPICS:
        raise RuntimeError("topics bank empty")
    day = datetime.date.today()
    topic = TOPICS[day.toordinal() % len(TOPICS)]
    cards = []
    for c in (topic.get("cards") or []):
        c = dict(c)
        c.setdefault("place", "")
        c.setdefault("photoKind", "match")
        if not c.get("photoSearch"):
            c["photoSearch"] = (str(c.get("nameEn") or c.get("name") or "football")) + " football"
        cards.append(c)
    if not cards:
        raise RuntimeError("topic without cards")
    section = {
        "id": "topics",
        "title": str(topic.get("title") or "أرقام KOROVA"),
        "sourceUrl": str(topic.get("sourceUrl") or "https://www.fifa.com/"),
        "date": day.isoformat(),
        "cards": len(cards),
        "kind": "topic",
        "topic": str(topic.get("id") or ""),
        "category": str(topic.get("category") or ""),
    }
    return cards, section


def resolve_manual_content(mode):
    if mode in ("scorers", "assists"):
        return build_live(mode)
    if mode == "documented_topic":
        return build_topic()
    raise ValueError("Unknown Records content mode: %s" % mode)


def main():
    day = datetime.date.today()
    idx = day.toordinal()
    stream = ["scorers", "assists", "topic"]  # تناوب: حي / حي / موضوع موثّق
    today = stream[idx % len(stream)]
    cards = None
    section = None
    mode = os.environ.get("RECORDS_CONTENT_MODE", "auto").strip() or "auto"

    if mode != "auto":
        try:
            cards, section = resolve_manual_content(mode)
            print("MANUAL:", mode, "→", section["id"], "|", section["title"])
        except (RuntimeError, ValueError) as exc:
            raise SystemExit("NO RENDER: %s unavailable (%s); no other content substituted" % (mode, exc)) from exc

    # 1) المصدر الرئيسي لليوم، ثم 2) المصدر الآخر، ثم 3) السابق — ما يحبسش أبداً
    sources = (today, "topic" if today != "topic" else "scorers") if mode == "auto" else ()
    for src in sources:
        try:
            if src == "topic":
                cards, section = build_topic()
                print("TOPIC:", section["id"], "|", section["title"])
            else:
                cards, section = build_live()
                print("LIVE:", section["id"], "|", section["title"])
            break
        except Exception as e:
            print("WARN: %s unavailable (%s)" % (src, str(e)[:120]))
            cards = None
            section = None

    if cards is None:
        with open(os.path.join(HERE, "cards.json"), encoding="utf-8") as f:
            cards = json.load(f)
        if not (isinstance(cards, list) and len(cards) >= 1):
            raise SystemExit("NO RENDER: لا محتوى حي ولا مواضيع ولا بطاقات سابقة")
        section = {
            "id": CLASSIC_SECTIONS[day.toordinal() % len(CLASSIC_SECTIONS)],
            "title": str(cards[0].get("tag") or "أرقام اليوم").split("·")[-1].strip() or "أرقام اليوم",
            "sourceUrl": os.environ.get("RECORDS_SOURCE_URL", "https://korovasa.blogspot.com/").strip(),
            "date": day.isoformat(),
            "cards": len(cards),
        }

    with open(os.path.join(HERE, "cards.json"), "w", encoding="utf-8") as f:
        json.dump(cards, f, ensure_ascii=False, indent=2)
    with open(os.path.join(HERE, "section.json"), "w", encoding="utf-8") as f:
        json.dump(section, f, ensure_ascii=False, indent=2)
    print("section.json →", section["id"], "|", section["title"])


if __name__ == "__main__":
    main()
