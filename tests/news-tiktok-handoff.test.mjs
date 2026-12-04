import test from 'node:test';
import assert from 'node:assert/strict';
import { newsTikTokReady } from '../worker/news-tiktok-handoff.mjs';

const confirmed = { success: true, partial: false, facebook: { success: true }, instagram: { success: true } };
test('only fresh bridge-confirmed Meta success gets a TikTok handoff', () => {
  assert.equal(newsTikTokReady(confirmed, true), true);
  for (const patch of [
    { success: false }, { partial: true }, { deduplicated: true }, { instagram_pending: true }, { instagram: null },
    { instagram: { success: true, pending: true } }, { instagram: { success: true, skipped: true } },
    { facebook: { success: true, duplicate: true } }, { instagram: { success: true, uncertain: true } },
  ]) assert.equal(newsTikTokReady({ ...confirmed, ...patch }, true), false);
});
test('direct Graph fallback requires returned IDs for both platforms', () => {
  const graph = { facebook: { externalId: '111' }, instagram: { externalId: '222' } };
  assert.equal(newsTikTokReady(graph, false), true);
  assert.equal(newsTikTokReady({ ...graph, instagram: {} }, false), false);
  assert.equal(newsTikTokReady({ ...graph, instagramError: 'failed' }, false), false);
});
