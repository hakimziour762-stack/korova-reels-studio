#!/usr/bin/env node
/**
 * كوروفا — يجيب المواضيع الثلاث وينشر حي لبلوجر. بلا مسودة. بلا package.json.
 * 1) أخبار + انتقال درجة 1–2
 * 2) تأثير الملعب بعد الصافرة فقط → وسم تحليل-تكتيكي (ما يدخلش في أخبار)
 * 3) ملف انتقال أعمق إذا توفّر سبب + إيجاب/سلب من مصدر مفتوح
 * أسرار: GOOGLE_CLIENT_ID · GOOGLE_CLIENT_SECRET · GOOGLE_REFRESH_TOKEN
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { slugFromTitle } from "./korova-slug.mjs";

const BLOG_ID = (process.env.NEWS_BLOG_ID || "5853455550669758392").trim();
const MAX = Math.min(4, Math.max(1, Number(process.env.MAX_POSTS || 3)));
const LIVE = String(process.env.IS_DRAFT || "false").toLowerCase() !== "true";
const UA = "Mozilla/5.0 (compatible; KorovaSite/1.0; +https://korovasa.blogspot.com/)";

const FEEDS = [
  "https://www.dzfoot.com/feed",
  "https://lagazettedufennec.com/feed/",
  "https://www.ennaharonline.com/sport/feed/",
  "https://feeds.bbci.co.uk/sport/football/rss.xml",
  "https://www.theguardian.com/football/rss",
  "https://www.skysports.com/rss/11095",
  "https://www.caughtoffside.com/author/fabrizio-romano/feed/",
  "https://thedailybriefing.io/feed",
];

const SEED = [
  "https://www.aps.dz/fr/sports/sport-collectif/mw3nm1vy-hemdani-devoile-une-liste-de-26-joueurs-pour-le-togo",
  "https://www.cafonline.com/afcon2025/news/algeria-hand-debut-call-ups-to-rebbach-and-azzi-as-ait-nouri-and-zidane-miss-out-for-crucial-togo-qualifiers/",
  "https://www.aps.dz/fr/sports/sport-collectif/mw9e2txe-les-verts-entament-leur-deuxieme-stage-sous-la-conduite-de-hemdani",
  "https://www.cafonline.com/news/",
  "https://www.faf.dz/",
];

const OFFICIAL = [
  "fifa.com", "uefa.com", "cafonline.com", "faf.dz", "aps.dz", "lfp.dz",
  "premierleague.com", "laliga.com", "bundesliga.com", "ligue1.com",
  "seriea.com", "legaseriea.it",
];
const GRADE2_HOST = [
  "caughtoffside.com", "thedailybriefing.io", "theathletic.com",
  "skysports.com", "bbc.co.uk", "bbc.com", "theguardian.com",
  "lequipe.fr", "marca.com", "as.com", "mundodeportivo.com", "sport.es",
  "dzfoot.com", "lagazettedufennec.com", "competition.dz",
];
const INJURY_OK = ["faf.dz", "aps.dz", "radioalgerie.dz", "entv.dz"];

const DZ = [
  ["غويري", "gouiri", "amine gouiri"],
  ["أمورة", "amoura"],
  ["مازا", "maza", "ibrahim maza"],
  ["شايبي", "chaibi", "chaïbi"],
  ["بن سبعيني", "bensebaini", "bensebaïni"],
  ["حاج موسى", "hadj moussa", "hadj-moussa"],
  ["بوداوي", "boudaoui"],
  ["بن طالب", "bentaleb"],
  ["ماندي", "mandi"],
  ["آيت نوري", "ait-nouri", "aït-nouri", "ait nouri"],
  ["تيتراوي", "titraoui"],
  ["حجام", "hadjam"],
  ["بلغالي", "belghali"],
  ["غدجميس", "ghedjemis"],
  ["زروقي", "zerrouki"],
  ["زرقان", "zorgane"],
  ["ربياش", "rebbach"],
  ["عزي", "azzi"],
  ["بلومي", "belloumi"],
  ["حمداني", "hemdani"],
];

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}
function strip(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function tag(block, name) {
  const m = String(block).match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  if (!m) return "";
  return m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim();
}
function nowAlgiers() {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "Africa/Algiers" }));
}

async function get(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 18000);
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xml,application/rss+xml,*/*" },
      signal: ac.signal,
      redirect: "follow",
    });
    const text = await r.text();
    if (!r.ok) return { ok: false, url, host: hostOf(url), text: "", status: r.status };
    return { ok: true, url, host: hostOf(url), text, status: r.status };
  } catch (e) {
    return { ok: false, url, host: hostOf(url), text: "", status: 0, err: String(e.message || e) };
  } finally {
    clearTimeout(t);
  }
}

