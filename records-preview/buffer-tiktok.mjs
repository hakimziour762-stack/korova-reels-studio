import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const ACCOUNT = 'query { account { organizations { id } } }';
const CHANNELS = `query Channels($org: OrganizationId!) {
  channels(input:{organizationId:$org}) { id name service isLocked isDisconnected }
}`;
const POST = `mutation Publish($input: CreatePostInput!) {
  createPost(input:$input) {
    __typename
    ... on PostActionSuccess { post { id status } }
    ... on MutationError { message }
  }
}`;
const API = 'https://api.buffer.com';
const MAX_BYTES = 100 * 1024 * 1024;
const normal = (value) => String(value ?? '').trim().replace(/^@/, '').toLowerCase();
const safeType = (t) => /^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(t || '') ? t : 'unexpected';

export async function submitTikTok({ apiKey, handle, loadVideo, text, request = fetch }) {
  if (!apiKey?.trim() || !/^[a-z0-9_.]{2,32}$/.test(normal(handle))) {
    throw new Error('Missing BUFFER_API_KEY or invalid BUFFER_TIKTOK_HANDLE');
  }
  const headers = { Authorization: `Bearer ${apiKey.trim()}`, Accept: 'application/json' };
  const requestJson = async (requestUrl, options, phase) => {
    let response;
    try { response = await request(requestUrl, { ...options, redirect: 'error' }); }
    catch { throw new Error(`${phase}: no confirmed response; do not retry publication blindly`); }
    if (!response.ok) throw new Error(`${phase}: HTTP ${response.status}; inspect Buffer before replaying`);
    let body;
    try { body = await response.json(); } catch { throw new Error(`${phase}: response was not JSON`); }
    if (!body || typeof body !== 'object' || body.errors?.length) throw new Error(`${phase}: Buffer rejected the request or returned an invalid response`);
    return body;
  };
  const gql = (query, variables, phase) => requestJson(API, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(25_000),
  }, phase);
  const organizations = (await gql(ACCOUNT, {}, 'Buffer account')).data?.account?.organizations;
  if (!Array.isArray(organizations) || !organizations.length || organizations.length > 10) throw new Error('Buffer account: unexpected organization list');
  const matches = [];
  for (const { id: org } of organizations) {
    if (!org || typeof org !== 'string') throw new Error('Buffer account: invalid organization ID');
    const { data } = await gql(CHANNELS, { org }, 'Buffer channel lookup');
    if (!Array.isArray(data?.channels)) throw new Error('Buffer channel lookup: invalid response');
    for (const channel of data.channels) {
      if (normal(channel.service) === 'tiktok' && normal(channel.name) === normal(handle)) matches.push({ ...channel, org });
    }
  }
  const [channel] = matches;
  if (matches.length !== 1 || !channel?.id || channel.isLocked !== false || channel.isDisconnected !== false) {
    throw new Error('Buffer channel: expected one connected, unlocked TikTok account matching BUFFER_TIKTOK_HANDLE');
  }
  const video = await loadVideo();
  if (!(video instanceof Uint8Array) || video.length < 10_000 || video.length > MAX_BYTES) {
    throw new Error('Expected the original MP4 between 10 KB and 100 MiB');
  }
  const b64 = (value) => Buffer.from(value).toString('base64');
  const asset = await requestJson('https://uploads.buffer.com/uploads', {
    method: 'POST', headers: {
      ...headers, 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream',
      'Upload-Length': String(video.length),
      'Upload-Metadata': `filename ${b64('korova-records.mp4')},organizationId ${b64(channel.org)}`,
    }, body: video, signal: AbortSignal.timeout(120_000),
  }, 'Buffer video upload');
  if (!asset.id || asset.type !== 'video' || asset.status !== 'ready') throw new Error('Buffer video upload: asset not ready; no post requested');
  const { data } = await gql(POST, { input: {
    channelId: channel.id, schedulingType: 'automatic', mode: 'shareNow',
    text: [...String(text ?? '').trim()].slice(0, 2000).join(''), assets: [{ video: { id: asset.id } }],
  } }, 'Buffer createPost');
  const result = data?.createPost;
  if (result?.__typename !== 'PostActionSuccess' || !result.post?.id) {
    throw new Error(`Buffer createPost: ${safeType(result?.__typename)}; publication not confirmed`);
  }
  if (['draft', 'error', 'failed'].includes(normal(result.post.status))) {
    throw new Error(`Buffer returned ${safeType(result.post.status)} for post ${result.post.id}; inspect Buffer`);
  }
  return { bufferPostId: result.post.id, bufferStatus: result.post.status, tiktokPublicationVerified: false };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const data = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const videoPath = process.argv[3] ?? 'records-preview/output/korova-preview.mp4';
    if (!['records-preview/output/korova-preview.mp4', 'news-reel.mp4'].includes(videoPath)) throw new Error('Unknown rendered video path');
    const result = await submitTikTok({ apiKey: process.env.BUFFER_API_KEY, handle: process.env.BUFFER_TIKTOK_HANDLE,
      loadVideo: () => readFile(videoPath), text: `${data.title}\n\n${data.caption}` });
    console.log('Buffer accepted the post; TikTok delivery is not verified:', JSON.stringify(result));
    if (process.env.GITHUB_STEP_SUMMARY) {
      const { appendFile } = await import('node:fs/promises');
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `\n- Buffer accepted post \`${result.bufferPostId}\`; check Buffer Sent and TikTok for delivery.\n`);
    }
  } catch (error) { console.error(`TikTok: ${error.message}`); process.exitCode = 1; }
}
