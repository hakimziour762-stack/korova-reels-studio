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

function stripHtml(value) {
  const raw = String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return text(decodeEntities(raw)).replace(/^صورة الخبر:\s*/i, "");
}

function imagesFromHtml(html) {
  const out = [];
  const re = /<img[^>]+src=["']([^"']+)["']/gi;
  let match;
  while ((match = re.exec(String(html || "")))) {
    try {
      const url = new URL(match[1]);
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
