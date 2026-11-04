const GRAPH = process.env.META_GRAPH_VERSION || "v26.0";

export class MetaError extends Error {
  constructor(message, { phase = "graph" } = {}) {
    super(message);
    this.name = "MetaError";
    this.phase = phase;
  }
}

function tokenFacebook() {
  return process.env.FB_PAGE_ACCESS_TOKEN || process.env.FB_ACCESS_TOKEN || "";
}
function tokenInstagram() {
  return process.env.IG_ACCESS_TOKEN || process.env.IG_BUSINESS_ACCESS_TOKEN || tokenFacebook();
}
function instagramHost() {
  const configured = (process.env.IG_GRAPH_HOST || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (configured) return configured;
  return (process.env.IG_ACCESS_TOKEN || "").startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
}

async function graphRequest(url, { method = "GET", params = {}, token, phase = "graph", timeout = 30_000 } = {}) {
  const target = new URL(url);
  if (method === "GET") {
    for (const [key, value] of Object.entries({ ...params, access_token: token })) {
      if (value != null) target.searchParams.set(key, String(value));
    }
  }
  const response = await fetch(target, {
    method,
    headers: method === "POST"
      ? { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }
      : { Accept: "application/json" },
    body: method === "POST"
      ? new URLSearchParams(Object.fromEntries(Object.entries({ ...params, access_token: token }).filter(([, value]) => value != null).map(([key, value]) => [key, String(value)])))
      : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body?.error) {
    throw new MetaError(`${phase}: ${String(body?.error?.message || `Graph HTTP ${response.status}`).slice(0, 400)}`, { phase });
  }
  return body;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function newsCaption(item) {
  const title = String(item.title || "").trim();
  const cta = "👍 عجبك المحتوى؟ دير جام وتابع كوروفا باش ما يفوتك حتى جديد.";
  return `${title}\n\n${cta}\n\n#كوروفا #أخبار #كرة_القدم #ريلز`.slice(0, 2100);
}

export async function searchMetaAudio(query) {
  const igId = (process.env.IG_USER_ID || "").trim();
  const token = tokenInstagram();
  if (!igId || !token || !query) return null;
  try {
    const params = { user_id: igId, audio_type: "music", search_query: query.slice(0, 80) };
    const data = await graphRequest(`https://graph.facebook.com/${GRAPH}/ig_audio`, { token, params, phase: "audio_search" });
    const rows = Array.isArray(data?.audio) ? data.audio : (Array.isArray(data?.data) ? data.data : []);
    const hit = rows.find((row) => row?.audio_id);
    return hit ? { audio_id: String(hit.audio_id), title: hit.title || query, display_artist: hit.display_artist || "" } : null;
  } catch {
    return null;
  }
}

export async function publishFacebookReel(caption, publicVideoUrl) {
  const pageId = process.env.FB_PAGE_ID;
  const token = tokenFacebook();
  if (!pageId || !token) throw new MetaError("Facebook credentials are missing", { phase: "config" });
  const base = `https://graph.facebook.com/${GRAPH}`;
  const started = await graphRequest(`${base}/${encodeURIComponent(pageId)}/video_reels`, {
    method: "POST", token, params: { upload_phase: "start" }, phase: "facebook_start",
  });
  const videoId = started.video_id;
  if (!videoId || !started.upload_url) throw new MetaError("facebook_start: video_id missing", { phase: "facebook_start" });
  await graphRequest(started.upload_url, {
    method: "POST", token, params: { file_url: publicVideoUrl }, phase: "facebook_upload", timeout: 120_000,
  });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const state = await graphRequest(`${base}/${encodeURIComponent(videoId)}`, { token, params: { fields: "status" }, phase: "facebook_processing" });
    if (state?.status?.video_status === "ready") break;
    if (state?.status?.video_status === "error") throw new MetaError("facebook_processing failed", { phase: "facebook_processing" });
    await sleep(4000);
  }
  await graphRequest(`${base}/${encodeURIComponent(pageId)}/video_reels`, {
    method: "POST", token, phase: "facebook_finish",
    params: { video_id: videoId, upload_phase: "finish", title: caption.slice(0, 80), description: caption, published: true },
  });
  return { platform: "facebook", externalId: String(videoId), permalink: `https://www.facebook.com/reel/${videoId}` };
}

export async function publishInstagramReel(caption, publicVideoUrl, audio) {
  const userId = process.env.IG_USER_ID;
  const token = tokenInstagram();
  if (!userId || !token) throw new MetaError("Instagram credentials are missing", { phase: "config" });
  const host = instagramHost();
  const base = `https://${host}/${GRAPH}`;
  const params = {
    media_type: "REELS",
    video_url: publicVideoUrl,
    caption: caption.slice(0, 2100),
    share_to_feed: true,
  };
  if (audio?.audio_id) {
    params.audio_configuration = JSON.stringify({
      audio_id: audio.audio_id,
      audio_volume: Number(process.env.IG_AUDIO_VOLUME || 80),
      video_volume: Number(process.env.IG_VIDEO_VOLUME || 35),
    });
  }
  const container = await graphRequest(`${base}/${encodeURIComponent(userId)}/media`, {
    method: "POST", token, phase: "instagram_create", params,
  });
  const containerId = container.id || container.creation_id;
  if (!containerId) throw new MetaError("instagram_create: container missing", { phase: "instagram_create" });
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    const state = await graphRequest(`${base}/${encodeURIComponent(containerId)}`, {
      token, params: { fields: "status_code,status" }, phase: "instagram_processing",
    });
    if (state.status_code === "FINISHED") break;
    if (state.status_code === "ERROR") throw new MetaError(`instagram_processing: ${state.status || "failed"}`, { phase: "instagram_processing" });
    await sleep(5000);
  }
  const published = await graphRequest(`${base}/${encodeURIComponent(userId)}/media_publish`, {
    method: "POST", token, params: { creation_id: containerId }, phase: "instagram_publish",
  });
  const externalId = published.id || published.media_id;
  if (!externalId) throw new MetaError("instagram_publish: media id missing", { phase: "instagram_publish" });
  let permalink = null;
  try {
    const media = await graphRequest(`${base}/${encodeURIComponent(externalId)}`, { token, params: { fields: "permalink" }, phase: "instagram_permalink" });
    permalink = media.permalink || null;
  } catch { /* published anyway */ }
  return { platform: "instagram", externalId: String(externalId), permalink, audio: audio || null };
}
