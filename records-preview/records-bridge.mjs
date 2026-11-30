// Independent KOROVA records bridge. No Meta tokens are stored here.
// No automatic retry: a partial/uncertain response needs inspection.
// فحص الإعداد فقط (dry_run) — لا فيديو ولا نشر. كيستعمل قبل القفل اليومي
// باش الإعداد الناقص ما يحرقش القفل (يمكن إعادة المحاولة بعد التصليح).
export async function preflightRecords() {
  const base = String(process.env.REELS_WORKER_URL || '').trim();
  const key = String(process.env.REELS_WORKER_KEY || '').trim();
  if (!base || !key) throw new Error('Missing REELS_WORKER_URL or REELS_WORKER_KEY');
  const target = new URL(base);
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('Worker URL must be credential-free HTTPS');
  }
  target.searchParams.set('type', 'reel_bridge_publish');
  const response = await fetch(target, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Korova-Admin-Key': key },
    body: JSON.stringify({ dry_run: true }),
    signal: AbortSignal.timeout(30000),
  });
  return await response.json().catch(() => ({ success: false, error: 'preflight: bad JSON response ' + response.status }));
}

export async function publishRecords({ id, videoUrl, title, caption, sourceUrl, rightsNote }) {
  const base = String(process.env.REELS_WORKER_URL || '').trim();
  const key = String(process.env.REELS_WORKER_KEY || '').trim();
  if (!base || !key) throw new Error('Missing REELS_WORKER_URL or REELS_WORKER_KEY');
  const rightsFlag = String(process.env.RECORDS_RIGHTS_CONFIRMED || '').trim().toLowerCase();
  if (!['1', 'true', 'yes'].includes(rightsFlag) || !String(rightsNote || '').trim()) {
    throw new Error('Publication blocked: rights confirmation and note required');
  }
  const target = new URL(base);
  if (target.protocol !== 'https:' || target.username || target.password) {
    throw new Error('Worker URL must be credential-free HTTPS');
  }
  const video = new URL(videoUrl);
  if (video.protocol !== 'https:' || video.username || video.password) {
    throw new Error('Video URL must be credential-free HTTPS');
  }
  if (!id || !title) throw new Error('Stable ID and title required');
  target.searchParams.set('type', 'reel_bridge_publish');
  let response;
  try {
    response = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Korova-Admin-Key': key },
      body: JSON.stringify({
        rights_confirmed: true,
        rights_note: String(rightsNote).slice(0, 300),
        video_url: video.toString(),
        title: String(title).slice(0, 220),
        caption: String(caption || '').slice(0, 4000),
        external_id: String(id).slice(0, 120),
        kind: 'records',
        source_provider: 'github',
        has_audio: true,
        audio_query: '',
        ig_audio: false,
        ig_audio_enabled: false,
        source_url: String(sourceUrl || videoUrl).slice(0, 500),
      }),
      signal: AbortSignal.timeout(180000),
    });
  } catch (e) {
    throw new Error(`UNCERTAIN: request may have been received; inspect both platforms before retrying: ${e.name}`);
  }
  const body = await response.json().catch(() => ({}));
  if (body.success === true && body.facebook?.success && body.instagram?.success) return body;
  const info = {
    status: response.status,
    partial: !!body.partial,
    facebook: body.facebook || null,
    instagram: body.instagram || null,
    error: body.error || null,
  };
  throw new Error('PUBLISH_NOT_CONFIRMED: ' + JSON.stringify(info).slice(0, 1000));
}
