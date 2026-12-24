import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, copyFile, mkdir, mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchLatestNews } from "./news-source.mjs";
import { newsCaption, publishFacebookReel, publishInstagramReel } from "./news-publish.mjs";
import { uploadNewsReel } from "./news-storage.mjs";
import { publishViaCloudflare } from "./news-bridge.mjs";
import { newsTikTokReady } from "./news-tiktok-handoff.mjs";
/* 🆕 v2.0 — اختيار الخبر: أحدث + أولوية للأندية/المنتخبات/المؤسسات + ضمان صورة */
import { pickTopStory, cleanText } from "./news-priority.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RENDER = path.join(ROOT, "scripts", "render_news_reel.py");
const ICON = process.env.NEWS_REEL_ICON
  || [path.join(ROOT, "assets", "news-reels", "korova-logo-on.png"), path.join(ROOT, "korova-logo-on.png")]
    .find((file) => existsSync(file))
  || path.join(ROOT, "assets", "news-reels", "korova-logo-on.png");
const STATE_PATH = process.env.NEWS_REEL_STATE_PATH
  || path.join(ROOT, "data", "news-reels-seen.json");
const MAX_IMAGES = 3;
const MAX_SEEN = 80;
const MAX_PICK_ATTEMPTS = 8;

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-8000); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited ${code}: ${stderr.split("\n").slice(-6).join(" | ")}`));
    });
  });
}

async function mediaDuration(file) {
  return new Promise((resolve) => {
    const child = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.on("error", () => resolve(0));
    child.on("close", () => resolve(Number.parseFloat(out.trim()) || 0));
  });
}

/* ملف R2 خاصو يكون بنفس حجم الملف المحلي، وإلا المنصات كتحمّل نسخة مقطوعة. */
async function verifyUploadedVideo(url, localFile) {
  const expected = (await stat(localFile)).size;
  try {
    const res = await fetch(url, { method: "HEAD", headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(30000) });
    const declared = Number(res.headers.get("content-length") || 0);
    if (!res.ok) { console.log(`::warning::ما قدرناش نتحققو من R2 (HTTP ${res.status}) — كنكملو`); return; }
    if (declared && declared !== expected) {
      throw new Error(`REEL_TRUNCATED_UPLOAD: الملف المحلي ${expected} بايت وR2 كيرجع ${declared} بايت — ما ننشروش الريل`);
    }
    console.log(`✔ تحقق R2: ${declared || expected} بايت`);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("REEL_TRUNCATED_UPLOAD")) throw error;
    console.log(`::warning::تحقق R2 تعذّر: ${error instanceof Error ? error.message : error}`);
  }
}

async function loadSeen() {
  try {
    const raw = JSON.parse(await readFile(STATE_PATH, "utf8"));
    return new Set(Array.isArray(raw?.ids) ? raw.ids.map(String) : []);
  } catch {
    return new Set();
  }
}

async function saveSeen(seen) {
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  const ids = [...seen].slice(-MAX_SEEN);
  await writeFile(STATE_PATH, `${JSON.stringify({ ids }, null, 2)}\n`, "utf8");
}

const IMAGE_MAGIC = new Set([0xff, 0xd8]);   // JPEG SOI

async function download(url, dest) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; KorovaNewsReels/1.0)",
      "Accept": "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8",
    },
    signal: AbortSignal.timeout(60_000),
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`Image HTTP ${response.status}`);
  const type = String(response.headers.get("content-type") || "").toLowerCase();
  const buffer = Buffer.from(await response.arrayBuffer());
  /* 🆕 v2.4 — بعض الـCDNs كترجع صفحة HTML بـ200 بدل صورة (403/401 صفحة).
     بلا هاد الفحص، ffmpeg كيطيح من بعد بمُدخل خايب. */
  if (!type.startsWith("image/") || buffer.length < 2048) {
    throw new Error(`Not an image (${type || "no content-type"}, ${buffer.length}B)`);
  }
  if (!(IMAGE_MAGIC.has(buffer[0]) && IMAGE_MAGIC.has(buffer[1])) &&
      !(buffer[0] === 0x89 && buffer[1] === 0x50)) {
    throw new Error("Not a JPEG/PNG payload");
  }
  await writeFile(dest, buffer);
}

/* 🆕 صورة بديلة: إلا الخبر ما عندوش صورة، نصنعو بطاقة عنوان.
   v2.1 — ما نستعملوش ImageMagick/Pango (كيطيح على Linux ديال Actions):
   نكتبو SVG ونصوّرو بـffmpeg (داخل فـffmpeg أصلًا). */
function xmlEscape(value) {
  return String(value || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function wrapTitle(text, maxChars = 22, maxLines = 6) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if ((line + " " + word).trim().length > maxChars && line) {
      lines.push(line.trim());
      line = word;
      if (lines.length >= maxLines) break;
    } else {
      line = `${line} ${word}`.trim();
    }
  }
  if (line && lines.length < maxLines) lines.push(line.trim());
  return lines;
}

async function titleCard(item, workDir) {
  const dest = path.join(workDir, "img0.png");
  const svgPath = path.join(workDir, "card.svg");
  const lines = wrapTitle(item.title, 24, 6);
  const lineHeight = 78;
  const startY = 700;
  const tspans = lines.map((text, index) =>
    `<tspan x="540" dy="${index === 0 ? 0 : lineHeight}">${xmlEscape(text)}</tspan>`).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0b1220"/>
      <stop offset="55%" stop-color="#12253d"/>
      <stop offset="100%" stop-color="#0b1220"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1920" fill="url(#bg)"/>
  <circle cx="540" cy="330" r="120" fill="none" stroke="#ffd166" stroke-width="10" opacity="0.85"/>
  <text x="540" y="352" font-family="DejaVu Sans, Noto Sans" font-size="58" font-weight="700"
        fill="#ffd166" text-anchor="middle">KOROVA</text>
  <text x="540" y="620" font-family="Noto Sans Arabic, DejaVu Sans" font-size="32"
        fill="#93a5c4" text-anchor="middle">خبر اليوم</text>
  <text x="540" y="${startY}" font-family="Noto Sans Arabic, DejaVu Sans" font-size="64"
        font-weight="700" fill="#ffffff" text-anchor="middle" direction="rtl">${tspans}</text>
  <text x="540" y="1780" font-family="DejaVu Sans" font-size="36" fill="#93a5c4"
        text-anchor="middle">korovasa.blogspot.com</text>
</svg>`;
  await writeFile(svgPath, svg, "utf8");

  try {
    await run("ffmpeg", [
      "-hide_banner", "-y",
      "-i", svgPath,
      "-vf", "format=rgba,scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x0b1220",
      "-frames:v", "1", "-update", "1", dest,
    ]);
    return dest;
  } catch (error) {
    console.log("⚠️ بطاقة SVG ما تصنعتش:", error instanceof Error ? error.message : error);
    return null;
  }
}

