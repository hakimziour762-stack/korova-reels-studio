import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchLatestNews } from "./news-source.mjs";
import { newsCaption, publishFacebookReel, publishInstagramReel } from "./news-publish.mjs";
import { uploadNewsReel } from "./news-storage.mjs";
import { publishViaCloudflare } from "./news-bridge.mjs";
import { pickTopStory } from "./news-priority.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RENDER = path.join(ROOT, "scripts", "render_news_reel.py");
const ICON = process.env.NEWS_REEL_ICON
  || [path.join(ROOT, "assets", "news-reels", "korova-logo-on.png"), path.join(ROOT, "assets", "korova-logo-on.png")]
    .find((file) => existsSync(file))
  || path.join(ROOT, "assets", "news-reels", "korova-logo-on.png");
const STATE_PATH = process.env.NEWS_REEL_STATE_PATH
  || path.join(ROOT, "data", "news-reels-seen.json");
const MAX_IMAGES = 3;
const MAX_SEEN = 80;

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

async function download(url, dest) {
  const response = await fetch(url, {
    headers: { "User-Agent": "KorovaNewsReels/1.0" },
    signal: AbortSignal.timeout(60_000),
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`Image HTTP ${response.status}`);
  await writeFile(dest, Buffer.from(await response.arrayBuffer()));
}

async function renderReel(item, workDir) {
  const images = [];
  for (const [index, url] of item.images.slice(0, MAX_IMAGES).entries()) {
    const dest = path.join(workDir, `img${index}.jpg`);
    try {
      await download(url, dest);
      images.push(dest);
    } catch {
      /* skip broken image */
    }
  }
  if (!images.length) throw new Error("No news image");
  const out = path.join(workDir, "news-reel.mp4");
  const args = [RENDER, "--title", item.title, "--body", item.body, "--icon", ICON, "--out", out];
  for (const image of images) args.push("--image", image);
  await run("python3", args);
  const bed = ["fb-bed.mp3", "fb-bed.mp3.mp3", "fb-bed.m4a", "fb-bed.wav"]
    .map((n) => path.join(ROOT, "assets", "music", n))
    .find((p) => existsSync(p));
  if (!bed) {
    console.log("ما كاش assets/music/fb-bed.mp3 — فيسبوك بلا موسيقى مرخّصة");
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
  await run("ffmpeg", [
    "-hide_banner", "-y",
    "-i", out,
    "-stream_loop", "-1", "-i", bed,
    "-map", "0:v:0", "-map", "1:a:0",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-shortest", "-movflags", "+faststart",
    mixed,
  ]);
  await copyFile(mixed, out);
  console.log("موسيقى مرخّصة:", path.basename(bed));
  return out;
}

async function main() {
  const once = process.env.WORKER_ONCE !== "0";
  const publish = process.env.AUTO_PUBLISH === "1";
  const force = process.env.FORCE_NEWS_REEL === "1";
  const seen = await loadSeen();
const seenIds = force ? [] : [...seen];
const pick = await pickTopStory({ seenIds });

if (!pick) {
  console.log(JSON.stringify({ skipped: true, reason: "ما لقيناش خبر جديد", seen: seen.size }, null, 2));
  if (force || process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    throw new Error("ما كاش خبر جديد. زيد مقال، ولا بدّل المصادر.");
  }
  return;
}

const item = {
  id: pick.url || pick.title,        // ⚠️ الديدوب = الرابط، ماشي post-…
  title: pick.title,
  body: (pick.summary || "").slice(0, 900),
  images: pick.images || [],
  source: pick.source,
  tier: pick.tier,
  score: pick.score,
};

console.log(JSON.stringify({
  picked: item.title, tier: pick.tierLabel, score: pick.score,
  age_hours: pick.ageHours, images: item.images.length,
  alternates: pick.alternates,
}, null, 2)); {
    console.log(JSON.stringify({ skipped: true, reason: "no unseen news", seen: seen.size, force }, null, 2));
    if (force || process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
      throw new Error("ما كاش خبر جديد للنشر. زيد مقال أخبار فالموقع، ولا Run مع force.");
    }
    return;
  }
  const workDir = await mkdtemp(path.join(os.tmpdir(), "korova-news-"));
  await mkdir(workDir, { recursive: true });
  try {
    const videoPath = await renderReel(item, workDir);
    const posterPath = videoPath.replace(/\.mp4$/i, ".jpg");
    const localVideo = path.join(ROOT, "news-reel.mp4");
    const localPoster = path.join(ROOT, "news-reel.jpg");
    await copyFile(videoPath, localVideo);
    if (existsSync(posterPath)) await copyFile(posterPath, localPoster).catch(() => {});

    const result = {
      id: item.id,
      title: item.title,
      images: item.images.length,
      video: localVideo,
      published: false,
    };

    if (!publish) {
      seen.add(String(item.id));
      await saveSeen(seen);
      console.log(JSON.stringify({ ...result, note: "AUTO_PUBLISH=0 — rendered only" }, null, 2));
      return;
    }

    const publishId = force ? `${String(item.id).slice(0, 24)}-bed-${Date.now()}` : item.id;
    const stored = await uploadNewsReel(publishId, localVideo, existsSync(localPoster) ? localPoster : null);
    const caption = newsCaption(item);
    const useBridge = !!(process.env.REELS_WORKER_URL && process.env.REELS_WORKER_KEY);
    let published;
    if (useBridge) {
      published = await publishViaCloudflare(item, stored.videoUrl, caption, publishId);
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
    seen.add(String(item.id));
    await saveSeen(seen);
    console.log(JSON.stringify({
      ...result,
      published: true,
      via: useBridge ? "cloudflare" : "graph",
      videoUrl: stored.videoUrl,
      ...published,
    }, null, 2));
  } finally {
    if (once) await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
