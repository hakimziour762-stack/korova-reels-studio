/**
 * KOROVA — اختيار الخبر للريل: أحدث خبر + أولوية للأندية والمنتخبات والمؤسسات الكبرى
 * v1.0 — بلا أي dependency (ما كاينش npm install)
 *
 * الاستعمال:
 *   node news-priority.mjs --dry                 # يشوف شنو غادي يختار (بلا ما ينشر)
 *   node news-priority.mjs --json picked.json    # يحفظ النتيجة
 *   node news-priority.mjs --self-test           # اختبار المنطق محليًا
 *
 * من داخل run-news-reel.mjs:
 *   import { pickTopStory } from "./news-priority.mjs";
 *   const pick = await pickTopStory({ seenIds, now: Date.now() });
 *   if (!pick) return { skipped: "ما لقيناش خبر جديد" };
 */

// ─────────────────────────────────────────────────────────────
// 1) المصادر   (زيد/حيّد كما تحب — كلشي فـبلاصة وحدة)
//    • Google News RSS مستقر وما كيتعطّلش، وكيقبل بحث عربي/إنجليزي
//    • فيدات رسمية كتعطي أولوية أعلى (official)
// ─────────────────────────────────────────────────────────────
export const SOURCES = [
  // ── رسمي (أعلى ثقة) ────────────────────────────────────────
  { id: "uefa",     kind: "official", lang: "en", weight: 30, url: "https://www.uefa.com/rssfeed/news/uefa.com/latest/news.rss" },
  { id: "fifa",     kind: "official", lang: "en", weight: 30, url: "https://www.fifa.com/rss/index.xml" },
  // cafonline.com/rss/news ⇒ 404 (تأكدنا) — كنعوّضو بـGoogle News المضبوط
  { id: "caf",      kind: "official", lang: "en", weight: 28, url: "https://news.google.com/rss/search?q=CAF+OR+%22Africa+Cup%22+OR+%22Champions+League%22+Africa+when:2d&hl=en-US&gl=US&ceid=US:en" },
  { id: "faf",      kind: "official", lang: "ar", weight: 26, url: "https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%A7%D8%AA%D8%AD%D8%A7%D8%AF+%D8%A7%D9%84%D8%AC%D8%B2%D8%A7%D8%A6%D8%B1%D9%8A+%D9%84%D9%83%D8%B1%D8%A9+%D8%A7%D9%84%D9%82%D8%AF%D9%85&hl=ar&gl=DZ&ceid=DZ:ar" },

  // ── وكالات/صحافة كبيرة ─────────────────────────────────────
  { id: "bbc",      kind: "media", lang: "en", weight: 22, url: "https://feeds.bbci.co.uk/sport/football/rss.xml" },
  { id: "guardian", kind: "media", lang: "en", weight: 20, url: "https://www.theguardian.com/football/rss" },
  { id: "sky",      kind: "media", lang: "en", weight: 20, url: "https://www.skysports.com/rss/12040" },
  { id: "espn",     kind: "media", lang: "en", weight: 18, url: "https://www.espn.com/espn/rss/soccer/news" },
  { id: "reuters",  kind: "media", lang: "en", weight: 24, url: "https://news.google.com/rss/search?q=football+when:1d+site:reuters.com&hl=en-US&gl=US&ceid=US:en" },

  // ── عربي ──────────────────────────────────────────────────
  { id: "gnews-ar", kind: "media", lang: "ar", weight: 20, url: "https://news.google.com/rss/search?q=%D9%83%D8%B1%D8%A9+%D8%A7%D9%84%D9%82%D8%AF%D9%85+when:1d&hl=ar&gl=DZ&ceid=DZ:ar" },
  { id: "gnews-dz", kind: "media", lang: "ar", weight: 24, url: "https://news.google.com/rss/search?q=%D8%A7%D9%84%D8%AE%D8%B6%D8%B1+%D8%A3%D9%88+%D8%A7%D9%84%D9%85%D9%86%D8%AA%D8%AE%D8%A8+%D8%A7%D9%84%D8%AC%D8%B2%D8%A7%D8%A6%D8%B1%D9%8A+when:2d&hl=ar&gl=DZ&ceid=DZ:ar" },
  { id: "gnews-mercato", kind: "media", lang: "ar", weight: 18, url: "https://news.google.com/rss/search?q=%D8%A7%D9%86%D8%AA%D9%82%D8%A7%D9%84%D8%A7%D8%AA+%D9%83%D8%B1%D8%A9+%D8%A7%D9%84%D9%82%D8%AF%D9%85+when:2d&hl=ar&gl=DZ&ceid=DZ:ar" },

  /* 🆕 v1.5 — مصادر عربية مباشرة (ماشي Google News).
     Google كيرفض IP تاع GitHub Actions بـ503 — هادو تأكدنا بلي كيخدمو (200 + items). */
  { id: "dzfoot",    kind: "media", lang: "ar", weight: 30, url: "https://www.dzfoot.com/feed" },
  { id: "echorouk-sp", kind: "media", lang: "ar", weight: 26, url: "https://www.echoroukonline.com/sport/feed" },
  { id: "ennahar-sp", kind: "media", lang: "ar", weight: 24, url: "https://www.ennaharonline.com/sport/feed" },
  { id: "france24",  kind: "media", lang: "ar", weight: 24, url: "https://www.france24.com/ar/%D8%B1%D9%8A%D8%A7%D8%B6%D8%A9/rss" },
  { id: "hespress",  kind: "media", lang: "ar", weight: 24, url: "https://www.hespress.com/sport/feed" },
  { id: "sabq-dz",   kind: "media", lang: "ar", weight: 22, url: "https://www.sabqpress.dz/feed" },

];

