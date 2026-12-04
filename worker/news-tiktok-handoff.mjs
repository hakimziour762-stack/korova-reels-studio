// TikTok is downstream of a fresh, confirmed Facebook + Instagram publication.
export function newsTikTokReady(result, viaBridge) {
  if (!result || result.deduplicated || result.partial || result.instagram_pending || result.instagramError) return false;
  return [result.facebook, result.instagram].every((platform) => {
    if (!platform || platform.duplicate || platform.pending || platform.skipped || platform.uncertain) return false;
    if (viaBridge) return result.success === true && platform.success === true;
    return Boolean(platform.externalId);
  });
}
