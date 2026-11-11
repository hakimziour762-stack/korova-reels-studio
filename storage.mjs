import { createReadStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { RENDER_DIR } from "./ffmpeg.mjs";

let client;

export function objectStorageEnabled() {
  return (process.env.MEDIA_STORAGE_DRIVER || "local").toLowerCase() === "neon";
}

function required(name) {
  const value = (process.env[name] || "").trim();
  if (!value) throw new Error(`${name} is required when MEDIA_STORAGE_DRIVER=neon`);
  return value;
}

function bucket() {
  const value = (process.env.MEDIA_BUCKET || "korova-reels").trim();
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(value)) throw new Error("MEDIA_BUCKET is not a valid bucket name");
  return value;
}

function endpoint() {
  const value = new URL(required("AWS_ENDPOINT_URL_S3"));
  if (value.protocol !== "https:" || value.username || value.password || value.search || value.hash) {
    throw new Error("AWS_ENDPOINT_URL_S3 must be a credential-free HTTPS endpoint");
  }
  return value.toString().replace(/\/$/, "");
}

export function getStorageClient() {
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

function keyFor(id, extension) {
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(id)) throw new Error("Invalid reel id for object storage");
  return `reels/${id}.${extension}`;
}

export function publicObjectUrl(key) {
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  const explicitBase = (process.env.MEDIA_PUBLIC_BASE_URL || "").trim().replace(/\/$/, "");
  const base = explicitBase || endpoint();
  if (!base.startsWith("https://")) throw new Error("MEDIA_PUBLIC_BASE_URL must use HTTPS");
  return `${base}/${bucket()}/${encoded}`;
}

async function put(key, filePath, contentType) {
  const info = await stat(filePath);
  await getStorageClient().send(new PutObjectCommand({
    Bucket: bucket(),
    Key: key,
    Body: createReadStream(filePath),
    ContentLength: info.size,
    ContentType: contentType,
    CacheControl: "public, max-age=31536000, immutable",
  }));
}

async function removeKey(key) {
  await getStorageClient().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}

export async function storeRenderedMedia(id, rendered) {
  if (!objectStorageEnabled()) return rendered;
  const videoKey = keyFor(id, "mp4");
  const posterKey = keyFor(id, "jpg");
  const videoPath = path.join(RENDER_DIR, `${id}.mp4`);
  const posterPath = path.join(RENDER_DIR, `${id}.jpg`);
  const uploaded = [];
  try {
    await put(videoKey, videoPath, "video/mp4");
    uploaded.push(videoKey);
    const fbPath = path.join(RENDER_DIR, `${id}.fb.mp4`);
    try {
      await stat(fbPath);
      const fbKey = keyFor(id, "fb.mp4");
      await put(fbKey, fbPath, "video/mp4");
      uploaded.push(fbKey);
    } catch { /* no facebook bed */ }
    await put(posterKey, posterPath, "image/jpeg");
    uploaded.push(posterKey);
    const result = {
      ...rendered,
      renderedUrl: publicObjectUrl(videoKey),
      thumbnailUrl: publicObjectUrl(posterKey),
      storage: "neon",
    };
    await Promise.all([rm(videoPath, { force: true }), rm(posterPath, { force: true }), rm(fbPath, { force: true })]);
    return result;
  } catch (error) {
    await Promise.all(uploaded.map((key) => removeKey(key).catch(() => {})));
    throw error;
  }
}

export async function deleteRenderedMedia(id) {
  if (!objectStorageEnabled()) return { deleted: 0 };
  await Promise.all([removeKey(keyFor(id, "mp4")), removeKey(keyFor(id, "jpg"))]);
  return { deleted: 2 };
}