// ─────────────────────────────────────────────────────────────
// 2) الأولوية   (tier = وزن أساسي + كيشرح علاش)
// ─────────────────────────────────────────────────────────────
export const TIERS = [
  { id: "institutions", weight: 100, label: "مؤسسات كرة القدم",
    terms: ["fifa", "uefa", "caf", "ifab", "infantino", "فيفا", "يويفا", "الكاف", "كاف",
            "الاتحاد الدولي", "الاتحاد الأوروبي", "الاتحاد الأفريقي", "الفيفا"] },

  { id: "national-teams", weight: 85, label: "المنتخبات الكبرى",
    terms: ["algeria", "الجزائر", "الخضر", "المحاربين", "argentina", "الأرجنتين", "brazil", "البرازيل",
            "france", "فرنسا", "england", "إنجلترا", "spain", "إسبانيا", "germany", "ألمانيا",
            "portugal", "البرتغال", "morocco", "المغرب", "egypt", "مصر", "tunisia", "تونس",
            "italy", "إيطاليا", "netherlands", "هولندا", "belgium", "بلجيكا", "saudi", "السعودية",
            "national team", "منتخب", "world cup", "كأس العالم", "afcon", "الكان", "أمم أفريقيا", "euro"] },

  { id: "big-clubs", weight: 80, label: "الأندية الكبرى",
    terms: ["real madrid", "ريال مدريد", "barcelona", "برشلونة", "manchester city", "مانشستر سيتي",
            "liverpool", "ليفربول", "manchester united", "مانشستر يونايتد", "bayern", "بايرن",
            "psg", "باريس سان جيرمان", "juventus", "يوفنتوس", "arsenal", "آرسنال", "chelsea", "تشيلسي",
            "inter", "إنتر", "milan", "ميلان", "dortmund", "دورتموند", "atletico", "أتلتيكو",
            "napoli", "نابولي", "benfica", "بنفيكا", "al hilal", "الهلال", "al nassr", "النصر",
            "ahly", "الأهلي", "zamalek", "الزمالك", "tottenham", "توتنهام", "newcastle", "نيوكاسل"] },

  { id: "algeria", weight: 78, label: "الجزائر",
    terms: ["algeria", "الجزائر", "الخضر", "mahrez", "محrez", "محرز", "bennacer", "بن ناصر",
            "gouiri", "غويري", "amoura", "عمورة", "slimani", "سليماني", "belaïli", "بلايلي",
            "chaâbi", "usma", "mca", "crb", "mouloudia", "شباب قسنطينة", "وفاق سطيف", "سطيف",
            "lpp", "الرابطة المحترفة", "الرابطة الجزائرية"] },

  { id: "competitions", weight: 65, label: "المسابقات الكبرى",
    terms: ["champions league", "دوري أبطال أوروبا", "europa league", "الدوري الأوروبي",
            "club world cup", "كأس العالم للأندية", "premier league", "الدوري الإنجليزي",
            "la liga", "الليغا", "serie a", "الكالتشيو", "bundesliga", "البوندسليغا",
            "ligue 1", "الدوري الفرنسي", "caf champions", "دوري أبطال أفريقيا"] },

  { id: "transfers", weight: 45, label: "انتقالات",
    terms: ["transfer", "انتقال", "انتقالات", "mercato", "ميركاتو", "signing", "تعاقد", "بيع", "بيع-شراء"] },

  { id: "general", weight: 20, label: "كرة القدم عامة",
    terms: [] },
];

