import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
const SAFE_FILE = /^[a-zA-Z0-9_-]+\.(mp4|jpg)$/;

type Context = { params: Promise<{ file: string }> };

export async function GET(request: NextRequest, context: Context) {
  return serveMedia(request, context);
}

export async function HEAD(request: NextRequest, context: Context) {
  return serveMedia(request, context);
}

async function serveMedia(request: NextRequest, context: Context) {
  const { file } = await context.params;
  if (!SAFE_FILE.test(file)) return new NextResponse("Invalid media name", { status: 400 });
  if ((process.env.MEDIA_STORAGE_DRIVER || "local").toLowerCase() === "neon") {
    const base = (process.env.MEDIA_PUBLIC_BASE_URL || process.env.AWS_ENDPOINT_URL_S3 || "").replace(/\/$/, "");
    const bucket = process.env.MEDIA_BUCKET || "korova-reels";
    if (!base.startsWith("https://") || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
      return new NextResponse("Object storage is not configured", { status: 503 });
    }
    return NextResponse.redirect(`${base}/${bucket}/reels/${file}`, {
      status: 307,
      headers: { "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" },
    });
  }
  const root = path.resolve(process.env.DATA_DIR || "./data", "rendered");
  const filePath = path.resolve(root, file);
  if (!filePath.startsWith(`${root}${path.sep}`)) return new NextResponse("Invalid path", { status: 400 });
  try {
    const info = await stat(filePath);
    const type = file.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
    const range = request.headers.get("range");
    let start = 0;
    let end = info.size - 1;
    let status = 200;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) return new NextResponse("Invalid Range", { status: 416, headers: { "Content-Range": `bytes */${info.size}` } });
      if (match[1]) start = Number(match[1]);
      if (match[2]) end = Number(match[2]);
      if (!match[1] && match[2]) start = Math.max(0, info.size - Number(match[2]));
      end = Math.min(end, info.size - 1);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= info.size) {
        return new NextResponse("Range Not Satisfiable", { status: 416, headers: { "Content-Range": `bytes */${info.size}` } });
      }
      status = 206;
    }
    const headers = new Headers({
      "Content-Type": type,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=3600",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    });
    if (status === 206) headers.set("Content-Range", `bytes ${start}-${end}/${info.size}`);
    if (request.method === "HEAD") return new NextResponse(null, { status, headers });
    const stream = createReadStream(filePath, { start, end });
    return new NextResponse(Readable.toWeb(stream) as ReadableStream, { status, headers });
  } catch {
    return new NextResponse("Media not found", { status: 404 });
  }
}
