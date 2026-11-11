import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile, copyFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const DATA_DIR = path.resolve(process.env.DATA_DIR || "./data");
export const RENDER_DIR = path.join(DATA_DIR, "rendered");
const DOWNLOAD_DIR = path.join(DATA_DIR, "downloads");
const FONT = process.env.FFMPEG_FONT || "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";

export function run(command, args, { timeout = 180_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk.toString()}`.slice(-12_000); });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${command} exited ${code}: ${stderr.split("\n").slice(-8).join(" | ")}`));
    });
  });
}

export async function ffmpegAvailable() {
  try { await run("ffmpeg", ["-version"], { timeout: 10_000 }); await run("ffprobe", ["-version"], { timeout: 10_000 }); return true; }
  catch { return false; }
}

function privateAddress(address) {
  return /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|::ffff:(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.)|fc|fd|fe80:)/i.test(address);
}

async function assertPublicMediaUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Only credential-free HTTPS video URLs are allowed");
  const addresses = await lookup(url.hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => privateAddress(address) || isIP(address) === 0)) throw new Error("Video host resolves to a private or invalid address");
  return url.toString();
}

async function fetchPublicVideo(initialUrl) {
  let current = initialUrl;
  for (let redirect = 0; redirect < 6; redirect += 1) {
    const safeUrl = await assertPublicMediaUrl(current);
    const response = await fetch(safeUrl, { headers: { "User-Agent": "KorovaLicensedReels/1.0" }, redirect: "manual", signal: AbortSignal.timeout(120_000) });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (!location) throw new Error(`Video redirect HTTP ${response.status} has no Location`);
    current = new URL(location, safeUrl).toString();
  }
  throw new Error("Too many video redirects");
}

export async function downloadVideo(value, id) {
  await mkdir(DOWNLOAD_DIR, { recursive: true });
  const destination = path.join(DOWNLOAD_DIR, `${id}.source`);
  const response = await fetchPublicVideo(value);
  if (!response.ok || !response.body) throw new Error(`Video download HTTP ${response.status}`);
  const contentType = response.headers.get("content-type") || "";
  if (/text\/html|application\/json/i.test(contentType)) throw new Error(`Provider returned ${contentType}, not a video`);
  const maxBytes = Number(process.env.MAX_DOWNLOAD_MB || 500) * 1024 * 1024;
  const announced = Number(response.headers.get("content-length") || 0);
  if (announced > maxBytes) throw new Error(`Video exceeds ${maxBytes} bytes`);
  const hash = createHash("sha256");
  let total = 0;
  const source = Readable.fromWeb(response.body);
  source.on("data", (chunk) => {
    total += chunk.length;
    hash.update(chunk);
    if (total > maxBytes) source.destroy(new Error(`Video exceeds ${maxBytes} bytes`));
  });
  try { await pipeline(source, createWriteStream(destination)); }
  catch (error) { await rm(destination, { force: true }); throw error; }
  return { path: destination, contentHash: hash.digest("hex"), bytes: total };
}

export async function probe(filePath) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", filePath], { timeout: 30_000 });
  const parsed = JSON.parse(stdout);
  const video = parsed.streams?.find((stream) => stream.codec_type === "video");
  const audio = parsed.streams?.find((stream) => stream.codec_type === "audio");
  const duration = Number(parsed.format?.duration);
  if (!video || !Number.isFinite(duration) || duration < 5) throw new Error("Clip has no valid video stream or is shorter than 5 seconds");
  if ((process.env.REQUIRE_AUDIO || "true") === "true" && !audio) throw new Error("Clip has no audio track");
  return { duration, width: Number(video.width), height: Number(video.height), hasAudio: Boolean(audio) };
}