// ─────────────────────────────────────────────────────────────
// 3) إعدادات
// ─────────────────────────────────────────────────────────────
export const CFG = {
  maxAgeHours: 36,       // ما ناخدوش خبر أقدم من هكا
  hardAgeHours: 72,      // فوق هكا مرفوض نهائيًا
  recencyTau: 10,        // ثابتة الاضمحلال: كل 10 سوايع الوزن كينقص 63%
  freshBoostHours: 3,    // أقل من 3 سوايع ⇒ boost
  minScore: 25,          // تحت هادشي ما يستاهلش ريل
  /* 🆕 v1.2 — العربية أولًا: خبر بالإنجليزية ما عندو حتى معنى للمتابع الجزائري */
  // 🔴 v1.3: "ar-only" — خبر بالإنجليزية ما عندو حتى معنى (شكوى المستخدم).
  // بدّلها بـ NEWS_LANG=ar-first ولا any إلا بغيت.
  languageMode: process.env.NEWS_LANG || "ar-only",
  /* 🔴 صارم: ما كاينش رجوع للإنجليزية.
     ما لقيناش عربي ⇒ ما ننشروش (exit 0) — خير من ريل بالإنجليزية بلا معنى.
     بغيت ترجع لل Ingliziya؟ NEWS_LANG_FALLBACK=1 */
  languageFallback: process.env.NEWS_LANG_FALLBACK === "1",
  allowNoImage: false,        // 🆕 خبر بلا صورة ما يمشيش للريل
  tierFirst: true,            // 🆕 الطبقة أهم من النقطة
  titleMinLen: 25,
  maxPerEntity: 3,       // ما ناخدوش بزاف من نفس النادي فـنفس الدورة
};

// ─────────────────────────────────────────────────────────────
// 4) أدوات
// ─────────────────────────────────────────────────────────────
/* 🧼 v1.1 — تنظيف النص قبل أي استعمال (خصوصًا Pango/ImageMagick):
   • كينحّي علامات RTL/LTR الخفية (U+202A–U+202E, U+200E/F)
   • كيحوّل NBSP/ZWSP/NBSP عربية لمسافة عادية
   • كينحّي entities خام باقية (&nbsp; &#x202B; ...) */
