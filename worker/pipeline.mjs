import { rm } from "node:fs/promises";
import { query, recordRun, safeError, getSetting } from "./db.mjs";
import { fetchLicensedCandidates } from "./providers.mjs";
import { downloadVideo, montage } from "./ffmpeg.mjs";
import { publishFacebookReel, publishInstagramReel } from "./meta.mjs";
import { candidateSlots, localDayBounds } from "./time.mjs";
import { canAttemptPublication, summarizePublications } from "./publishing.mjs";
import { deleteRenderedMedia, objectStorageEnabled, storeRenderedMedia } from "./storage.mjs";

const ACTIVE_STATUSES = ["queued", "processing", "ready", "scheduled", "publishing", "partial"];

function licensed() {
  return process.env.MATCH_REUPLOAD_AUTHORIZED === "1" && Boolean((process.env.MATCH_LICENSE_NOTE || "").trim());
}

export function publicMediaUrl(pathname) {
  const value = String(pathname || "").trim();
  if (value.startsWith("https://")) {
    const remote = new URL(value);
    if (remote.username || remote.password) throw new Error("Rendered media URL must not contain credentials");
    return remote.toString();
  }
  if (!value.startsWith("/api/media/")) throw new Error("Rendered media URL must be HTTPS or /api/media/...");
  const base = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
  if (!base.startsWith("https://")) throw new Error("PUBLIC_BASE_URL must be public HTTPS so Meta can fetch the video");
  return new URL(value, `${base}/`).toString();
}

export async function syncProviders() {
  if (!licensed()) return { blocked: true, reason: "Set MATCH_REUPLOAD_AUTHORIZED=1 and MATCH_LICENSE_NOTE only for footage whose license permits editing and re-upload.", added: 0 };
  const { candidates, reports } = await fetchLicensedCandidates();
  const active = await query("SELECT count(*)::int AS count FROM reels WHERE status = ANY($1)", [ACTIVE_STATUSES]);
  const capacity = Math.max(0, Number(process.env.QUEUE_TARGET || 6) - active.rows[0].count);
  let added = 0;
  let duplicates = 0;
  for (const candidate of candidates) {
    if (added >= capacity) break;
    const id = crypto.randomUUID();
    const inserted = await query(
      `INSERT INTO reels(id, provider, provider_key, source_url, video_source_url, title, caption, home_team, away_team, competition, match_at, status, rights_confirmed, license_note)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'queued',true,$12)
       ON CONFLICT(provider, provider_key) DO NOTHING RETURNING id`,
      [id, candidate.provider, candidate.providerKey, candidate.sourceUrl, candidate.videoSourceUrl, candidate.title, candidate.caption, candidate.homeTeam, candidate.awayTeam, candidate.competition, candidate.matchAt, process.env.MATCH_LICENSE_NOTE.trim()],
    );
    if (inserted.rowCount) added += 1; else duplicates += 1;
  }
  return { added, duplicates, capacity, candidates: candidates.length, reports };
}

async function ensurePublications(reelId) {
  for (const platform of ["facebook", "instagram"]) {
    await query("INSERT INTO publications(id, reel_id, platform) VALUES($1,$2,$3) ON CONFLICT(reel_id, platform) DO NOTHING", [crypto.randomUUID(), reelId, platform]);
  }
}

export async function processQueue() {
  const claimed = await query(
    `UPDATE reels SET status='processing', attempts=attempts+1, error=NULL, updated_at=now()
     WHERE id=(SELECT id FROM reels WHERE status='queued' AND attempts<4 AND rights_confirmed=true ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING *`,
  );
  const reel = claimed.rows[0];
  if (!reel) return { processed: false };
  return recordRun("montage", async () => {
    let source;
    try {
      source = await downloadVideo(reel.video_source_url, reel.id);
      const duplicate = await query("SELECT id FROM reels WHERE content_hash=$1 AND id<>$2 LIMIT 1", [source.contentHash, reel.id]);
      if (duplicate.rowCount) throw new Error(`Duplicate video content; already used by reel ${duplicate.rows[0].id}`);
      const rendered = await montage(reel, source.path);
      const stored = await storeRenderedMedia(reel.id, rendered);
      await query(
        `UPDATE reels SET status='ready', rendered_url=$2, thumbnail_url=$3, duration_seconds=$4, width=$5, height=$6, content_hash=$7, error=NULL, updated_at=now() WHERE id=$1`,
        [reel.id, stored.renderedUrl, stored.thumbnailUrl, stored.durationSeconds, stored.width, stored.height, source.contentHash],
      );
      await ensurePublications(reel.id);
      const scheduled = await scheduleReady();
      return { processed: true, reelId: reel.id, duration: rendered.durationSeconds, bytes: rendered.bytes, scheduled };
    } catch (error) {
      const message = safeError(error);
      await query("UPDATE reels SET status='failed', error=$2, updated_at=now() WHERE id=$1", [reel.id, message]);
      return { processed: true, outcome: "failed", reelId: reel.id, error: message };
    } finally {
      if (source?.path) await rm(source.path, { force: true }).catch(() => {});
      if (source?.path) {
        await rm(source.path.replace(/\.source$/, ".title.txt"), { force: true }).catch(() => {});
        await rm(source.path.replace(/\.source$/, ".meta.txt"), { force: true }).catch(() => {});
      }
    }
  });
}

