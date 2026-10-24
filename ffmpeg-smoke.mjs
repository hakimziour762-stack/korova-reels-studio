import assert from "node:assert/strict";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const directory = await mkdtemp(path.join(tmpdir(), "korova-reels-ffmpeg-"));
process.env.DATA_DIR = path.join(directory, "data");
process.env.REEL_MAX_SECONDS = "45";

try {
  const { run, montage, probe } = await import("../worker/ffmpeg.mjs");
  const source = path.join(directory, "source.mp4");
  await run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "8", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", source]);
  const result = await montage({ id: "smoke", title: "ملخص مباراة الاختبار", home_team: "النادي الأخضر", away_team: "نادي المدينة", competition: "بطولة الاختبار" }, source);
  const output = path.join(process.env.DATA_DIR, "rendered", "smoke.mp4");
  const metadata = await probe(output);
  assert.equal(metadata.width, 1080);
  assert.equal(metadata.height, 1920);
  assert.equal(metadata.hasAudio, true);
  assert.ok(metadata.duration >= 7.9 && metadata.duration <= 8.1);
  assert.ok((await stat(path.join(process.env.DATA_DIR, "rendered", "smoke.jpg"))).size > 1000);
  const report = { passed: true, result, metadata };
  await writeFile(path.join(directory, "result.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(directory, { recursive: true, force: true });
}
