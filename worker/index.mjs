import { ensureSchema, query, setSetting, getSetting, closeDb, safeError, withWorkerLock, recordRun } from "./db.mjs";
import { ffmpegAvailable } from "./ffmpeg.mjs";
import { objectStorageEnabled } from "./storage.mjs";
import { cleanupExpiredMedia, processQueue, publishDue, recoverStale, retryReel, scheduleReady, syncProviders } from "./pipeline.mjs";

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
  return { handled: requests.rowCount };
}

async function cycle() {
  if (running || stopping) return { skipped: true, errors: [] };
  running = true;
  const errors = [];
  const capture = (label) => (error) => {
    const message = safeError(error);
    errors.push(`${label}: ${message}`);
    console.error(label, message);
  };
  try {
    await withWorkerLock(async () => {
      await setSetting("worker_heartbeat", new Date().toISOString());
      await processRequests();
      const lastSync = Date.parse(await getSetting("last_sync_at", "0")) || 0;
      const interval = Number(process.env.SYNC_INTERVAL_MINUTES || 120) * 60_000;
      if (Date.now() - lastSync >= interval) {
        try {
          await recordRun("sync", syncProviders);
          await setSetting("last_sync_at", new Date().toISOString());
        } catch (error) { capture("sync")(error); }
      }
      await processQueue().catch(capture("montage"));
      await scheduleReady().catch(capture("schedule"));
      await publishDue().catch(capture("publish"));
      await cleanupExpiredMedia().catch(capture("retention"));
    });
  } catch (error) {
    capture("cycle")(error);
  } finally {
    running = false;
  }
  return { skipped: false, errors };
}

async function rememberWorkerSetup() {
  const facebookToken = process.env.FB_PAGE_ACCESS_TOKEN || process.env.FB_ACCESS_TOKEN;
  const instagramToken = process.env.IG_ACCESS_TOKEN || process.env.IG_BUSINESS_ACCESS_TOKEN || facebookToken;
  await setSetting("worker_setup", JSON.stringify({
    publicHttps: objectStorageEnabled() ? (process.env.AWS_ENDPOINT_URL_S3 || "").startsWith("https://") : (process.env.PUBLIC_BASE_URL || "").startsWith("https://"),
    rightsConfirmed: process.env.MATCH_REUPLOAD_AUTHORIZED === "1" && Boolean((process.env.MATCH_LICENSE_NOTE || "").trim()),
    facebook: Boolean(process.env.FB_PAGE_ID && facebookToken),
    instagram: Boolean(process.env.IG_USER_ID && instagramToken),
    highlightly: Boolean(process.env.HIGHLIGHTLY_API_KEY || process.env.HIGHLIGHTLY_RAPIDAPI_KEY),
    scorebat: Boolean(process.env.SCOREBAT_API_KEY || process.env.SCOREBAT_TOKEN),
  }));
}

async function main() {
  const once = process.env.WORKER_ONCE === "1";
  console.log(`Korova Reels worker starting; mode=${once ? "one-shot" : "service"}; timezone=${process.env.APP_TIMEZONE || "Africa/Algiers"}; slots=${process.env.REEL_PUBLISH_TIMES || "12:00,20:00"}`);
  let schemaReady = false;
  let schemaAttempts = 0;
  while (!schemaReady && !stopping) {
    try { await ensureSchema(); schemaReady = true; }
    catch (error) {
      schemaAttempts += 1;
      console.error("database not ready", safeError(error));
      if (once && schemaAttempts >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
  }
  if (stopping) return;
  const ffmpeg = await ffmpegAvailable();
  await setSetting("ffmpeg_ok", ffmpeg ? "1" : "0");
  await rememberWorkerSetup();
  if (!ffmpeg) {
    if (once) throw new Error("FFmpeg/ffprobe are missing in the one-shot runner");
    console.error("FFmpeg/ffprobe are missing; montage will fail until installed");
  }
  await recoverStale();

  if (once) {
    const result = await cycle();
    console.log(JSON.stringify({ mode: "one-shot", errors: result.errors, skipped: result.skipped }));
    await closeDb();
    if (result.errors.length) process.exitCode = 1;
    return;
  }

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