function safeText(value, max) {
  return String(value || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export async function montage(reel, sourcePath) {
  await mkdir(RENDER_DIR, { recursive: true });
  await mkdir(DOWNLOAD_DIR, { recursive: true });
  const output = path.join(RENDER_DIR, `${reel.id}.mp4`);
  const poster = path.join(RENDER_DIR, `${reel.id}.jpg`);
  const probeData = await probe(sourcePath);
  const duration = Math.min(Number(process.env.REEL_MAX_SECONDS || 45), probeData.duration);
  const fadeOut = Math.max(0, duration - 0.45).toFixed(2);
  const titlePath = path.join(DOWNLOAD_DIR, `${reel.id}.title.txt`);
  const metaPath = path.join(DOWNLOAD_DIR, `${reel.id}.meta.txt`);
  await writeFile(titlePath, safeText(reel.title, 72), "utf8");
  await writeFile(metaPath, safeText(`${reel.home_team}  ×  ${reel.away_team}  •  ${reel.competition}`, 110), "utf8");

  // Vertical crop, clean licensed-footage titles and normalized original audio. No logo/watermark removal.
  const filter = [
    "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30",
    `trim=duration=${duration.toFixed(3)}`,
    "setpts=PTS-STARTPTS",
    "drawbox=x=0:y=0:w=iw:h=300:color=0x03140c@0.68:t=fill",
    "drawbox=x=54:y=75:w=8:h=150:color=0x52f2a2@1:t=fill",
    `drawtext=fontfile=${FONT}:textfile=${titlePath}:fontcolor=white:fontsize=54:text_shaping=1:x=w-tw-54:y=82`,
    `drawtext=fontfile=${FONT}:textfile=${metaPath}:fontcolor=0xc9e5d7:fontsize=27:text_shaping=1:x=w-tw-54:y=166`,
    "drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='KOROVA  /  MATCH REELS':fontcolor=0x52f2a2:fontsize=22:x=w-tw-54:y=h-70",
    "fade=t=in:st=0:d=0.3",
    `fade=t=out:st=${fadeOut}:d=0.45[v]`,
  ].join(",");
  const audio = `;anullsrc=channel_layout=stereo:sample_rate=44100,atrim=duration=${duration.toFixed(3)}[a]`;
  const args = [
    "-hide_banner", "-y", "-i", sourcePath,
    "-filter_complex", `${filter}${audio}`,
    "-map", "[v]", "-map", "[a]", "-t", duration.toFixed(3),
    "-c:v", "libx264", "-preset", process.env.FFMPEG_PRESET || "veryfast", "-crf", "23",
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ar", "44100",
    "-movflags", "+faststart", output,
  ];
  await run("ffmpeg", args, { timeout: Number(process.env.FFMPEG_TIMEOUT_MS || 300_000) });
  const fbOut = path.join(RENDER_DIR, `${reel.id}.fb.mp4`);
  const music = ["fb-bed.mp3", "fb-bed.m4a", "fb-bed.wav"]
    .map((n) => path.resolve("assets/music", n))
    .find((p) => existsSync(p));
  if (music) {
    const mixed = path.join(RENDER_DIR, `${reel.id}.mix.mp4`);
    await run("ffmpeg", [
      "-hide_banner", "-y",
      "-i", output,
      "-stream_loop", "-1", "-i", music,
      "-map", "0:v:0", "-map", "1:a:0",
      "-c:v", "copy",
      "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
      "-shortest", "-movflags", "+faststart",
      mixed,
    ], { timeout: Number(process.env.FFMPEG_TIMEOUT_MS || 300_000) });
    await copyFile(mixed, output);
    await copyFile(mixed, fbOut);
    await rm(mixed, { force: true });
  } else {
    await copyFile(output, fbOut);
  }
  await run("ffmpeg", ["-hide_banner", "-y", "-ss", String(Math.min(2, duration / 3)), "-i", output, "-frames:v", "1", "-vf", "scale=540:960", "-q:v", "3", poster], { timeout: 45_000 });
  const outputInfo = await stat(output);
  if (outputInfo.size < 20_000) throw new Error("Rendered video is unexpectedly small");
  return {
    renderedUrl: `/api/media/${reel.id}.mp4`,
    thumbnailUrl: `/api/media/${reel.id}.jpg`,
    durationSeconds: duration,
    width: 1080,
    height: 1920,
    bytes: outputInfo.size,
  };
}

export async function mediaFileFromUrl(url) {
  if (!url?.startsWith("/api/media/")) throw new Error("Rendered media URL is not local");
  const file = path.basename(url);
  const filePath = path.join(RENDER_DIR, file);
  await stat(filePath);
  return filePath;
}

export async function readMediaBuffer(url) {
  return readFile(await mediaFileFromUrl(url));
}
