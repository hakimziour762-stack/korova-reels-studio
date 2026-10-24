import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

if (process.env.ALLOW_TEST_DATABASE_RESET !== "1") throw new Error("Set ALLOW_TEST_DATABASE_RESET=1 only for a disposable test database");
if (!process.env.DATABASE_URL || !/test/i.test(new URL(process.env.DATABASE_URL).pathname)) throw new Error("DATABASE_URL must point to a disposable database with 'test' in its name");

Object.assign(process.env, {
  APP_TIMEZONE: "Africa/Algiers",
  REEL_PUBLISH_TIMES: "12:00,20:00",
  PUBLIC_BASE_URL: "https://reels.example.com",
  MATCH_REUPLOAD_AUTHORIZED: "1",
  MATCH_LICENSE_NOTE: "Disposable integration test — no real publishing",
  AUTO_PUBLISH: "1",
  FB_PAGE_ID: "fb-page",
  FB_PAGE_ACCESS_TOKEN: "fb-test-token",
  IG_USER_ID: "ig-user",
  IG_ACCESS_TOKEN: "IG_TEST_TOKEN",
  IG_GRAPH_HOST: "graph.instagram.com",
  META_GRAPH_VERSION: "v26.0",
});

const { ensureSchema, query, closeDb, withWorkerLock } = await import("../worker/db.mjs");
const { publishDue, scheduleReady, syncProviders } = await import("../worker/pipeline.mjs");
const originalFetch = globalThis.fetch;
const report = { checks: [], counters: {}, passed: false };
const check = (name, condition) => { assert.ok(condition, name); report.checks.push(name); };
const json = (body, status = 200) => Response.json(body, { status });

async function insertReel(id, status = "scheduled", scheduledFor = new Date(Date.now() - 60_000)) {
  await query(
    `INSERT INTO reels(id,provider,provider_key,source_url,video_source_url,rendered_url,title,caption,home_team,away_team,competition,match_at,status,rights_confirmed,license_note,scheduled_for)
     VALUES($1,'integration',$2,'https://example.com/match','https://cdn.example.com/match.mp4',$3,$4,'Caption','Team A','Team B','Test League',now()-interval '2 hours',$5,true,$6,$7)`,
    [id, `key:${id}`, `/api/media/${id}.mp4`, `Reel ${id}`, status, "test license", scheduledFor],
  );
}

let fbStart = 0;
let igCreate = 0;
let igPublish = 0;
const igAttempts = new Map();

function installMetaMock() {
  globalThis.fetch = async (value, options = {}) => {
    const url = new URL(value);
    const method = options.method || "GET";
    const body = method === "POST" ? new URLSearchParams(options.body) : new URLSearchParams();
    if (url.hostname === "upload.meta.test") return json({ success: true });
    if (url.hostname === "graph.facebook.com") {
      if (method === "POST" && url.pathname.endsWith("/fb-page/video_reels")) {
        if (body.get("upload_phase") === "start") {
          fbStart += 1;
          return json({ video_id: `fb-video-${fbStart}`, upload_url: `https://upload.meta.test/upload/${fbStart}` });
        }
        if (body.get("upload_phase") === "finish") return json({ success: true });
      }
      const statusMatch = url.pathname.match(/\/(fb-video-\d+)$/);
      if (statusMatch && method === "GET") {
        if (url.searchParams.get("fields") === "status") return json({ status: { video_status: "ready" } });
        if (url.searchParams.get("fields") === "permalink_url") return json({ permalink_url: `https://facebook.com/reel/${statusMatch[1]}` });
      }
    }
    if (url.hostname === "graph.instagram.com") {
      if (method === "POST" && url.pathname.endsWith("/ig-user/media")) {
        igCreate += 1;
        return json({ id: `ig-container-${igCreate}` });
      }
      if (method === "GET" && /\/ig-container-\d+$/.test(url.pathname)) return json({ status_code: "FINISHED" });
      if (method === "POST" && url.pathname.endsWith("/ig-user/media_publish")) {
        igPublish += 1;
        const container = body.get("creation_id");
        const attempt = (igAttempts.get(container) || 0) + 1;
        igAttempts.set(container, attempt);
        if (container === "ig-container-2" && attempt === 1) return json({ error: { message: "temporary Instagram rejection" } }, 400);
        return json({ id: `ig-media-${container}` });
      }
      if (method === "GET" && /\/ig-media-ig-container-\d+$/.test(url.pathname)) return json({ permalink: "https://instagram.com/reel/test" });
    }
    throw new Error(`Unexpected mocked request: ${method} ${url.hostname}${url.pathname}`);
  };
}

