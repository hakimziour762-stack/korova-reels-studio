# -*- coding: utf-8 -*-
# ريلز الأرقام — مولّد المحتوى الذاتي (v2.1 — 2026-11-24):
#   يجيب البيانات الحيّة من ووركر كوروفا (هدّافون/صنّاع لكل دوري) ويكتب cards.json + section.json.
#   كل تشغيلة = دوري + نوع مختلف؛ وإذا لقى أقل من 5 أسماء قابلة للتصوير كيتخطى للدوري الموالي.
#   الأسماء: ar.wikipedia (عنوان ثم بحث) ثم Wikidata — مع تطبيع عربي (دونيلول→دونيل).
#   إذا فشل جلب المحتوى الحي والموضوع الموثق، لا نعيد نشر بيانات قديمة.
import json
import os
import re
import time
import datetime
import urllib.parse
import urllib.request
from records_titles import cover_title, live_copy, topic_copy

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
    {"id": "9806", "name": "دوري الأمم الأوروبية", "label": "دوري الأمم الأوروبية (المستوى الأول)", "en": "nations-league"},
    {"id": "526", "name": "دوري أبطال أفريقيا", "en": "caf-cl"},
]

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


def records_title(league, kind, stats, cards=()):
    label = league.get("label") or league["name"]
    raw = str(stats.get("season") or "").strip()
    season = raw if re.fullmatch(r"20\d{2}(?:[/–-]20\d{2})?", raw) else ""
    title, deck = live_copy(label, kind, cards, season)
    return title, deck, season


def build_for_league(lg, kind, season, players):
    cards = []
    for p in players[:12]:
        if len(cards) >= 5:
            break
        name_ar = str(p.get("player_name") or "").strip()
        if not name_ar or not p.get("team_name"):
            continue
        val = p.get("goals") if kind == "scorers" else p.get("assists")
        if not re.fullmatch(r"[0-9]+", str(val)) or int(val) < 1:
            continue
        # Keep the ranking even when a photograph cannot be found.
        name_en = resolve_en(name_ar) or ""
        cards.append({
            "tag": "أرقام · %s" % (lg.get("label") or lg["name"]),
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
            "src": " · ".join(filter(None, (lg.get("label") or lg["name"], season, "FotMob"))),
            "photoKind": "match",
            "photoSearch": name_en + " soccer" if name_en else "",
        })
    return cards


def build_live(kind=None):
    day = datetime.date.today()
    idx = day.toordinal()
    kind = kind or ["scorers", "assists"][idx % 2]

    # نحاول حتى 4 دوريات بالتالي — دوري بلا أرقام كافية = يتخطى
    for attempt in range(4):
        lg = LEAGUES[(idx // 2 + attempt) % len(LEAGUES)]
        sc = get_json(WORKER + "/?type=topscorers&league=" + lg["id"] + "&t=" + str(idx))
        if not sc or not sc.get("success"):
            continue
        st = get_json(WORKER + "/?type=standings&league=" + lg["id"] + "&t=" + str(idx))
        # Table matches played are not a competition round. A table's season
        # is retained for existing dedup identity, not displayed as stats provenance.
        season = (st or {}).get("season") or sc.get("season") or ""
        _, _, stats_season = records_title(lg, kind, sc)
        players = sc.get("topscorers") if kind == "scorers" else sc.get("topassists")
        players = [p for p in (players or []) if p.get("player_name") and p.get("team_name")]
        if len(players) < 5:
            continue
        cards = build_for_league(lg, kind, stats_season, players)
        if len(cards) != 5:
            print("skip:", lg["name"], "(%d/5)" % len(cards))
            continue
        title, deck, _ = records_title(lg, kind, sc, cards)
        section = {
            "id": kind,
            "title": title,
            "coverTitle": cover_title(title),
            "deck": deck,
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
    title, deck = topic_copy(topic)
    section = {
        "id": "topics",
        "title": title,
        "legacyTitle": str(topic.get("title") or "أرقام KOROVA"),
        "coverTitle": cover_title(title),
        "deck": deck,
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
                cards, section = build_live(src)
                print("LIVE:", section["id"], "|", section["title"])
            break
        except Exception as e:
            print("WARN: %s unavailable (%s)" % (src, str(e)[:120]))
            cards = None
            section = None

    if cards is None:
        raise SystemExit("NO RENDER: live data and documented topics unavailable; no stale replay")

    with open(os.path.join(HERE, "cards.json"), "w", encoding="utf-8") as f:
        json.dump(cards, f, ensure_ascii=False, indent=2)
    with open(os.path.join(HERE, "section.json"), "w", encoding="utf-8") as f:
        json.dump(section, f, ensure_ascii=False, indent=2)
    print("section.json →", section["id"], "|", section["title"])


if __name__ == "__main__":
    main()