export function cleanText(value) {
  return String(value || "")
    .replace(/&#x?[0-9A-Fa-f]+;|&nbsp;|&amp;|&lt;|&gt;|&quot;|&apos;/g, " ")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const decode = (s) => String(s || "")
  .replace(/<!\[CDATA\[|\]\]>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
  .replace(/&amp;/g, "&")
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const norm = (s) => decode(s).toLowerCase()
  .replace(/[\u064B-\u065F\u0670]/g, "")     // تشكيل
  .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[^\p{L}\p{N} ]/gu, " ")
  .replace(/\s+/g, " ").trim();

/* 🖼️ استخراج الصور من الفيد: media:content · media:thumbnail · enclosure · <img> فـالوصف */
export function extractImages(block, summary) {
  const found = [];
  const push = (u) => {
    if (!u) return;
    let s = decode(u).trim();
    if (s.startsWith("//")) s = "https:" + s;
    if (!/^https?:\/\//i.test(s)) return;
    if (!found.includes(s)) found.push(s);
  };
  for (const m of block.matchAll(/<media:content[^>]*\burl=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of block.matchAll(/<media:thumbnail[^>]*\burl=["']([^"']+)["']/gi)) push(m[1]);
  for (const m of block.matchAll(/<enclosure[^>]*\burl=["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[0];
    if (/type=["']image\//i.test(tag) || /\.(jpe?g|png|webp)(\?|$)/i.test(m[1])) push(m[1]);
  }
  for (const m of String(summary || "").matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) push(m[1]);
  return found.slice(0, 5);
}
export function safeNewsExcerpt(value) {
  const text = cleanText(value)
    .replace(/\bthe post\b[\s\S]*$/i, "")
    .trim();

  if (!text || !/[\u0600-\u06FF]/.test(text)) return "";

  const sentences = text.split(/(?<=[.!?؟])\s+/);
  const selected = [];
  let length = 0;

  for (const part of sentences) {
    const sentence = part.trim();
    if (!sentence) continue;

    // لا نستعمل جملة مقطوعة أو ناقصة النهاية.
    if (
      !/[.!?؟]["'»”)]*$/.test(sentence) ||
      /\[\s*(?:\.{2,}|…)\s*\]|…|\.{3,}/.test(sentence)
    ) {
      break;
    }

    const nextLength =
      length + (selected.length ? 1 : 0) + sentence.length;

    if (nextLength > 900) break;

    selected.push(sentence);
    length = nextLength;

    if (selected.length === 3) break;
  }

  const result = selected.join(" ");

  // خبر بتفاصيل غير كافية لا يُنشر.
  return selected.length >= 2 && result.length >= 120 ? result : "";
}
export function parseFeed(xml, source) {
  const out = [];
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/(item|entry)>/gi) || [];
  for (const b of blocks) {
    const pick = (tag) => {
      const m = b.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
      return m ? decode(m[1]) : "";
    };
    const link = (b.match(/<link[^>]*href="([^"]+)"[^>]*>/i) || [])[1] || pick("link");
    const date = pick("pubDate") || pick("published") || pick("updated") || pick("dc:date");
    const t = Date.parse(date);
    const items = (b.match(/<source[^>]*>([\s\S]*?)<\/source>/gi) || []).map((x) => decode(x));
    const summaryText =
      safeNewsExcerpt(pick("content:encoded")) ||
      safeNewsExcerpt(pick("content")) ||
      safeNewsExcerpt(pick("description")) ||
      safeNewsExcerpt(pick("summary"));
    out.push({
      title: cleanText(pick("title")),
      images: extractImages(b, b),
      url: link || "",
      publishedAt: Number.isFinite(t) ? t : 0,
      rawDate: date,
      summary: summaryText,
      source: source.id,
      sourceKind: source.kind,
      sourceLang: source.lang,
      sourceWeight: source.weight,
      originName: items[0] || "",
    });
  }
  return out;
}

/** أحد أعلى tier مطابق + كل المطابقات */
export function classify(title) {
  const t = " " + norm(title) + " ";
  const hits = [];
  for (const tier of TIERS) {
    for (const term of tier.terms) {
      const n = norm(term);
      if (!n) continue;
      if (t.includes(" " + n + " ") || t.includes(" " + n) || t.includes(n + " ")) {
        hits.push({ tier: tier.id, weight: tier.weight, label: tier.label, term });
      }
    }
  }
  if (!hits.length) {
    const g = TIERS.find((x) => x.id === "general");
    hits.push({ tier: g.id, weight: g.weight, label: g.label, term: "" });
  }
  hits.sort((a, b) => b.weight - a.weight);
  const seen = new Set();
  const uniq = hits.filter((h) => (seen.has(h.tier) ? false : (seen.add(h.tier), true)));
  return { top: uniq[0], all: uniq };
}

/** نقطة الخبر: أولوية + حداثة + مصدر − عقوبات */
export function scoreStory(story, now = Date.now(), seenTitles = []) {
  const c = classify(story.title);
  // 🛡️ نقبلو رقم ولا ISO string (كان NaN ⇒ الخبر كيتنحى بلا ما تفهم علاش)
  const ts = typeof story.publishedAt === "number" ? story.publishedAt : Date.parse(story.publishedAt || "");
  const ageH = Number.isFinite(ts) && ts > 0 ? Math.max(0, (now - ts) / 3600e3) : CFG.hardAgeHours;
  if (ageH > CFG.hardAgeHours) return null;
  if (norm(story.title).length < CFG.titleMinLen) return null;

  const recency = Math.exp(-ageH / CFG.recencyTau);           // 0..1
  const priority = c.top.weight;
  const freshBonus = ageH <= CFG.freshBoostHours ? 12 : 0;
  // مصادر رسمية + وزن المصدر
  const sourceBonus = (story.sourceKind === "official" ? 14 : 0) + (story.sourceWeight || 0) * 0.35;

  /* ⚖️ التوازن: الأولوية (نادي/منتخب/مؤسسة) أقوى من الحداثة —
     بصح الحداثة باقية كتفرّق بين خبارين من نفس المستوى.
     priority 100 → 90 نقطة · recency (0..1) → 35 نقطة */
  let score = priority * 0.9 + recency * 35 + sourceBonus + freshBonus;

  // عقوبات
  const penalties = [];
  if (ageH > CFG.maxAgeHours) { score -= 20; penalties.push(`قديم ${ageH.toFixed(0)}s`); }
  if (/opinion|رأي|تحليل|تقرير مطول|quiz|poll|تصويت/i.test(story.title)) { score -= 15; penalties.push("رأي/تصويت"); }
  // عنوان مكرر قريب من خبر سبق
  const nt = norm(story.title);
  for (const prev of seenTitles) {
    if (similar(nt, norm(prev)) > 0.62) { score -= 45; penalties.push("قريب من خبر سابق"); break; }
  }
  return {
    ...story,
    ageHours: +ageH.toFixed(2),
    tier: c.top.tier, tierLabel: c.top.label, priority,
    matches: c.all.map((x) => x.term).filter(Boolean),
    recency: +recency.toFixed(3),
    score: +score.toFixed(2),
    penalties,
  };
}

function similar(a, b) {
  const A = new Set(a.split(" ").filter((w) => w.length > 2));
  const B = new Set(b.split(" ").filter((w) => w.length > 2));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.min(A.size, B.size);
}

/** كيختار خبر واحد من لائحة */
export function pickBest(stories, opts = {}) {
  const { now = Date.now(), seenTitles = [] } = opts;
  stories = stories.map((s) => ({
    ...s,
    title: cleanText(s.title),
    summary: cleanText(s.summary),
    images: (s.images || []).filter(Boolean),
  }));
  /* 🌍 v1.2 — فلتر اللغة */
  const mode = (opts.languageMode || CFG.languageMode || "ar-first").toLowerCase();
  /* 🔴 لازم العنوان نفسو بالعربية — ماشي غير المصدر.
     dzfoot مثلاً جزائري بصح كيكتب بالفرنسية ⇒ كيتنحى. */
  const isArabic = (s) => /[\u0600-\u06FF]/.test(s.title || "");
  const before = stories.length;
  if (mode === "ar-only") {
    const ar = stories.filter(isArabic);
    if (ar.length >= 1) stories = ar;
    else if (CFG.languageFallback) console.log(`⚠️ غير ${ar.length} خبر عربي — كنقبلو كل اللغات هاد المرة`);
    else stories = ar;
  }
  else if (mode === "ar-first") {
    const ar = stories.filter(isArabic);
    if (ar.length >= 8) stories = ar;   // يكفينا عربي ⇒ ما نخالطوش بالإنجليزية
  }
  const langFiltered = before - stories.length;

  const scored = stories
    .map((s) => scoreStory(s, now, seenTitles))
    .filter(Boolean)
    .filter((s) => s.score >= CFG.minScore)
    .sort(CFG.tierFirst ? (a, b) => (b.priority - a.priority) || (b.score - a.score)
                        : (a, b) => b.score - a.score);
  // 🔑 نرجّعو 40 مرشح باش الـpicker يلقى واحد بصورة (ماشي 12 برك)
  return { picked: scored[0] || null, ranked: scored.slice(0, 40), langFiltered };
}

// ─────────────────────────────────────────────────────────────
// 4.b) صورة مضمونة — og:image إلا الفيد ما عطاناش
// ─────────────────────────────────────────────────────────────
/* 🔗 Google News كيعطي رابط إعادة توجيه (news.google.com/rss/articles/…).
   الصفحة الحقيقية هي اللي فيها og:image — إذن كنحلّو الرابط الأول. */
export async function resolvePublisherUrl(url, timeoutMs = 8000) {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "KorovaReelsBot/1.0", Accept: "text/html,*/*" },
      signal: AbortSignal.timeout(timeoutMs), redirect: "follow",
    });
    const finalUrl = r.url || url;
    const html = await r.text();
    // إلا كان الرابط النهائي ماشي Google ⇒ هذا هو
    if (!/news\.google\.com/i.test(finalUrl)) return finalUrl;
    // وإلا كنقلّبو على أول رابط خارجي فـالصفحة
    const m = html.match(/<a[^>]+href=["'](https?:\/\/[^"']+)["']/i);
    if (m && !/news\.google\.com|google\.com\/url/i.test(m[1])) return m[1];
    const c = html.match(/data-n-au=["'](https?:\/\/[^"']+)["']/i) || html.match(/"url":\s*"(https?:\/\/[^"]+)"/i);
    if (c && !/google\.com/i.test(c[1])) return c[1];
    return "";
  } catch { return ""; }
}

async function ogImage(url, timeoutMs = 9000) {
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "KorovaReelsBot/1.0 (+https://korovasa.blogspot.com)", Accept: "text/html,*/*" },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "follow",
    });
    if (!r.ok) return null;
    const html = (await r.text()).slice(0, 400000);
    const m = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|og:image:secure_url|twitter:image)["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/i);
    if (!m) return null;
    let u = decode(m[1]).trim();
    if (u.startsWith("//")) u = "https:" + u;
    return /^https?:\/\//i.test(u) ? u : null;
  } catch { return null; }
}