const IG_PENDING_RE = /IN_PROGRESS|pending|partial|instagram:processing|ما كملش المعالجة/i;

/* 🔁 النشر عبر الجسر مع تأنّي على معالجة إنستغرام */
async function publishWithIgRetry(item, videoUrl, caption, publishId) {
  const waits = [0, 30000, 60000];
  let last = null;
  for (const wait of waits) {
    if (wait) {
      console.log(`⏳ إنستغرام مازال كيعالج — كنستنّاو ${wait / 1000}s وكنعاودو…`);
      await new Promise((r) => setTimeout(r, wait));
    }
    try {
      /* ⚠️ external_id فريد لكل محاولة — الـWorker كيخزّن النتيجة ويعاود يرجّعها
         إلا تعاود بنفس المعرف. باش الـretry يخدم فعلاً، كنبدّلو فكل محاولة. */
      const attemptId = wait ? `${publishId}-r${wait / 1000}` : publishId;
      const res = await publishViaCloudflare(item, videoUrl, caption, attemptId);
      last = res;
      const igPending = res && res.instagram && (res.instagram.pending || res.instagram.phase === "processing");
      const fbOk = !!(res && res.facebook && (res.facebook.success || res.facebook.permalink));
      if (!igPending) return res;
      console.log(JSON.stringify({ ig_pending: true, fb_ok: fbOk, ig: res.instagram }, null, 2));
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (!IG_PENDING_RE.test(msg)) throw error;      // فشل حقيقي
      console.log(`⏳ (استثناء) إنستغرام كيعالج: ${msg.slice(0, 140)}`);
      last = last || { instagram: { pending: true, error: msg } };
    }
  }
  /* بقى pending — ماشي فشل: الـWorker كيكمّل */
  console.log("::warning::إنستغرام مازال كيعالج — الريل متنشر على فيسبوك، وإنستغرام غادي يكمل وحدو.");
  return {
    ...(last || {}),
    success: true,
    partial: true,
    instagram_pending: true,
    note: "IG processing — يتأكّد من ?type=reel_status",
  };
}