export async function scheduleReady(now = new Date()) {
  const slots = candidateSlots(now, { days: 14 });
  if (!slots.length) return { scheduled: 0 };
  const existing = await query("SELECT scheduled_for FROM reels WHERE scheduled_for IS NOT NULL AND scheduled_for>$1 AND status=ANY($2)", [now, ["ready", "scheduled", "publishing", "partial"]]);
  const counts = new Map();
  for (const row of existing.rows) {
    const key = new Date(row.scheduled_for).toISOString();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const ready = await query("SELECT id FROM reels WHERE status='ready' AND scheduled_for IS NULL AND rendered_url IS NOT NULL ORDER BY created_at LIMIT 20");
  let scheduled = 0;
  for (const reel of ready.rows) {
    const slot = slots.find((value) => (counts.get(value.toISOString()) || 0) < 1);
    if (!slot) break;
    await query("UPDATE reels SET status='scheduled', scheduled_for=$2, updated_at=now() WHERE id=$1 AND status='ready'", [reel.id, slot]);
    counts.set(slot.toISOString(), 1);
    scheduled += 1;
  }
  return { scheduled };
}

async function dailyPublishedIds(now) {
  const timezone = process.env.APP_TIMEZONE || "Africa/Algiers";
  const { start, end } = localDayBounds(now, timezone);
  const result = await query("SELECT DISTINCT reel_id FROM publications WHERE status='published' AND published_at>=$1 AND published_at<$2", [start, end]);
  return result.rows.map((row) => row.reel_id);
}

export async function publishDue() {
  if (process.env.AUTO_PUBLISH === "0") return { attempted: false, paused: true, reason: "AUTO_PUBLISH=0" };
  if (await getSetting("publishing_paused", "0") === "1") return { attempted: false, paused: true };
  if (!licensed()) return { attempted: false, blocked: true, reason: "Re-upload rights are not confirmed" };
  if (!objectStorageEnabled() && !(process.env.PUBLIC_BASE_URL || "").startsWith("https://")) return { attempted: false, blocked: true, reason: "PUBLIC_BASE_URL must use HTTPS for local media" };
  const now = new Date();
  const publishedIds = await dailyPublishedIds(now);
  const values = [now];
  let completionOnly = "";
  if (publishedIds.length >= 2) {
    values.push(publishedIds);
    completionOnly = "AND id=ANY($2) AND status='partial'";
  }
  const claimed = await query(
    `UPDATE reels SET status='publishing', updated_at=now()
     WHERE id=(SELECT id FROM reels WHERE status IN('scheduled','partial') AND scheduled_for IS NOT NULL AND scheduled_for<=$1 AND rendered_url IS NOT NULL AND rights_confirmed=true ${completionOnly} ORDER BY scheduled_for FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING *`, values,
  );
  const reel = claimed.rows[0];
  if (!reel) return { attempted: false, dailyPublished: publishedIds.length, capReached: publishedIds.length >= 2 };
  await ensurePublications(reel.id);
  return recordRun("publish", async () => {
    const mediaUrl = publicMediaUrl(reel.rendered_url);
    for (const platform of ["facebook", "instagram"]) {
      const current = await query("SELECT * FROM publications WHERE reel_id=$1 AND platform=$2", [reel.id, platform]);
      const publication = current.rows[0];
      if (!canAttemptPublication(publication)) continue;
      await query("UPDATE publications SET status='processing', attempts=attempts+1, error=NULL, updated_at=now() WHERE id=$1", [publication.id]);
      const checkpoint = async ({ containerId }) => {
        await query("UPDATE publications SET container_id=COALESCE(container_id,$2), updated_at=now() WHERE id=$1", [publication.id, containerId]);
      };
      try {
        const input = { title: reel.title, caption: reel.caption, containerId: publication.container_id };
        const result = platform === "facebook" ? await publishFacebookReel(input, mediaUrl, checkpoint) : await publishInstagramReel(input, mediaUrl, checkpoint);
        await query("UPDATE publications SET status='published', external_id=$2, permalink=$3, error=NULL, published_at=now(), updated_at=now() WHERE id=$1", [publication.id, result.externalId, result.permalink]);
      } catch (error) {
        await query("UPDATE publications SET status='failed', error=$2, updated_at=now() WHERE id=$1", [publication.id, safeError(error)]);
      }
    }
    const final = await query("SELECT platform,status,error,attempts FROM publications WHERE reel_id=$1", [reel.id]);
    const { published, errors, nextRetry, status } = summarizePublications(final.rows);
    await query("UPDATE reels SET status=$2, scheduled_for=$3, error=$4, updated_at=now() WHERE id=$1", [reel.id, status, published.length === 2 ? reel.scheduled_for : nextRetry, errors || null]);
    return { attempted: true, outcome: status === "partial" ? "partial" : status === "failed" ? "failed" : "success", reelId: reel.id, status, published: published.map((row) => row.platform), errors: errors || null, retryAt: nextRetry };
  });
}

export async function retryReel(reelId) {
  const found = await query("SELECT * FROM reels WHERE id=$1", [reelId]);
  const reel = found.rows[0];
  if (!reel) throw new Error("Reel not found");
  await query("UPDATE publications SET status='pending', attempts=0, error=NULL, updated_at=now() WHERE reel_id=$1 AND status<>'published'", [reelId]);
  if (reel.rendered_url) {
    await ensurePublications(reelId);
    await query("UPDATE reels SET status='scheduled', scheduled_for=now(), attempts=0, error=NULL, updated_at=now() WHERE id=$1", [reelId]);
    return { reelId, mode: "publish_retry", note: "Already-published platforms remain untouched" };
  }
  await query("UPDATE reels SET status='queued', scheduled_for=NULL, attempts=0, error=NULL, updated_at=now() WHERE id=$1", [reelId]);
  return { reelId, mode: "montage_retry" };
}

export async function cleanupExpiredMedia(now = new Date()) {
  if (!objectStorageEnabled()) return { skipped: true, reason: "local media driver" };
  const days = Number(process.env.MEDIA_RETENTION_DAYS || 30);
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error("MEDIA_RETENTION_DAYS must be an integer between 1 and 3650");
  const cutoff = new Date(+now - days * 86_400_000);
  const candidates = await query(
    "SELECT id FROM reels WHERE status='published' AND rendered_url LIKE 'https://%' AND updated_at<$1 ORDER BY updated_at LIMIT 10",
    [cutoff],
  );
  let cleaned = 0;
  for (const reel of candidates.rows) {
    await deleteRenderedMedia(reel.id);
    await query("UPDATE reels SET rendered_url=NULL, thumbnail_url=NULL, updated_at=now() WHERE id=$1 AND status='published'", [reel.id]);
    cleaned += 1;
  }
  return { skipped: false, cleaned, retentionDays: days };
}

export async function recoverStale() {
  const montage = await query("UPDATE reels SET status='queued', error='Worker restarted; montage queued again', updated_at=now() WHERE status='processing' AND updated_at<now()-interval '30 minutes' RETURNING id");
  const publicationsResult = await query("UPDATE publications SET status='failed', error='UNCERTAIN: worker restarted during publishing; review before retry', updated_at=now() WHERE status='processing' AND updated_at<now()-interval '20 minutes' RETURNING id");
  const reelsResult = await query("UPDATE reels SET status='scheduled', scheduled_for=now(), updated_at=now() WHERE status='publishing' AND updated_at<now()-interval '20 minutes' RETURNING id");
  await query("UPDATE job_requests SET status='failed', finished_at=now(), result=jsonb_build_object('error','worker restarted') WHERE status='running' AND created_at<now()-interval '30 minutes'");
  return { montage: montage.rowCount, publications: publicationsResult.rowCount, reels: reelsResult.rowCount };
}