/** ⚠️ render_news_reel.py كيطيح بلا صورة — إذن لازم صورة واحدة على الأقل */
export async function ensureImages(story, { max = 3, resolvePublisher = true } = {}) {
  const imgs = Array.isArray(story.images) ? [...story.images] : [];
  let resolved = story.resolvedUrl || "";

  if (!imgs.length && story.url) {
    // (أ) og:image مباشرة من الرابط
    const og = await ogImage(story.url);
    if (og) imgs.push(og);
  }
  if (!imgs.length && story.url && resolvePublisher) {
    // (ب) نحلّو رابط Google News ⇒ صفحة الناشر ⇒ og:image
    resolved = await resolvePublisherUrl(story.url);
    if (resolved) {
      const og = await ogImage(resolved);
      if (og) imgs.push(og);
    }
  }
  return { ...story, resolvedUrl: resolved || story.url, images: [...new Set(imgs)].slice(0, max) };
}

// ─────────────────────────────────────────────────────────────
// 5) الجلب
// ─────────────────────────────────────────────────────────────
/* 🔁 v1.4 — Google News كيرفض IP ديال GitHub Actions (HTTP 503).
   كنعاودو 3 مرات بـUA مختلف + انتظار متزايد.
   وإلا بقى 503، المصادر العربية البديلة (اللي ماشي Google) كتكمّل الخدمة. */