try {
  await ensureSchema();
  await query("TRUNCATE publications,reels,job_runs,job_requests,app_settings CASCADE");
  check("schema migrates successfully on PostgreSQL", (await query("SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema='public' AND table_name=ANY($1)", [["reels", "publications", "job_runs", "job_requests", "app_settings"]])).rows[0].count === 5);

  for (const id of ["ready-a", "ready-b", "ready-c"]) await insertReel(id, "ready", null);
  const scheduled = await scheduleReady();
  check("scheduler assigns all ready reels without exceeding two per local day", scheduled.scheduled === 3);
  const slotRows = await query("SELECT id,scheduled_for FROM reels WHERE id LIKE 'ready-%' ORDER BY id");
  const perDay = {};
  for (const row of slotRows.rows) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Algiers", year: "numeric", month: "2-digit", day: "2-digit" }).format(row.scheduled_for);
    perDay[day] = (perDay[day] || 0) + 1;
  }
  check("each scheduled local day contains at most two reels", Object.values(perDay).every((count) => count <= 2));
  await query("DELETE FROM reels WHERE id LIKE 'ready-%'");

  installMetaMock();
  await insertReel("reel-a");
  const first = await publishDue();
  check("first reel publishes to both platforms", first.status === "published");
  check("first reel persists two successful publication rows", (await query("SELECT count(*)::int AS count FROM publications WHERE reel_id='reel-a' AND status='published'")).rows[0].count === 2);

  await insertReel("reel-b");
  const partial = await publishDue();
  check("second reel becomes partial when only Instagram fails", partial.status === "partial");
  const fbBeforeRetry = fbStart;
  const igCreateBeforeRetry = igCreate;
  await query("UPDATE reels SET scheduled_for=now()-interval '1 minute' WHERE id='reel-b'");
  const recovered = await publishDue();
  check("retry completes the same reel", recovered.status === "published");
  check("successful Facebook is not published again", fbStart === fbBeforeRetry);
  check("Instagram retry reuses its saved container", igCreate === igCreateBeforeRetry);
  check("both platforms are published after the targeted retry", (await query("SELECT count(*)::int AS count FROM publications WHERE reel_id='reel-b' AND status='published'")).rows[0].count === 2);

  await insertReel("reel-c");
  const capped = await publishDue();
  check("third distinct reel is blocked by the two-per-day cap", capped.attempted === false && capped.capReached === true);
  check("daily cap does not emit another Facebook start", fbStart === fbBeforeRetry);

  process.env.MATCH_PROVIDERS = "highlightly";
  process.env.HIGHLIGHTLY_API_KEY = "highlightly-test";
  const providerItems = Array.from({ length: 5 }, (_, index) => ({
    id: `provider-${index}`, type: "VERIFIED", category: "match-highlights", title: "Team A vs Team B",
    url: `https://cdn.example.com/match-${index}.mp4`, date: new Date(Date.now() - 3_600_000).toISOString(),
    match: { homeTeam: { name: "Team A" }, awayTeam: { name: "Team B" }, league: { name: "Test League" }, date: new Date(Date.now() - 3_600_000).toISOString() },
  }));
  globalThis.fetch = async () => json({ data: providerItems });
  const synced = await syncProviders();
  check("licensed provider sync inserts verified direct match clips", synced.added === 5);
  const countAfterSync = (await query("SELECT count(*)::int AS count FROM reels WHERE provider='highlightly'")).rows[0].count;
  const duplicateSync = await syncProviders();
  check("second sync cannot duplicate provider keys", duplicateSync.added === 0 && (await query("SELECT count(*)::int AS count FROM reels WHERE provider='highlightly'")).rows[0].count === countAfterSync);

  await withWorkerLock(async () => {
    const nested = await withWorkerLock(async () => ({ ran: true }));
    check("advisory lock prevents a second worker cycle", nested.skipped === true);
  });

  report.counters = { fbStart, igCreate, igPublish };
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.stack : String(error);
  throw error;
} finally {
  globalThis.fetch = originalFetch;
  await query("TRUNCATE publications,reels,job_runs,job_requests,app_settings CASCADE").catch(() => {});
  await closeDb();
  await writeFile(new URL("../تقرير-اختبار-قاعدة-البيانات.json", import.meta.url), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
