#!/usr/bin/env node
/**
 * صوت فيسبوك فقط من ملف مرخّص في assets/music/
 * إنستغرام يبقى AAC صامت. ما نجبدو حتى صوت من يوتيوب/ميتا.
 *
 *   node scripts/korova-fb-music.mjs --in clip.mp4 --out-fb out-fb.mp4 --out-ig out-ig.mp4
 */
import { spawn } from "node:child_process";
import { readdirSync, existsSync, mkdirSync } from "node:fs";
import { resolve, extname, dirname } from "node:path";

const AUDIO_EXT = new Set([".mp3", ".m4a", ".aac", ".wav", ".ogg", ".flac"]);

function arg(name, fallback = "") {
  const i = process.argv.indexOf(name);
  return i >= 0 ? String(process.argv[i + 1] || "").trim() : fallback;
}
function fail(m) {
  console.error(m);
  process.exit(1);
}
function run(cmd, args) {
  return new Promise((resolveP, reject) => {
    const c = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    c.stderr.on("data", (d) => {
      err = (err + d.toString()).slice(-8000);
    });
    c.on("close", (code) => (code === 0 ? resolveP() : reject(new Error(cmd + " " + code + " " + err.slice(-400)))));
  });
}

export function findLicensedMusic(root = process.cwd()) {
  const dir = resolve(root, "assets/music");
  if (!existsSync(dir)) return "";
  const files = readdirSync(dir)
    .filter((n) => !n.startsWith(".") && AUDIO_EXT.has(extname(n).toLowerCase()))
    .sort();
  const prefer = files.find((n) => /^fb-bed\./i.test(n));
  const pick = prefer || files[0];
  return pick ? resolve(dir, pick) : "";
}

async function main() {
  const music = findLicensedMusic();
  if (!music) fail("ما كاش ملف في assets/music/ (mp3/m4a/wav). حط fb-bed.mp3 مرخّص.");
  const input = arg("--in");
  if (!input || !existsSync(input)) fail("--in فيديو ناقص");
  const outFb = arg("--out-fb", "out-fb.mp4");
  const outIg = arg("--out-ig", "out-ig.mp4");
  mkdirSync(dirname(resolve(outFb)), { recursive: true });
  mkdirSync(dirname(resolve(outIg)), { recursive: true });
  console.log("موسيقى مرخّصة:", music);

  await run("ffmpeg", [
    "-hide_banner", "-y",
    "-i", input,
    "-stream_loop", "-1", "-i", music,
    "-filter_complex", "[1:a]volume=0.35,aloop=loop=-1:size=2e9[a]",
    "-map", "0:v:0", "-map", "[a]",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-ac", "2",
    "-shortest", "-movflags", "+faststart",
    outFb,
  ]);
  console.log("FB:", outFb);

  await run("ffmpeg", [
    "-hide_banner", "-y",
    "-i", input,
    "-f", "lavfi", "-t", "1", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
    "-map", "0:v:0", "-map", "1:a:0",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "64k", "-ar", "44100", "-ac", "2",
    "-shortest", "-movflags", "+faststart",
    outIg,
  ]);
  console.log("IG صامت:", outIg);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => fail(String(e.message || e)));
}
