#!/usr/bin/env node
/**
 * KOROVA — فحص ريل قبل/بعد النشر.
 *
 *   node scripts/check-reel.mjs news-reel.mp4
 *   node scripts/check-reel.mjs news-reel.mp4 --expect 12.4
 *   node scripts/check-reel.mjs news-reel.mp4 --url https://<r2>/korova-reels/news-reels/xxx.mp4
 *
 * كيقيس: مدة الكونتينر، مدة الڤيديو، عدد الفريمات، مدة الصوت، سطوع آخر فريم،
 * ويقارن حجم R2 بالحجم المحلي. كيخرج بـ0 إذا كلش سليم، وبـ1 إذا لقى قطع.
 */
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

function sh(cmd, args) {
  const out = spawnSync(cmd, args, { encoding: "utf8" });
  return { ok: out.status === 0, stdout: (out.stdout || "").trim(), stderr: (out.stderr || "").trim() };
}

function num(text) {
  const value = Number.parseFloat(String(text).trim());
  return Number.isFinite(value) ? value : 0;
}

function probe(file) {
  const r = sh("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
  if (!r.ok) throw new Error("ffprobe فشل: " + (r.stderr || "?").slice(0, 300));
  const data = JSON.parse(r.stdout);
  const video = (data.streams || []).find((s) => s.codec_type === "video") || {};
  const audio = (data.streams || []).find((s) => s.codec_type === "audio") || {};
  return {
    containerDuration: num(data.format?.duration),
    bytes: num(data.format?.size),
    width: num(video.width),
    height: num(video.height),
    fps: (() => { const [a, b] = String(video.avg_frame_rate || "0/1").split("/").map(Number); return b ? a / b : 0; })(),
    videoDuration: num(video.duration),
    nbFrames: num(video.nb_frames),
    audioDuration: num(audio.duration),
    hasAudio: Boolean(audio.codec_name),
    audioCodec: audio.codec_name || null,
    videoCodec: video.codec_name || null,
    pixFmt: video.pix_fmt || null,
  };
}

function decodedFrames(file) {
  const r = sh("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-map", "0:v:0", "-f", "null", "-"]);
  const match = /frame=\s*(\d+)/.exec(r.stderr.split("\n").reverse().join("\n"));
  return match ? Number(match[1]) : 0;
}

function lastFrameBrightness(file) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "reelcheck-"));
  try {
    const out = path.join(dir, "last.png");
    const r = sh("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-sseof", "-0.35", "-i", file, "-update", "1", "-frames:v", "1", out]);
    if (!r.ok) return null;
    const magick = sh("magick", [out, "-colorspace", "Gray", "-format", "%[fx:mean]", "info:"]);
    if (magick.ok) return num(magick.stdout);
    const convert = sh("convert", [out, "-colorspace", "Gray", "-format", "%[fx:mean]", "info:"]);
    return convert.ok ? num(convert.stdout) : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function remoteSize(url) {
  const res = await fetch(url, { method: "HEAD", headers: { "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, bytes: Number(res.headers.get("content-length") || 0) };
}

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("استعمال: node scripts/check-reel.mjs <file.mp4> [--expect ثواني] [--url رابط]");
  process.exit(2);
}
const expectArg = args.indexOf("--expect");
const expect = expectArg >= 0 ? num(args[expectArg + 1]) : 0;
const urlArg = args.indexOf("--url");
const url = urlArg >= 0 ? args[urlArg + 1] : "";

const info = probe(file);
const frames = decodedFrames(file);
const brightness = lastFrameBrightness(file);
const issues = [];

if (!info.hasAudio) issues.push("بلا مسار صوت (المنصات كترفض ولا كتعرض مشكل)");
if (info.width !== 1080 || info.height !== 1920) issues.push(`الأبعاد ${info.width}x${info.height} ماشي 1080x1920`);
if (info.fps && Math.abs(info.fps - 30) > 0.5) issues.push(`الـfps ${info.fps.toFixed(2)} ماشي 30`);
if (expect && info.containerDuration + 0.25 < expect) issues.push(`المدة ${info.containerDuration.toFixed(2)}s أقل من المتوقع ${expect}s ⇒ ملف مقطوع`);
if (info.videoDuration && info.containerDuration && info.videoDuration + 0.3 < info.containerDuration - 0.3) issues.push("مدة الڤيديو والصوت مختلفين بزاف");
if (info.nbFrames && frames && Math.abs(frames - info.nbFrames) > 3) issues.push(`الفريمات المعلنة ${info.nbFrames} والمقروءة ${frames} ⇒ ملف ناقص`);
if (brightness !== null && brightness < 0.02) issues.push(`آخر فريم كحل/فارغ (سطوع ${brightness.toFixed(3)})`);

const size = statSync(file).size;
let remote = null;
if (url) {
  remote = await remoteSize(url);
  if (!remote.ok) issues.push(`R2 ما جاوبش (HTTP ${remote.status})`);
  else if (remote.bytes && remote.bytes !== size) issues.push(`حجم R2 ${remote.bytes} ≠ المحلي ${size} ⇒ الرفع مقطوع`);
}

console.log(JSON.stringify({
  file,
  bytes: size,
  containerDuration: +info.containerDuration.toFixed(3),
  videoDuration: +info.videoDuration.toFixed(3),
  audioDuration: +info.audioDuration.toFixed(3),
  frames,
  nbFrames: info.nbFrames,
  fps: +info.fps.toFixed(2),
  size: `${info.width}x${info.height}`,
  videoCodec: info.videoCodec,
  audioCodec: info.audioCodec,
  pixFmt: info.pixFmt,
  lastFrameBrightness: brightness === null ? null : +brightness.toFixed(4),
  expected: expect || null,
  remote: remote ? remote.bytes : null,
  verdict: issues.length ? "BROKEN" : "OK",
  issues,
}, null, 2));

process.exit(issues.length ? 1 : 0);
