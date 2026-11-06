export async function publishViaCloudflare(item, videoUrl, caption) {
  const base = String(process.env.REELS_WORKER_URL || "").trim();
  const key = String(process.env.REELS_WORKER_KEY || "").trim();
  if (!base || !key) throw new Error("REELS_WORKER_URL and REELS_WORKER_KEY are required");
  const target = new URL(base);
  if (target.protocol !== "https:" || target.username || target.password) {
    throw new Error("REELS_WORKER_URL must be credential-free HTTPS");
  }
  target.searchParams.set("type", "reel_bridge_publish");
  const response = await fetch(target, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Korova-Admin-Key": key,
    },
    body: JSON.stringify({
      rights_confirmed: true,
      rights_note: "ريل أخبار كوروفا أصلي: تيتراج عربي على صور الخبر. إنتاج كوروفا.",
      video_url: videoUrl,
      title: String(item.title || "كوروفا").slice(0, 220),
      caption: String(caption || "").slice(0, 4000),
      external_id: String(item.id || "").slice(0, 120),
      kind: "news",
      source_url: String(item.link || videoUrl).slice(0, 500),
    }),
    signal: AbortSignal.timeout(180_000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.success === false) {
    throw new Error(`cloudflare_bridge: ${String(body.error || `HTTP ${response.status}`).slice(0, 400)}`);
  }
  return body;
}