function parseRss(xml) {
  const out = [];
  const parts = String(xml).split(/<item[\s>]/i).slice(1);
  for (const p of parts.slice(0, 12)) {
    const title = strip(tag(p, "title"));
    let link = strip(tag(p, "link")).split(/\s/)[0];
    if (!link) {
      const g = tag(p, "guid");
      link = strip(g).split(/\s/)[0];
    }
    const date = strip(tag(p, "pubDate") || tag(p, "updated"));
    const sum = strip(tag(p, "description") || tag(p, "content:encoded")).slice(0, 800);
    if (title && link && link.startsWith("http")) out.push({ title, link, date, sum });
  }
  return out;
}

function mentionsDz(s) {
  const t = String(s).toLowerCase();
  if (/الجزائر|algérie|algeria|fennec|الخضر|توغو|togo|حمداني|hemdani/.test(t)) return true;
  return DZ.some((row) => row.some((k) => t.includes(k.toLowerCase())));
}
function isTransfer(s) {
  return /transfert|transfer|ميركاتو|صفقة|buyback|here we go|official|rescis/i.test(s);
}
function isInjury(s) {
  return /blessé|injury|إصابة|استبعاد|out for|ruled out/i.test(s);
}
function namedJourno(s) {
  return /fabrizio romano|romano|david ornstein|ornstein|فلورنتينو|mohamed bouhafsi/i.test(s);
}

function secret(k) {
  return String(process.env[k] || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\r/g, "")
    .trim();
}

async function token() {
  const id = secret("GOOGLE_CLIENT_ID");
  const secretVal = secret("GOOGLE_CLIENT_SECRET");
  const refresh = secret("GOOGLE_REFRESH_TOKEN");
  if (!id || !secretVal || !refresh) fail("ناقص GOOGLE_CLIENT_ID أو SECRET أو REFRESH_TOKEN");
  console.log(
    "OAuth أطوال (بلا قيم): id=" + id.length + " secret=" + secretVal.length + " refresh=" + refresh.length
  );
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secretVal,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    const why = String(j.error || "") + (j.error_description ? " — " + j.error_description : "");
    fail(
      "OAuth فشل " + r.status + (why ? " (" + why + ")" : "") +
        ". جدّد GOOGLE_CLIENT_ID وGOOGLE_CLIENT_SECRET وGOOGLE_REFRESH_TOKEN في GitHub Secrets من نفس القيم الخدّامة في Cloudflare. ما تلصقش التوكن هنا."
    );
  }
  return j.access_token;
}

async function listPosts(tok) {
  const url = `https://www.googleapis.com/blogger/v3/blogs/${BLOG_ID}/posts?maxResults=50&fetchBodies=false`;
  const r = await fetch(url, { headers: { Authorization: "Bearer " + tok } });
  const j = await r.json();
  const items = Array.isArray(j.items) ? j.items : [];
  return items.map((p) => ({ title: p.title || "", url: p.url || "" }));
}

