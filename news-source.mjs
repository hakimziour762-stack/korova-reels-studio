const BLOG_FEED = process.env.NEWS_FEED_URL
  || "https://korovasa.blogspot.com/feeds/posts/default/-/%D8%A3%D8%AE%D8%A8%D8%A7%D8%B1?alt=json&max-results=8";

const SKIP_IMAGE = /sprite|pixel|emoji|logo-16|favicon|placeholder|3rr-1\.png/i;

function text(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, "\"")
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&laquo;/gi, "«")
    .replace(/&raquo;/gi, "»")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/gi, "&");
}

function stripLeadingSource(value) {
  let t = String(value || "").trim();
  t = t.replace(/^صورة الخبر:\s*/i, "");
  t = t.replace(/^المصدر[:：]\s*[^.،\n]{0,80}[.،]?\s*/i, "");
  const outlets = [
    "La Gazette du Fennec", "Gazette du Fennec",
    "BBC Sport", "BBC Football", "Sky Sports", "The Guardian",
    "Mundo Deportivo", "L'Équipe", "L’Équipe", "Lequipe",
    "وكالة الأنباء الجزائرية", "الشروق", "النهار", "الخبر", "الوطن",
    "BBC", "APS", "DZFoot", "Dzfoot", "Marca", "Kooora", "Goal", "beIN",
  ].sort((a, b) => b.length - a.length);
  const lower = t.toLowerCase();
  for (const name of outlets) {
    if (lower.startsWith(name.toLowerCase()) && /\s/.test(t.charAt(name.length))) {
      t = t.slice(name.length).trim();
      break;
    }
  }
  return t.trim();
}

function stripHtml(value) {
  const raw = String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<figcaption[\s\S]*?<\/figcaption>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return stripLeadingSource(text(decodeEntities(raw)));
}

/* 🖼️ v2.4 — Blogger كيرجّع الـsrc بـ &amp; بدل &، والـCDN ديال The Guardian
   (i.guim.co.uk) كيتحقق من التوقيع (?s=...). إلا وصل الـ&HTML entity
   التوقيع كيتكسّر → 401 "missing signature" → الصورة ما كتتحمّلش
   → الريل كيدوز للخبر اللي من بعدو، ولا كيتصنع بلا صورة.
   لهذا: نفكّو الـentities قبل ما نبنيو الـURL. */
function decodeAttr(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#0*38;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/\s+/g, "");
}

function imagesFromHtml(html) {
  const out = [];
  const re = /<img[^>]+src=["']([^"']+)["']/gi;
  let match;
  while ((match = re.exec(String(html || "")))) {
    try {
      const url = new URL(decodeAttr(match[1]));
      if (url.protocol === "https:" && !SKIP_IMAGE.test(`${url.pathname}${url.href}`)) {
        out.push(url.toString());
      }
    } catch { /* skip */ }
  }
  return [...new Set(out)].slice(0, 3);
}

export async function fetchLatestNews(limit = 4) {
  const response = await fetch(BLOG_FEED, {
    headers: { Accept: "application/json", "User-Agent": "KorovaNewsReels/1.0" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`News feed HTTP ${response.status}`);
  const data = await response.json();
  let entries = data?.feed?.entry || [];
  if (!Array.isArray(entries)) entries = entries ? [entries] : [];
  return entries.slice(0, limit).map((entry) => {
    const title = decodeEntities(text(entry?.title?.$t || entry?.title));
    const html = String(entry?.content?.$t || entry?.summary?.$t || "");
    const body = stripHtml(html);
    const id = text(entry?.id?.$t || title).slice(-48);
    const link = Array.isArray(entry?.link)
      ? (entry.link.find((item) => item?.rel === "alternate")?.href || "")
      : "";
    return {
      id: id || title,
      title,
      body,
      images: imagesFromHtml(html),
      link,
      published: text(entry?.published?.$t),
    };
  }).filter((item) => item.title && item.body && item.images.length);
}
