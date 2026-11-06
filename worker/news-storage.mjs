import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

let client;

function required(name) {
  const value = (process.env[name] || "").trim();
  if (!value) throw new Error(`${name} is required to upload the news reel`);
  return value;
}

function bucket() {
  const value = (process.env.MEDIA_BUCKET || "korova-reels").trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(value)) throw new Error("MEDIA_BUCKET is not a valid bucket name");
  return value;
}

function endpoint() {
  const value = new URL(required("AWS_ENDPOINT_URL_S3"));
  if (value.protocol !== "https:" || value.username || value.password) {
    throw new Error("AWS_ENDPOINT_URL_S3 must be a credential-free HTTPS endpoint");
  }
  return value.toString().replace(/\/$/, "");
}

function getClient() {
  if (!client) {
    client = new S3Client({
      region: required("AWS_REGION"),
      endpoint: endpoint(),
      credentials: {
        accessKeyId: required("AWS_ACCESS_KEY_ID"),
        secretAccessKey: required("AWS_SECRET_ACCESS_KEY"),
      },
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  return client;
}

function publicObjectUrl(key) {
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  const explicitBase = (process.env.MEDIA_PUBLIC_BASE_URL || process.env.PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
  const base = explicitBase || endpoint();
  if (!base.startsWith("https://")) throw new Error("Public media URL must use HTTPS");
  return `${base}/${bucket()}/${encoded}`;
}

function safeId(raw) {
  const cleaned = String(raw || "news").replace(/[^a-zA-Z0-9_-]/g, "").slice(-40);
  const id = cleaned.length >= 3 ? cleaned : `news${Date.now()}`;
  return id.slice(0, 80);
}

async function put(key, filePath, contentType) {
  const info = await stat(filePath);
  await getClient().send(new PutObjectCommand({
    Bucket: bucket(),
    Key: key,
    Body: createReadStream(filePath),
    ContentLength: info.size,
    ContentType: contentType,
    CacheControl: "public, max-age=31536000, immutable",
  }));
}

export async function uploadNewsReel(rawId, videoPath, posterPath) {
  const id = safeId(rawId);
  const videoKey = `news-reels/${id}.mp4`;
  await put(videoKey, videoPath, "video/mp4");
  let posterUrl = null;
  if (posterPath) {
    const posterKey = `news-reels/${id}.jpg`;
    try {
      await put(posterKey, posterPath, "image/jpeg");
      posterUrl = publicObjectUrl(posterKey);
    } catch {
      posterUrl = null;
    }
  }
  return {
    id,
    videoUrl: publicObjectUrl(videoKey),
    posterUrl,
  };
}