const UA_POOL = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15",
  "KorovaReelsBot/1.0 (+https://korovasa.blogspot.com)",
];

async function fetchWithRetry(src, timeoutMs = 12000, tries = 3) {
  let lastErr = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(src.url, {
        headers: {
          "User-Agent": UA_POOL[i % UA_POOL.length],
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*",
          "Accept-Language": src.lang === "ar" ? "ar,fr;q=0.8,en;q=0.5" : "en;q=0.9",
          "Cache-Control": "no-cache",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) throw new Error(`${src.id}: HTTP ${r.status}`);
      return parseFeed(await r.text(), src);
    } catch (error) {
      lastErr = error;
      // 503/429/stalled ⇒ نعاودو؛ 404 ⇒ لا (المصدر ميّت)
      if (/HTTP 40[13]|HTTP 404/.test(String(error && error.message))) break;
      if (i < tries - 1) await new Promise((res) => setTimeout(res, 1200 * (i + 1)));
    }
  }
  throw lastErr;
}

export async function fetchAll({ sources = SOURCES, timeoutMs = 12000 } = {}) {
  const results = await Promise.allSettled(sources.map((src) => fetchWithRetry(src, timeoutMs)));
  const all = [];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") all.push(...r.value);
    else errors.push(String(r.reason && r.reason.message || r.reason).slice(0, 120));
  });
  return { stories: all, errors, sourcesTried: sources.length };
}

/** يحيد التكرار (نفس الخبر من 3 مصادر) */
export function dedupe(stories) {
  const kept = [];
  for (const s of stories.sort((a, b) => b.sourceWeight - a.sourceWeight)) {
    if (kept.some((k) => similar(norm(k.title), norm(s.title)) > 0.6)) continue;
    kept.push(s);
  }
  return kept;
}

/**
 * الدالة الرئيسية اللي كتنادى من run-news-reel.mjs
 * @returns {Promise<null|object>}
 */
