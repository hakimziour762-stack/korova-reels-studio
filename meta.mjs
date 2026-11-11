const GRAPH = process.env.META_GRAPH_VERSION || "v26.0";

export class MetaError extends Error {
  constructor(message, { uncertain = false, phase = "graph" } = {}) {
    super(message);
    this.name = "MetaError";
    this.uncertain = uncertain;
    this.phase = phase;
  }
}

function tokenFacebook() { return process.env.FB_PAGE_ACCESS_TOKEN || process.env.FB_ACCESS_TOKEN || ""; }
function tokenInstagram() { return process.env.IG_ACCESS_TOKEN || process.env.IG_BUSINESS_ACCESS_TOKEN || tokenFacebook(); }
function instagramHost() {
  const configured = (process.env.IG_GRAPH_HOST || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (configured && !["graph.instagram.com", "graph.facebook.com"].includes(configured)) throw new MetaError("IG_GRAPH_HOST must be graph.instagram.com or graph.facebook.com", { phase: "config" });
  return configured || ((process.env.IG_ACCESS_TOKEN || "").startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com");
}

async function graphRequest(url, { method = "GET", params = {}, token, phase = "graph", timeout = 30_000 } = {}) {
  const target = new URL(url);
  if (method === "GET") for (const [key, value] of Object.entries({ ...params, access_token: token })) if (value != null) target.searchParams.set(key, String(value));
  let response;
  try {
    response = await fetch(target, {
      method,
      headers: method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" } : { Accept: "application/json" },
      body: method === "POST" ? new URLSearchParams(Object.fromEntries(Object.entries({ ...params, access_token: token }).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)]))) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    throw new MetaError(`UNCERTAIN: ${phase} network result cannot be confirmed (${error instanceof Error ? error.message : String(error)})`, { uncertain: true, phase });
  }
  let body;
  try { body = await response.json(); } catch { throw new MetaError(`${phase}: Graph HTTP ${response.status} returned non-JSON`, { uncertain: response.status >= 500, phase }); }
  if (!response.ok || body?.error) {
    const message = body?.error?.message || `Graph HTTP ${response.status}`;
    throw new MetaError(`${phase}: ${String(message).slice(0, 500)}`, { uncertain: response.status >= 500, phase });
  }
  return body;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function publishFacebookReel(reel, publicVideoUrl, onCheckpoint = async () => {}) {
  const pageId = process.env.FB_PAGE_ID;
  const token = tokenFacebook();
  if (!pageId || !token) throw new MetaError("Facebook credentials are missing", { phase: "config" });
  const base = `https://graph.facebook.com/${GRAPH}`;
  if (reel.containerId) {
    const existing = await graphRequest(`${base}/${encodeURIComponent(reel.containerId)}`, { token, params: { fields: "permalink_url,status" }, phase: "facebook_recovery" });
    if (existing.permalink_url) return { externalId: reel.containerId, permalink: existing.permalink_url };
  }
  let videoId = reel.containerId;
  if (!videoId) {
    const started = await graphRequest(`${base}/${encodeURIComponent(pageId)}/video_reels`, { method: "POST", token, params: { upload_phase: "start" }, phase: "facebook_start" });
    videoId = started.video_id;
    if (!videoId || !started.upload_url) throw new MetaError("facebook_start: video_id or upload_url missing", { phase: "facebook_start" });
    await onCheckpoint({ containerId: String(videoId) });
    const fbUrl = String(publicVideoUrl || "").replace(/\.mp4(\?|$)/, ".fb.mp4$1");
    await graphRequest(started.upload_url, { method: "POST", token, params: { file_url: fbUrl }, phase: "facebook_upload", timeout: 120_000 });
  }
  const deadline = Date.now() + 90_000;
  let processingReady = false;
  while (Date.now() < deadline) {
    const state = await graphRequest(`${base}/${encodeURIComponent(videoId)}`, { token, params: { fields: "status" }, phase: "facebook_processing" });
    const status = state?.status?.video_status;
    if (status === "ready") { processingReady = true; break; }
    if (status === "error") throw new MetaError("facebook_processing: video processing failed", { phase: "facebook_processing" });
    await sleep(4_000);
  }
  if (!processingReady) throw new MetaError("facebook_processing: video was not ready within 90 seconds", { phase: "facebook_processing" });
  const finished = await graphRequest(`${base}/${encodeURIComponent(pageId)}/video_reels`, {
    method: "POST", token, phase: "facebook_finish",
    params: { video_id: videoId, upload_phase: "finish", title: reel.title.slice(0, 180), description: reel.caption, published: true },
  });
  if (finished.success === false) throw new MetaError("facebook_finish: Graph rejected publication", { phase: "facebook_finish" });
  let permalink = null;
  try { const media = await graphRequest(`${base}/${encodeURIComponent(videoId)}`, { token, params: { fields: "permalink_url" }, phase: "facebook_permalink" }); permalink = media.permalink_url || null; } catch { permalink = `https://www.facebook.com/reel/${videoId}`; }
  return { externalId: String(videoId), permalink };
}

export async function publishInstagramReel(reel, publicVideoUrl, onCheckpoint = async () => {}) {
  const userId = process.env.IG_USER_ID;
  const token = tokenInstagram();
  if (!userId || !token) throw new MetaError("Instagram credentials are missing", { phase: "config" });
  const host = instagramHost();
  const base = `https://${host}/${GRAPH}`;
  let containerId = reel.containerId;
  if (!containerId) {
    const container = await graphRequest(`${base}/${encodeURIComponent(userId)}/media`, {
      method: "POST", token, phase: "instagram_create",
      params: { media_type: "REELS", video_url: publicVideoUrl, caption: reel.caption.slice(0, 2100), share_to_feed: true },
    });
    containerId = container.id || container.creation_id;
    if (!containerId) throw new MetaError("instagram_create: container id missing", { phase: "instagram_create" });
    await onCheckpoint({ containerId: String(containerId) });
  }
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const state = await graphRequest(`${base}/${encodeURIComponent(containerId)}`, { token, params: { fields: "status_code,status" }, phase: "instagram_processing" });
    if (state.status_code === "FINISHED") break;
    if (state.status_code === "ERROR") throw new MetaError(`instagram_processing: ${state.status || "processing failed"}`, { phase: "instagram_processing" });
    if (Date.now() + 5_000 >= deadline) throw new MetaError("instagram_processing: container did not finish within 10 minutes", { phase: "instagram_processing" });
    await sleep(5_000);
  }
  const published = await graphRequest(`${base}/${encodeURIComponent(userId)}/media_publish`, { method: "POST", token, params: { creation_id: containerId }, phase: "instagram_publish" });
  const externalId = published.id || published.media_id;
  if (!externalId) throw new MetaError("instagram_publish: media id missing", { uncertain: true, phase: "instagram_publish" });
  let permalink = null;
  try { const media = await graphRequest(`${base}/${encodeURIComponent(externalId)}`, { token, params: { fields: "permalink" }, phase: "instagram_permalink" }); permalink = media.permalink || null; } catch { /* Publication is already confirmed. */ }
  return { externalId: String(externalId), permalink };
}
