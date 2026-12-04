import test from 'node:test';
import assert from 'node:assert/strict';
import { submitTikTok } from '../records-preview/buffer-tiktok.mjs';

const tt = { id: 'tt-1', name: '@korova451', service: 'tiktok', isLocked: false, isDisconnected: false };
const success = { __typename: 'PostActionSuccess', post: { id: 'post-1', status: 'pending' } };
function harness({ channels = [tt], asset = { id: 'mp4-1', status: 'ready', type: 'video' }, post = success, timeout = false, bytes = 12000 } = {}) {
  const calls = [];
  const request = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer test-token');
    assert.equal(init.redirect, 'error');
    if (url === 'https://uploads.buffer.com/uploads') {
      calls.push('upload');
      assert.equal(init.headers['Tus-Resumable'], '1.0.0');
      assert.equal(init.headers['Upload-Length'], `${bytes}`);
      assert.match(init.headers['Upload-Metadata'], /organizationId b3JnLTE=/);
      assert.equal(init.body.byteLength, bytes);
      return Response.json(asset, { status: 201 });
    }
    assert.equal(url, 'https://api.buffer.com');
    const { query, variables } = JSON.parse(init.body);
    if (query.includes('account')) { calls.push('account'); return Response.json({ data: { account: { organizations: [{ id: 'org-1' }] } } }); }
    if (query.includes('channels(')) { calls.push('channels'); return Response.json({ data: { channels } }); }
    calls.push('post');
    assert.deepEqual(variables.input, { channelId: 'tt-1', schedulingType: 'automatic', mode: 'shareNow', text: 'وصف', assets: [{ video: { id: 'mp4-1' } }] });
    if (timeout) throw new Error('simulated lost response');
    return Response.json({ data: { createPost: post } });
  };
  return { calls, send: () => submitTikTok({ apiKey: 'test-token', handle: 'korova451', text: 'وصف', loadVideo: async () => new Uint8Array(bytes), request }) };
}
test('sends original video to TikTok only, treats Buffer acceptance as unverified', async () => {
  const { send, calls } = harness({ channels: [{...tt, id:'fb-1', service:'facebook'}, tt] });
  assert.deepEqual(await send(), { bufferPostId: 'post-1', bufferStatus: 'pending', tiktokPublicationVerified: false });
  assert.deepEqual(calls, ['account', 'channels', 'upload', 'post']);
});
for (const [label, channels] of [['wrong service', [{...tt, service:'instagram'}]], ['locked', [{...tt, isLocked:true}]], ['disconnected', [{...tt, isDisconnected:true}]], ['ambiguous', [tt, {...tt,id:'tt-2'}]]]) {
  test(`${label} blocks uploading`, async () => {
    const { send, calls } = harness({ channels });
    await assert.rejects(send, /expected one/);
    assert.deepEqual(calls, ['account', 'channels']);
  });
}
test('unsupported size/missing video stops before upload', async () => {
  const { send, calls } = harness({ bytes: 9000 });
  await assert.rejects(send, /Expected the original MP4/);
  assert.deepEqual(calls, ['account', 'channels']);
});
test('asset must be ready before creating post', async () => {
  const { send, calls } = harness({ asset: { id:'mp4-1',status:'processing',type:'video' } });
  await assert.rejects(send, /asset not ready/);
  assert.deepEqual(calls, ['account', 'channels','upload']);
});
test('does not replay a createPost after a lost response', async () => {
  const { send, calls } = harness({ timeout: true });
  await assert.rejects(send, /no confirmed response/);
  assert.deepEqual(calls, ['account', 'channels','upload','post']);
});
test('does not count a draft or provider rejection as accepted automatic posting', async () => {
  for (const post of [{ ...success, post:{ id:'post-1',status:'draft'} }, { __typename:'InvalidInputError'}]) {
    await assert.rejects(harness({ post }).send, /inspect|not confirmed/);
  }
});