async function renderReel(item, workDir) {
  const images = [];
  for (const [index, url] of (item.images || []).slice(0, MAX_IMAGES).entries()) {
    const dest = path.join(workDir, `img${index}.jpg`);
    try {
      await download(url, dest);
      images.push(dest);
    } catch {
      /* skip broken image */
    }
  }
  if (!images.length) {
    /* 🆕 v2.3 — بطاقة العنوان ماشي حلّ: ريل بصورة مصطنعة ما عندو معنى.
       إلا ALLOW_TITLE_CARD=1 كنرجعو ليها كحل أخير فقط. */
    if (String(process.env.ALLOW_TITLE_CARD || "0").trim() !== "1") {
      return null;   // ⇒ الـpicker كيدوز للخبر اللي من بعدو
    }
    const card = await titleCard(item, workDir);
    if (!card) throw new Error(`No news image — "${item.title}" بلا صور، وبطاقة العنوان ما تصنعتش`);
    images.push(card);
    console.log("🖼️ الخبر بلا صورة — استعملنا بطاقة عنوان (ALLOW_TITLE_CARD=1)");
  }
  const out = path.join(workDir, "news-reel.mp4");
  /* ✂️ --body إجباري فـrender_news_reel.py ⇒ عمّرو دايمًا.
     v2.2: ننظّفو النص (RTL marks + nbsp) قبل ما يمشي لـPango. */
  const cleanBody = cleanText(item.body);
  if (!cleanBody) {
    throw new Error("تفاصيل الخبر فارغة — لن يُنشر الريل");
  }
  const cleanTitle = cleanText(item.title).slice(0, 180) || "خبر من كوروفا";
  const buildArgs = (body) => {
    const args = [RENDER, "--title", cleanTitle, "--body", body || " ", "--icon", ICON, "--out", out];
    for (const image of images) args.push("--image", image);
    return args;
  };
  await run("python3", buildArgs(cleanBody));
  /* 🎵 v2.3 — الموسيقى لفيسبوك (وإنستغرام يدعم Fallback إذا تعذّر Audio API في Cloudflare) */
  const wantBed = String(process.env.FB_MUSIC_BED || "1").trim() !== "0";
  if (!wantBed) {
    console.log("🎵 fb-bed مطفّي (FB_MUSIC_BED=0) — الموسيقى من إنستغرام برك");
    return out;
  }
  const audioDirs = [
    (process.env.PRIVATE_AUDIO_DIR || "/tmp/korova-private-audio").trim(),
    path.join(ROOT, "assets", "music"),
  ].filter(Boolean);
  const bed = audioDirs
    .flatMap((dir) => ["fb-bed.mp3", "fb-bed.mp3.mp3", "fb-bed.m4a", "fb-bed.wav"].map((n) => path.join(dir, n)))
    .find((p) => existsSync(p));
  if (!bed) {
    console.log("ما كاش fb-bed.mp3 لا في R2 الخاص ولا في assets/music/ — بلا موسيقى");
    return out;
  }
  const info = await stat(bed);
  const head = await readFile(bed);
  const start = head.subarray(0, 80).toString("utf8");
  const preview = start.replace(/[^\t\n\r\x20-\x7e]/g, ".");
  console.log(JSON.stringify({ bed: path.basename(bed), bytes: info.size, preview }, null, 2));
  if (info.size < 8000 || start.startsWith("version https://git-lfs") || start.startsWith("<!DOCTYPE") || start.startsWith("<html")) {
    throw new Error(`fb-bed.mp3 تالف (${info.size} بايت، لازم مئات الكيلو على الأقل). امسحو من GitHub و Upload الملف الأصلي من الكمبيوتر.`);
  }
  const mixed = path.join(workDir, "news-reel-bed.mp4");
  const videoDuration = await mediaDuration(out);
  if (!videoDuration) throw new Error("تعذّر قياس مدة الريل قبل إضافة الموسيقى");
  /* 🔒 بدل ‑shortest: الصوت يتمدّد (apad) والمدة تتحكم فيها الڤيديو (‑t).
     ‑shortest كان كيخلي طول الموسيقى يحدد طول الريل ⇒ ريلز مقطوعة على FB وIG وTikTok. */
  await run("ffmpeg", [
    "-hide_banner", "-y",
    "-fflags", "+genpts",
    "-i", out,
    "-stream_loop", "-1", "-i", bed,
    "-map", "0:v:0", "-map", "1:a:0",
    "-af", "apad",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-t", videoDuration.toFixed(3),
    "-video_track_timescale", "90000",
    "-movflags", "+faststart",
    mixed,
  ]);
  const mixedDuration = await mediaDuration(mixed);
  if (mixedDuration + 0.25 < videoDuration) {
    throw new Error(`REEL_TRUNCATED: الريل ${videoDuration.toFixed(2)}s وبعد الموسيقى ولّى ${mixedDuration.toFixed(2)}s — توقفنا بلا نشر`);
  }
  await copyFile(mixed, out);
  console.log(`موسيقى مرخّصة: ${path.basename(bed)} — المدة النهائية ${mixedDuration.toFixed(2)}s`);
  return out;
}

