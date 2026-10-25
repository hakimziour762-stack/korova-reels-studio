import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const directory = await mkdtemp(path.join(tmpdir(), "korova-storage-test-"));
process.env.DATA_DIR = path.join(directory, "data");
process.env.MEDIA_STORAGE_DRIVER = "neon";
process.env.MEDIA_BUCKET = "korova-reels";
process.env.AWS_ENDPOINT_URL_S3 = "https://branch.storage.example.com";
process.env.AWS_REGION = "us-east-2";
process.env.AWS_ACCESS_KEY_ID = "test-access";
process.env.AWS_SECRET_ACCESS_KEY = "test-secret";

const { storeRenderedMedia, deleteRenderedMedia, publicObjectUrl, getStorageClient } = await import("../worker/storage.mjs");
const { publicMediaUrl } = await import("../worker/pipeline.mjs");
const storageClient = getStorageClient();
const originalSend = storageClient.send;
const calls = [];
storageClient.send = async (command) => {
  calls.push(command);
  command.input?.Body?.destroy?.();
  return {};
};

after(async () => {
  storageClient.send = originalSend;
  await rm(directory, { recursive: true, force: true });
});

test("public media URLs accept direct HTTPS and still support the local route", () => {
  assert.equal(publicMediaUrl("https://cdn.example.com/reels/a.mp4"), "https://cdn.example.com/reels/a.mp4");
  process.env.PUBLIC_BASE_URL = "https://reels.example.com";
  assert.equal(publicMediaUrl("/api/media/a.mp4"), "https://reels.example.com/api/media/a.mp4");
  assert.throws(() => publicMediaUrl("http://insecure.example.com/a.mp4"), /Rendered media URL/);
  assert.equal(publicObjectUrl("reels/a file.mp4"), "https://branch.storage.example.com/korova-reels/reels/a%20file.mp4");
});

test("rendered video and poster upload to Neon and leave no local media behind", async () => {
  const renderedDir = path.join(process.env.DATA_DIR, "rendered");
  await import("node:fs/promises").then(({ mkdir }) => mkdir(renderedDir, { recursive: true }));
  await writeFile(path.join(renderedDir, "reel-test.mp4"), Buffer.alloc(30_000, 1));
  await writeFile(path.join(renderedDir, "reel-test.jpg"), Buffer.alloc(2_000, 2));
  calls.length = 0;
  const result = await storeRenderedMedia("reel-test", {
    renderedUrl: "/api/media/reel-test.mp4",
    thumbnailUrl: "/api/media/reel-test.jpg",
    durationSeconds: 8,
    width: 1080,
    height: 1920,
    bytes: 30_000,
  });
  assert.equal(result.renderedUrl, "https://branch.storage.example.com/korova-reels/reels/reel-test.mp4");
  assert.equal(result.thumbnailUrl, "https://branch.storage.example.com/korova-reels/reels/reel-test.jpg");
  assert.deepEqual(calls.map((command) => [command.constructor.name, command.input.Key, command.input.ContentType]), [
    ["PutObjectCommand", "reels/reel-test.mp4", "video/mp4"],
    ["PutObjectCommand", "reels/reel-test.jpg", "image/jpeg"],
  ]);
  await assert.rejects(() => import("node:fs/promises").then(({ stat }) => stat(path.join(renderedDir, "reel-test.mp4"))));
  await assert.rejects(() => import("node:fs/promises").then(({ stat }) => stat(path.join(renderedDir, "reel-test.jpg"))));

  calls.length = 0;
  assert.deepEqual(await deleteRenderedMedia("reel-test"), { deleted: 2 });
  assert.deepEqual(calls.map((command) => [command.constructor.name, command.input.Key]), [
    ["DeleteObjectCommand", "reels/reel-test.mp4"],
    ["DeleteObjectCommand", "reels/reel-test.jpg"],
  ]);
});
