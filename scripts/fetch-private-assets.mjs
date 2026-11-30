#!/usr/bin/env node
import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = (process.env.PRIVATE_AUDIO_DIR || "/tmp/korova-private-audio").trim() || "/tmp/korova-private-audio";
const MIN_AUDIO_BYTES = 8000;

function argValue(prefix, fallback = "") {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : fallback;
}

function isValidBucket(name) {
  return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name);
}

async function isValidLocalAudio(filePath) {
  if (!existsSync(filePath)) return false;
  const st = await stat(filePath);
  if (st.size < MIN_AUDIO_BYTES) return false;
  const buf = await readFile(filePath);
  const head = buf.subarray(0, 120).toString("utf8");
  if (head.startsWith("version https://git-lfs") || head.startsWith("<!DOCTYPE") || head.startsWith("<html")) {
    return false;
  }
  return true;
}

async function hasAnyLocal(candidates) {
  for (const rel of candidates) {
    const p = path.resolve(ROOT, rel);
    if (await isValidLocalAudio(p)) return p;
  }
  return null;
}

function makeClient() {
  const customEndpoint = (process.env.PRIVATE_ASSETS_ENDPOINT || "").trim();
  const rawEndpoint = customEndpoint || (process.env.AWS_ENDPOINT_URL_S3 || "").trim();
  if (!rawEndpoint) throw new Error("Missing PRIVATE_ASSETS_ENDPOINT (or AWS_ENDPOINT_URL_S3)");
  const endpoint = new URL(rawEndpoint);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) {
    throw new Error("PRIVATE_ASSETS_ENDPOINT must be a credential-free HTTPS endpoint");
  }
  const accessKeyId = (process.env.PRIVATE_ASSETS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.PRIVATE_ASSETS_SECRET || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("Missing R2 credentials (PRIVATE_ASSETS_KEY_ID/SECRET or AWS_ACCESS_KEY_ID/SECRET)");
  }
  const region = (
    process.env.PRIVATE_ASSETS_REGION ||
    (customEndpoint ? "auto" : process.env.AWS_REGION) ||
    "auto"
  ).trim();
  return new S3Client({
    region,
    endpoint: endpoint.toString(),
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
}

async function fetchFirstMatch(client, bucket, keys, destBasenameOverride = null) {
  for (const key of keys) {
    try {
      const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      if (!res?.Body) continue;
      const bytes = Buffer.from(await res.Body.transformToByteArray());
      if (bytes.length < MIN_AUDIO_BYTES) {
        throw new Error(`Audio object '${key}' too small (${bytes.length} bytes)`);
      }
      const head = bytes.subarray(0, 120).toString("utf8");
      if (head.startsWith("version https://git-lfs") || head.startsWith("<!DOCTYPE") || head.startsWith("<html")) {
        throw new Error(`Audio object '${key}' is not a valid binary audio file`);
      }
      const ext = path.extname(key) || ".mp3";
      const outName = destBasenameOverride ? `${destBasenameOverride}${ext}` : path.basename(key);
      const outPath = path.join(OUT_DIR, outName);
      await writeFile(outPath, bytes, { mode: 0o600 });
      console.log(`Fetched private audio: ${outName} (${bytes.length} bytes)`);
      return outPath;
    } catch (err) {
      const status = err?.$metadata?.httpStatusCode;
      const code = String(err?.name || err?.Code || "");
      if (code === "NoSuchBucket") {
        throw new Error(
          "Private R2 bucket not found on the configured endpoint — set PRIVATE_ASSETS_ENDPOINT to your Cloudflare R2 S3 endpoint (https://<ACCOUNT_ID>.r2.cloudflarestorage.com)."
        );
      }
      if (status === 404 || code === "NoSuchKey" || code === "NotFound") {
        continue;
      }
      if (status === 403 || code === "AccessDenied") {
        throw new Error(
          "R2 access denied (403) reading private audio bucket — verify PRIVATE_ASSETS_KEY_ID/SECRET has Object Read permission on the private R2 bucket."
        );
      }
      throw new Error(`Failed reading private audio from R2 (${code || status || "error"}): ${err?.message || "unknown"}`);
    }
  }
  return null;
}

async function main() {
  const target = argValue("--target=", "all").toLowerCase();
  const bucket = (process.env.PRIVATE_ASSETS_BUCKET || "").trim();

  const localRecords = await hasAnyLocal([
    "records-preview/work/ref-music.mp3",
    "records-preview/work/ref-music.m4a",
  ]);
  const localNews = await hasAnyLocal([
    "assets/music/fb-bed.mp3",
    "assets/music/fb-bed.mp3.mp3",
    "assets/music/fb-bed.m4a",
    "assets/music/fb-bed.wav",
  ]);

  if (!bucket) {
    if ((target === "records" && localRecords) || (target === "news" && localNews) || (target === "all" && localRecords && localNews)) {
      console.log("PRIVATE_ASSETS_BUCKET not set; using local repository audio.");
      return;
    }
    throw new Error(
      "Missing PRIVATE_ASSETS_BUCKET secret. Create a private R2 bucket (no public access), upload your audio files, and add PRIVATE_ASSETS_BUCKET to GitHub Secrets."
    );
  }

  if (!isValidBucket(bucket)) {
    throw new Error("PRIVATE_ASSETS_BUCKET is not a valid R2/S3 bucket name");
  }

  await mkdir(OUT_DIR, { recursive: true, mode: 0o700 });
  const client = makeClient();

  if (target === "records" || target === "all") {
    const refFile = await fetchFirstMatch(
      client,
      bucket,
      [
        "ref-music.mp3",
        "music/ref-music.mp3",
        "audio/ref-music.mp3",
        "ref-music.m4a",
        "music/ref-music.m4a",
        "audio/ref-music.m4a",
      ],
      "ref-music"
    );
    const bedFile = await fetchFirstMatch(
      client,
      bucket,
      [
        "fb-bed.mp3",
        "music/fb-bed.mp3",
        "audio/fb-bed.mp3",
        "fb-bed.mp3.mp3",
        "fb-bed.m4a",
        "music/fb-bed.m4a",
        "fb-bed.wav",
        "music/fb-bed.wav",
      ],
      "fb-bed"
    );
    if (!refFile && !bedFile && !localRecords && !localNews) {
      throw new Error(
        "No records audio found in private R2 bucket (upload ref-music.mp3 and/or fb-bed.mp3 to the private bucket)."
      );
    }
  } else if (target === "news") {
    const bedFile = await fetchFirstMatch(
      client,
      bucket,
      [
        "fb-bed.mp3",
        "music/fb-bed.mp3",
        "audio/fb-bed.mp3",
        "fb-bed.mp3.mp3",
        "fb-bed.m4a",
        "music/fb-bed.m4a",
        "fb-bed.wav",
        "music/fb-bed.wav",
      ],
      "fb-bed"
    );
    if (!bedFile && !localNews) {
      throw new Error(
        "No fb-bed audio found in private R2 bucket (upload fb-bed.mp3 to the private bucket)."
      );
    }
  } else {
    throw new Error(`Unknown --target=${target} (expected records, news, or all)`);
  }
}

main().catch((err) => {
  console.error(err?.message || String(err));
  process.exit(1);
});