/* ═══════════════ اختيار الخبر (v2.0) ═══════════════ */
async function chooseNews(seen, force) {
  /* 🔴 v2.4 — الافتراضي ولّى "rss". */
  const mode = String(process.env.NEWS_PICK || "rss").toLowerCase();   // rss (افتراضي) | blog | auto
  const seenIds = force ? [] : [...seen];

  if (mode === "blog" || mode === "auto") {
    try {
      const news = await fetchLatestNews(8);
      const blogItem = force ? news[0] : news.find((row) => row.id && !seen.has(String(row.id)));
      if (blogItem) {
        console.log("📰 المصدر: البلوق —", blogItem.title);
        return blogItem;
      }
      console.log("ℹ️ البلوق ما عندو مقال جديد — كندوزو لمصادر RSS");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Unexpected token '?</.test(message) || /not valid JSON/i.test(message)) {
        console.log("ℹ️ مصدر البلوق رجع XML/RSS ماشي JSON — كندوزو لمصادر RSS");
      } else {
        console.log("⚠️ البلوق طاح:", message);
      }
    }
  }

  const pick = await pickTopStory({ seenIds });

  if (!pick || pick.noPick) {
    if (pick?.debug) console.log(JSON.stringify({ debug: pick.debug, feed_errors: pick.feedErrors }, null, 2));
    return null;
  }

  console.log(JSON.stringify({
    picked: pick.title, tier: pick.tierLabel, score: pick.score,
    age_hours: pick.ageHours, images: (pick.images || []).length,
    source: pick.source, url: pick.url,
    alternates: pick.alternates,
    debug: pick.debug,
    feed_errors: pick.feedErrors,
  }, null, 2));

  if (!force && pick.url && seen.has(String(pick.url))) {
    console.log("::warning::الخبر المختار سبق تنشر — ما نعاودوهش");
    return null;
  }

  return {
    id: pick.url || pick.title,
    title: cleanText(pick.title),
    body: cleanText(pick.summary),
    images: pick.images || [],
    link: pick.resolvedUrl || pick.url || "",
    source: pick.source,
    tier: pick.tier,
  };
}