export async function pickTopStory({ seenIds = [], seenTitles = [], now = Date.now(), sources = SOURCES, requireImage = true } = {}) {
  const { stories, errors } = await fetchAll({ sources });
  const OTHER = /ملاكم|كرة اليد|كرة السلة|كرة الطائرة|تنس(?![ء-ي])|[أا]لعاب القوى|جيدو|كاراتي|تايكواندو|مصارعة|سباحة|دراجات|الفروسية|رفع ال[أا]ثقال|كمال ال[أا]جسام|جمباز|الرماية|الغولف|فورمولا|اللج(?:نة|ان) ال[أا]ولمبية/;
  const deduped = dedupe(stories.filter((s) => s.summary && !OTHER.test(`${s.title} ${s.summary}`)));
  const fresh = deduped.filter((s) => !seenIds.includes(s.url));
  const { picked, ranked, langFiltered } = pickBest(fresh, { now, seenTitles });
  const debug = {
    fetched: stories.length,
    arabic_only: langFiltered > 0,
    lang_filtered: langFiltered,
    deduped: deduped.length, fresh: fresh.length,
    passed_score: ranked.length,
    with_feed_image: ranked.filter((r) => (r.images || []).length > 0).length,
    top8: ranked.slice(0, 8).map((r) => `${r.tier} · ${r.images?.length ? "🖼️" : "🚫"} · ${r.score} · ${r.title.slice(0, 55)}`),
  };
  if (!picked) return { noPick: true, debug, feedErrors: errors };

  /* 🖼️ v1.7 — الصورة إجبارية، بصح ماشي بلا نهاية:
     • إلا كاين خبر **بصورة + عمره < 12 ساعة** ⇒ هو الأول (حديث + بصورة).
     • وإلا نرجعو للترتيب العادي (صورة ثم طبقة ثم نقطة).
     هادشي كيمنع «مؤسسة عمرها 11 ساعة» تفوت «منتخب عمره ساعة». */
  /* 🔑 v1.6 — الأولوية للصورة: خبر بلا صورة ما كيتنشروش أصلًا.
     إذن المرشحين كيترتّبو: (عندو صورة ؟ ثم الطبقة ثم النقطة).
     هادشي كيخلّي dzfoot/echorouk/ennahar/hespress (100% صور) يفوتو
     فيدات Google News اللي ما عندهاش og:image. */
  const noImage = (r) => (r.images || []).length === 0;
  const freshWithImage = ranked
    .filter((r) => !noImage(r) && r.ageHours <= 12)
    .sort((a, b) => b.score - a.score);   // ⚡ الأحدث/الأقوى أولًا
  const candidates = (freshWithImage.length
    ? [...freshWithImage, ...ranked.filter((r) => !freshWithImage.includes(r))
        .sort((a, b) => (noImage(a) - noImage(b)) || (b.priority - a.priority) || (b.score - a.score))]
    : [...ranked].sort((a, b) => (noImage(a) - noImage(b)) || (b.priority - a.priority) || (b.score - a.score))
  ).slice(0, 16);

  const tried = [];
  for (const cand of candidates) {
    if (!cand.summary) {
      tried.push({
        title: cand.title.slice(0, 50),
        reason: "invalid_details",
      });
      continue;
    }

    const withImg = await ensureImages(cand);
    tried.push({ title: cand.title.slice(0, 50), tier: cand.tier, got: withImg.images.length, via: withImg.resolvedUrl && withImg.resolvedUrl !== cand.url ? "publisher" : "feed/direct" });
    if (!requireImage || withImg.images.length) {
      return {
        ...withImg,
        alternates: ranked.filter((r) => r.url !== cand.url).slice(0, 5)
          .map((r) => ({ title: r.title, score: r.score, tier: r.tier })),
        debug: { ...debug, tried }, feedErrors: errors,
      };
    }
  }
  /* ما لقيناش حتى خبر بصورة */
  return { noPick: true, reason: "no_story_with_image", tried, debug, feedErrors: errors };
}

