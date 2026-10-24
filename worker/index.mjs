import { ensureSchema, query, setSetting, getSetting, closeDb, safeError, withWorkerLock, recordRun } from "./db.mjs";
import { ffmpegAvailable } from "./ffmpeg.mjs";
import { processQueue, publishDue, recoverStale, retryReel, scheduleReady, syncProviders } from "./pipeline.mjs";

let stopping = false;
let running = false;
const startedAt = Date.now();

async function handleRequest(request) {
  if (request.job_type === "sync") return recordRun("sync", syncProviders);
  if (request.job_type === "process") return processQueue();
  if (request.job_type === "publish") return publishDue();
  if (request.job_type === "retry") {
    const result = await retryReel(request.reel_id);
    return { ...result, publish: result.mode === "publish_retry" ? await publishDue() : await processQueue() };
  }
  throw new Error(`Unknown job request: ${request.job_type}`);
}

async function processRequests() {
  const requests = await query("UPDATE job_requests SET status='running' WHERE id IN(SELECT id FROM job_requests WHERE status='pending' ORDER BY created_at LIMIT 3) RETURNING *");
  for (const request of requests.rows) {
    try {
      const result = await handleRequest(request);
      await query("UPDATE job_requests SET status='done', result=$2, finished_at=now() WHERE id=$1", [request.id, JSON.stringify(result ?? {})]);
    } catch (error) {
      await query("UPDATE job_requests SET status='failed', result=$2, finished_at=now() WHERE id=$1", [request.id, JSON.stringify({ error: safeError(error) })]);
    }
  }
}

async function cycle() {
  if (running || stopping) return;
  running = true;
  try {
    await withWorkerLock(async () => {
      await setSetting("worker_heartbeat", new Date().toISOString());
      await processRequests();
      const lastSync = Date.parse(await getSetting("last_sync_at", "0")) || 0;
      const interval = Number(process.env.SYNC_INTERVAL_MINUTES || 120) * 60_000;
      if (Date.now() - lastSync >= interval) {
        await recordRun("sync", syncProviders).catch((error) => console.error("sync", safeError(error)));
        await setSetting("last_sync_at", new Date().toISOString());
      }
      await processQueue().catch((error) => console.error("montage", safeError(error)));
      await scheduleReady().catch((error) => console.error("schedule", safeError(error)));
      await publishDue().catch((error) => console.error("publish", safeError(error)));
    });
  } catch (error) {
    console.error("cycle", safeError(error));
  } finally {
    running = false;
  }
}

async function main() {
  console.log(`Korova Reels worker starting; timezone=${process.env.APP_TIMEZONE || "Africa/Algiers"}; slots=${process.env.REEL_PUBLISH_TIMES || "12:00,20:00"}`);
  let schemaReady = false;
  while (!schemaReady && !stopping) {
    try { await ensureSchema(); schemaReady = true; }
    catch (error) { console.error("database not ready", safeError(error)); await new Promise((resolve) => setTimeout(resolve, 5_000)); }
  }
  if (stopping) return;
  const ffmpeg = await ffmpegAvailable();
  await setSetting("ffmpeg_ok", ffmpeg ? "1" : "0");
  if (!ffmpeg) console.error("FFmpeg/ffprobe are missing; montage will fail until installed");
  await recoverStale();
  await cycle();
  const timer = setInterval(cycle, Number(process.env.WORKER_POLL_SECONDS || 20) * 1000);
  timer.unref();
  const shutdown = async () => {
    stopping = true;
    clearInterval(timer);
    console.log(`Worker stopping after ${Math.round((Date.now() - startedAt) / 1000)}s`);
    await closeDb();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch(async (error) => {
  console.error("fatal", safeError(error));
  await closeDb();
  process.exit(1);
});