function validateNewsDetails(item) {
  const title = String(item.title || "").trim();
  const body = String(item.body || "")
    .replace(/\s*\bThe post\b[\s\S]*\bappeared first on\b[\s\S]*$/i, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!title || !body) return "العنوان أو التفاصيل فارغة";

  // رفض النص فقط إذا كان مقطوعاً في نهايته (وليس لمجرد وجود ... وسط الجملة)
  if (/(?:\[\s*(?:\.{2,}|…)\s*\]|\.{3,}|…)\s*$/.test(body)) {
    return "تفاصيل الخبر مقطوعة";
  }

  if (/\bthe post\b[\s\S]*\bappeared first on\b/i.test(body)
      || /\bappeared first on\b/i.test(body)) {
    return "التفاصيل تحتوي على توقيع المصدر";
  }

  if (body.length < 120) return "التفاصيل قصيرة جداً";

  if (!/[.!?؟。]["'»”)]*$/.test(body)) {
    return "التفاصيل لا تنتهي بجملة مكتملة";
  }

  item.body = body;
  return "";
}

async function main() {
  const once = process.env.WORKER_ONCE !== "0";
  const publish = process.env.AUTO_PUBLISH === "1";
  const force = process.env.FORCE_NEWS_REEL === "1";
  const seen = await loadSeen();
  const attemptSeen = new Set(force ? [] : seen);

  let item = null;
  let videoPath = null;
  const workDir = await mkdtemp(path.join(os.tmpdir(), "korova-news-"));
  await mkdir(workDir, { recursive: true });
  try {
    for (let attempt = 0; attempt < MAX_PICK_ATTEMPTS; attempt++) {
      const candidate = await chooseNews(attemptSeen, force && attempt === 0);
      if (!candidate) break;
      const candId = String(candidate.id || candidate.title || `cand-${attempt}`);

      const detailProblem = validateNewsDetails(candidate);
      if (detailProblem) {
        console.log(JSON.stringify({
          skipped_candidate: true,
          attempt: attempt + 1,
          reason: detailProblem,
          title: candidate.title,
          source: candidate.source || "blog",
          link: candidate.link || "",
        }, null, 2));
        attemptSeen.add(candId);
        continue;
      }

      const subDir = path.join(workDir, `try-${attempt}`);
      await mkdir(subDir, { recursive: true });
      const rendered = await renderReel(candidate, subDir);
      if (!rendered) {
        console.log(JSON.stringify({
          skipped_candidate: true,
          attempt: attempt + 1,
          reason: "picked story has no downloadable image",
          title: candidate.title,
        }, null, 2));
        attemptSeen.add(candId);
        continue;
      }

      item = candidate;
      videoPath = rendered;
      break;
    }

    if (!item || !videoPath) {
      console.log(JSON.stringify({ skipped: true, reason: "no valid unseen news with image", seen: seen.size, force }, null, 2));
      if (force || process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
        console.log("::warning::ما لقيناش خبر جديد كامل التفاصيل وبصورة. زيد مقال أخبار، ولا جرّب مرة ثانية.");
      }
      return;
    }

    const posterPath = videoPath.replace(/\.mp4$/i, ".jpg");
    const localVideo = path.join(ROOT, "news-reel.mp4");
    const localPoster = path.join(ROOT, "news-reel.jpg");
    await copyFile(videoPath, localVideo);
    if (existsSync(posterPath)) await copyFile(posterPath, localPoster).catch(() => {});

    const result = {
      id: item.id,
      title: item.title,
      images: (item.images || []).length,
      video: localVideo,
      published: false,
    };

    if (!publish) {
      // A preview is not a publication; leave this story eligible for the next live run.
      console.log(JSON.stringify({ ...result, note: "AUTO_PUBLISH=0 — rendered only" }, null, 2));
      return;
    }

    /* 🔑 publishId فريد لكل خبر */
    const publishId = `${String(item.id).slice(0, 60)}-${Date.now().toString(36)}`;
    const stored = await uploadNewsReel(publishId, localVideo, existsSync(localPoster) ? localPoster : null);
    await verifyUploadedVideo(stored.videoUrl, localVideo);
    const caption = newsCaption(item);
    const useBridge = !!(process.env.REELS_WORKER_URL && process.env.REELS_WORKER_KEY);
    let published;
    if (useBridge) {
      published = await publishWithIgRetry(item, stored.videoUrl, caption, publishId);
      const fbOk = !!(published && published.facebook && published.facebook.success);
      const igOk = !!(published && published.instagram && (published.instagram.success || published.instagram.skipped));
      if (published && published.success !== true && !fbOk && !igOk) {
        const fbErr = published?.facebook?.error || "FB failed";
        const igErr = published?.instagram?.error || "IG failed";
        throw new Error(`Cloudflare bridge failed — FB: ${fbErr} | IG: ${igErr}`);
      }
    } else {
      const facebook = await publishFacebookReel(caption, stored.videoUrl);
      let instagram = null;
      let instagramError = null;
      try {
        instagram = await publishInstagramReel(caption, stored.videoUrl, null);
      } catch (error) {
        instagramError = error instanceof Error ? error.message : String(error);
      }
      published = { facebook, instagram, instagramError };
      if (instagramError) throw new Error(`Facebook published, Instagram failed: ${instagramError}`);
    }
    if (published && (published.deduplicated === true
        || (published.facebook && published.facebook.duplicate === true && published.facebook.success !== true))) {
      seen.add(String(item.id));
      await saveSeen(seen);
      console.log("::warning::الـWorker رجع «مكرر» — سجّلناه فـseen باش التشغيل الجاي يجيب خبر آخر.");
      return;
    }
    seen.add(String(item.id));
    await saveSeen(seen);
    console.log(JSON.stringify({
      ...result,
      published: true,
      via: useBridge ? "cloudflare" : "graph",
      videoUrl: stored.videoUrl,
      ...published,
    }, null, 2));
    if (process.env.NEWS_TIKTOK_HANDOFF === "1" && process.env.GITHUB_OUTPUT) {
      if (newsTikTokReady(published, useBridge)) {
        const dir = await mkdtemp(path.join(os.tmpdir(), "korova-news-buffer-"));
        const handoff = path.join(dir, "metadata.json");
        await writeFile(handoff, JSON.stringify({ title: item.title, caption }), { mode: 0o600 });
        await appendFile(process.env.GITHUB_OUTPUT, `buffer_handoff=${handoff}\n`);
      } else {
        console.warn("::warning::TikTok not sent: a fresh Facebook and Instagram publication was not confirmed.");
      }
    }
  } finally {
    if (once) await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