// ─────────────────────────────────────────────────────────────
// 6) CLI + self-test
// ─────────────────────────────────────────────────────────────
const isMain = process.argv[1] && process.argv[1].endsWith("news-priority.mjs");
if (isMain) {
  const args = process.argv.slice(2);
  const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

  if (args.includes("--self-test")) selfTest();
  else {
    const now = Date.now();
    const seenIds = get("--seen-ids", "") ? get("--seen-ids").split(",").filter(Boolean) : [];
    console.log("🔎 كنقراو المصادر…");
    const t0 = Date.now();
    const { stories, errors } = await fetchAll();
    console.log(`   ${stories.length} خبر من ${SOURCES.length} مصدر فـ${Date.now() - t0}ms`);
    if (errors.length) console.log("   ⚠️ مصادر طاحت:", errors.join(" | "));

    const uniq = dedupe(stories).filter((s) => !seenIds.includes(s.url));
    const { picked, ranked } = pickBest(uniq, { now });

    if (!picked) {
      console.log("⛔ ما لقيناش خبر يستاهل ريل (كلهم قديمين ولا ضعيفين).");
      process.exit(2);
    }
    console.log("\n✅ الخبر المختار:");
    console.log("   " + picked.title);
    console.log(`   النادي/الجهة: ${picked.tierLabel}  ·  المطابقات: ${picked.matches.join(", ") || "—"}`);
    console.log(`   العمر: ${picked.ageHours}s  ·  الحداثة: ${picked.recency}  ·  النقطة: ${picked.score}`);
    console.log(`   المصدر: ${picked.source}  ·  ${picked.url}`);
    console.log("\n📊 أعلى 8:");
    ranked.slice(0, 8).forEach((r, i) =>
      console.log(`   ${i + 1}. [${String(r.score).padStart(6)}] ${r.tierLabel} — ${r.title.slice(0, 80)}`));

    const out = get("--json");
    if (out) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(out, JSON.stringify({ picked, ranked }, null, 2));
      console.log("\n💾 تحفظ فـ" + out);
    }
  }
}

function selfTest() {
  const now = Date.parse("2026-11-19T20:00:00Z");
  const h = (n) => new Date(now - n * 3600e3).toISOString();
  const S = (title, hours, source = "bbc", kind = "media", w = 22, lang = "en") =>
    ({ title, url: "u:" + title, publishedAt: Date.parse(h(hours)), source, sourceKind: kind, sourceLang: lang, sourceWeight: w, summary: "" });

  /* 🆕 v1.5 — الوضع الافتراضي = ar-only، إذن الفيكستورات لازم تكون عربية
     (مع خبر إنجليزي واحد باش نتأكدو بلي كيتنحى). */
  const cases = [
    S("ريال مدريد يتفق على ضم لاعب وسط جديد", 2, "bbc", "media", 22, "ar"),                 // نادي كبير + حديث
    S("الفيفا تعلن قواعد جديدة لكأس العالم للأندية", 6, "fifa", "official", 30, "ar"),      // مؤسسة
    S("المنتخب الجزائري يعلن قائمته لكأس أمم أفريقيا", 20, "gnews-dz", "media", 24, "ar"),  // منتخب
    S("دوري محلي: نتائج مباريات نهاية الأسبوع", 1, "bbc", "media", 22, "ar"),               // عام + حديث
    S("شائعة انتقال قديمة من الشهر الماضي", 300, "bbc", "media", 22, "ar"),                 // قديم ⇒ مرفوض
    S("ريال مدريد يتفق على ضم لاعب وسط جديد", 1.5, "sky", "media", 20, "ar"),               // dedupe
    S("Real Madrid agree deal for a new midfielder", 1, "guardian", "media", 20, "en"),      // 🇬🇧 لازم يتنحى
  ];
  const uniq = dedupe(cases);
  console.log("بعد الديدوب:", uniq.length, "(لازم 5: 6 خبر عربي − 1 مكرر)");

  const { picked, ranked } = pickBest(uniq, { now });
  console.log("\nالترتيب:");
  ranked.forEach((r) => console.log(`  [${String(r.score).padStart(6)}] ${r.tier.padEnd(14)} ${r.title.slice(0, 58)}`));

  const checks = [
    ["الخبر القديم تنحى", !ranked.some((r) => /Old transfer rumour/.test(r.title))],
    ["الديدوب خدم", uniq.length === 6],
    ["مؤسسة (FIFA) فوق نادي عادي", ranked.findIndex((r) => /الفيفا/.test(r.title)) === 0],
    ["المنتخب/الجزائر فـالطوب 3", ranked.slice(0, 3).some((r) => /الجزائر/.test(r.title))],
    ["فيه خبر مختار", !!picked],
    ["🚫 الخبر الإنجليزي تنظحّى", picked && !/[A-Za-z]{4,}/.test(picked.title)],
    ["✅ المختار عربي", picked && /[\u0600-\u06FF]/.test(picked.title)],
  ];
  let ok = true;
  console.log("");
  for (const [name, pass] of checks) {
    console.log(`${pass ? "✅" : "❌"} ${name}`);
    if (!pass) ok = false;
  }
  console.log(ok ? "\n✅ الاختبار كامل نجح" : "\n❌ كاين فشل");
  process.exit(ok ? 0 : 1);
}