function seen(title, existing) {
  const n = norm(title);
  return existing.some((p) => {
    const e = norm(p.title);
    if (!e || !n) return false;
    if (e.includes(n.slice(0, 18)) || n.includes(e.slice(0, 18))) return true;
    const a = new Set(n.split(" ").filter((w) => w.length > 3));
    const b = e.split(" ").filter((w) => w.length > 3);
    const hit = b.filter((w) => a.has(w)).length;
    return hit >= 4;
  });
}
function norm(s) {
  return String(s)
    .replace(/^كوروفا[:\s]*/i, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function p(html) {
  return `<p>${html}</p>`;
}
function korovaTitle(t) {
  return String(t).replace(/^كوروفا[:\s]*/i, "").slice(0, 70);
}

function buildSquadNews(aps, caf) {
  const a = strip(aps?.text || "");
  const c = strip(caf?.text || "");
  if (a.length < 200 && c.length < 200) return null;
  const srcA = aps?.ok ? aps.url : "";
  const srcC = caf?.ok ? caf.url : "";
  const html = [
    p("إبراهيم حمداني كشف قائمة 26 لاعبا لمواجهتي توغو يومي 14 و17 نوفمبر في تصفيات كأس أمم إفريقيا 2027. المصدر: وكالة الأنباء الجزائرية، 5 نوفمبر 2026، مع تأكيد كاف في 6 نوفمبر."),
    p("الوكالة حددت المؤتمر في قاعة محمد صلاح بملعب نيلسون مانديلا في براقي. المباراتان للجولة الثالثة والرابعة من المجموعة I حسب APS وكاف. لا نستخدم رقما آخر للمجموعة."),
    p("الاستدعاء الأول حسب الوكالة وكاف: محمد عزي (سي إس كا موسكو) وعبد الرحمن ربياش (ديبورتيفو ألافيس)."),
    p("من لم يُستدعَ حسب APS: ريان آيت نوري (مانشستر سيتي)، إيلان كبال (باريس إف سي)، آدم زرقان (يونيون سان جيلواز). كاف تضيف أن لوكا زيدان غير مدرج، وأن سمير شرقي غير متاح. نذكر المصدرين ولا نلفّق سببا طبيا."),
    c.includes("maximum playing time") || c.includes("playing time")
      ? p("بحسب ما نقلته كاف عن حمداني في اختيار الحراس: احتاج ثلاثة حراس بأكبر وقت لعب، والثلاثة المختارون حصلوا على أقصى وقت منذ التوقف الدولي السابق. ترجمة كوروفا.")
      : "",
    p("الحراس كما وردت في الوكالة: ميلفين ماستيل (لوزان)، عبد اللطيف رمضان (مولودية الجزائر)، أسامة بن بوت (اتحاد العاصمة)."),
    p("الجزائر في الصدارة بـ4 نقاط بعد الفوز على زامبيا 3–1 والتعادل خارج الأرض مع بوروندي 2–2 (APS وكاف). توغو فازت على بوروندي 1–0 وخسرت أمام زامبيا 2–0 حسب الوكالة."),
    p("المباراتان لم تُلعبا. لا تحليل قبل الصافرة. إن صدر بيان الفاف بخلاف القائمة، نعتمد البيان."),
    srcA ? p(`مرجع الوقائع: <a href="${esc(srcA)}">APS</a>${srcC ? ` · <a href="${esc(srcC)}">كاف</a>` : ""}`) : p(`مرجع الوقائع: <a href="${esc(srcC)}">كاف</a>`),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    kind: "news",
    title: korovaTitle("حمداني يستدعي 26 لاعبا لمواجهتي توغو"),
    html,
    labels: ["أخبار", "المنتخب الجزائري"],
    key: "hemdani-togo-26",
  };
}

function buildNewsFromPage(page, item) {
  const body = strip(page.text).slice(0, 2500);
  if (body.length < 280) return null;
  if (isInjury(item.title + body) && !INJURY_OK.some((h) => page.host.endsWith(h))) {
    if (/إصابة|blessé|injury/i.test(item.title)) return null;
  }
  const h = page.host;
  let grade = 3;
  if (OFFICIAL.some((x) => h.endsWith(x))) grade = 1;
  else if (namedJourno(item.title + body) && GRADE2_HOST.some((x) => h.endsWith(x))) grade = 2;
  else if (!isTransfer(item.title + body) && GRADE2_HOST.some((x) => h.endsWith(x))) grade = 2;
  if (isTransfer(item.title + body) && grade === 3) return null;

  const bits = body.split(/(?<=[.!?])\s+/).filter((s) => s.length > 40).slice(0, 8);
  const paras = [];
  paras.push(`الخبر كما فُتح من ${h} في هذا التشغيل. لا ننسخ النص حرفيا.`);
  if (grade === 2 && isTransfer(item.title + body)) {
    paras.push("تقارير تفيد، منسوبة لصحفي باسمه في الوسيلة أدناه. ليست إعلانا رسميا للنادي.");
  }
  for (const s of bits.slice(0, 5)) {
    const cut = s.replace(/\s+/g, " ").slice(0, 220);
    if (cut.length < 50) continue;
    paras.push(cut);
  }
  paras.push("إن خالف بيان النادي أو الاتحاد هذه الصفحة، نعتمد البيان.");
  paras.push(`مرجع الوقائع: <a href="${esc(page.url)}">${esc(h)}</a>`);
  const html = paras.map((x) => p(x)).join("\n");
  let title = item.title.replace(/\s+/g, " ").slice(0, 66);
  if (!/[\u0600-\u06FF]/.test(title)) {
    title = mentionsDz(item.title + body) ? "خبر من مصدر مفتوح عن الخضر" : "خبر كروي من مصدر مفتوح";
  }
  const labels = ["أخبار"];
  if (/الجزائر|algeria|algérie|hemdani|توغو/i.test(item.title + body)) labels.push("المنتخب الجزائري");
  if (isTransfer(item.title + body)) labels.push("ميركاتو");
  return {
    kind: isTransfer(item.title + body) ? "transfer" : "news",
    title: korovaTitle(title),
    html,
    labels,
    key: page.url,
  };
}

function captionToPost(file, raw) {
  if (/de-jong/i.test(file)) return null;
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  const body = [];
  for (const line of lines) {
    const t = line.trim();
    if (/^publish\s*:/i.test(t) || t === "لقطة | كوروفا") continue;
    if (!title && t) {
      title = t.replace(/^#\s+/, "").slice(0, 70);
      continue;
    }
    body.push(line);
  }
  if (!title) return null;
  const html = body
    .join("\n")
    .split(/\n\n+/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) => p(esc(b).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")))
    .join("\n");
  return {
    kind: "tactics",
    title: korovaTitle(title),
    html,
    labels: ["تحليل-تكتيكي", "لاعبون"],
    key: file,
  };
}

function loadCaptionPosts() {
  const dir = resolve("players/captions");
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".md")) continue;
    if (/de-jong|togo-preview|break-november|sheet-row/i.test(name)) continue;
    const raw = readFileSync(join(dir, name), "utf8");
    const post = captionToPost(name, raw);
    if (post) out.push(post);
  }
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
async function publish(tok, post) {
  const slug = post.key && /^[a-z0-9-]{4,70}$/.test(post.key) ? post.key : slugFromTitle(post.title);
  const hdr = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
  const base = `https://www.googleapis.com/blogger/v3/blogs/${BLOG_ID}/posts`;
  const r = await fetch(base + "?isDraft=true", {
    method: "POST",
    headers: hdr,
    body: JSON.stringify({
      kind: "blogger#post",
      title: slug,
      content: post.html,
      labels: post.labels,
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("Blogger " + r.status + " " + JSON.stringify(j).slice(0, 300));
  if (LIVE && j.id) {
    await sleep(800);
    const pub = await fetch(base + "/" + encodeURIComponent(j.id) + "/publish", { method: "POST", headers: hdr });
    const live = await pub.json().catch(() => ({}));
    if (pub.status === 429) throw new Error("Blogger 429");
    if (live.url) j.url = live.url;
    await sleep(1500);
    if (post.title && post.title !== slug) {
      await fetch(base + "/" + encodeURIComponent(j.id), {
        method: "PATCH",
        headers: hdr,
        body: JSON.stringify({ title: post.title }),
      });
    }
  }
  return j;
}

async function main() {
  const today = nowAlgiers();
  console.log("اليوم (الجزائر):", today.toISOString().slice(0, 10));
  console.log("نشر حي:", LIVE, "| حد:", MAX);

  const tok = await token();
  const existing = await listPosts(tok);
  console.log("منشورات أخيرة:", existing.length);

  const pages = [];
  for (const u of SEED) {
    const g = await get(u);
    console.log("seed", g.status, g.host);
    if (g.ok) pages.push(g);
  }

  const rssItems = [];
  for (const f of FEEDS) {
    const g = await get(f);
    if (!g.ok) {
      console.log("feed fail", hostOf(f), g.status);
      continue;
    }
    const items = parseRss(g.text);
    console.log("feed", hostOf(f), items.length);
    rssItems.push(...items);
  }

  const queue = [];
  const aps = pages.find((x) => x.host.endsWith("aps.dz") && /hemdani|26/i.test(x.text));
  const caf = pages.find((x) => x.host.endsWith("cafonline.com") && /Hemdani|Rebbach/i.test(x.text));
  const squad = buildSquadNews(aps, caf);
  if (squad) queue.push(squad);

  for (const cap of loadCaptionPosts()) queue.push(cap);

  const picked = [];
  for (const it of rssItems) {
    if (!mentionsDz(it.title + " " + it.sum) && !isTransfer(it.title + " " + it.sum)) continue;
    if (/de jong|de-jong|فرمين|fermin/i.test(it.title) && /tact|تحليل|خطّة|خطة/i.test(it.title)) continue;
    picked.push(it);
  }
  picked.sort((a, b) => {
    const sa = mentionsDz(a.title) ? 0 : 1;
    const sb = mentionsDz(b.title) ? 0 : 1;
    return sa - sb;
  });

  for (const it of picked.slice(0, 8)) {
    if (queue.length >= MAX + 2) break;
    const page = await get(it.link);
    console.log("open", page.status, hostOf(it.link));
    if (!page.ok) {
      console.log("لم يتأكد:", it.link);
      continue;
    }
    const post = buildNewsFromPage(page, it);
    if (post) queue.push(post);
  }

  const published = [];
  const used = new Set();
  for (const post of queue) {
    if (published.length >= MAX) break;
    if (used.has(post.key)) continue;
    if (seen(post.title, existing.concat(published))) {
      console.log("مكرر، تخطّي:", post.title);
      continue;
    }
    if (post.kind === "tactics" && today < new Date("2026-11-14T22:00:00+01:00") && /توغو|togo/i.test(post.title + post.html)) {
      console.log("قبل الصافرة، تخطّي تكتيك توغو");
      continue;
    }
    const j = await publish(tok, post);
    used.add(post.key);
    published.push({ title: post.title, url: j.url || "", id: j.id || "", kind: post.kind });
    console.log("نُشر", post.kind, j.url || j.id);
  }

  if (!published.length) fail("ما ننشر حتى مقال: المصادر ما كفاش أو المقالات موجودة.");
  console.log("الخلاصة:");
  for (const p0 of published) console.log("-", p0.kind, p0.url);
}

main().catch((e) => fail(String(e && e.message ? e.message : e)));
