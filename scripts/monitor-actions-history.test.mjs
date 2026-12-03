import test from 'node:test';
import assert from 'node:assert/strict';
import { previousMonitorRun, readActionsRuns } from './monitor-actions-history.mjs';

test('public fallback drops authorization on 403', async () => {
  const attempts = [];
  const result = await readActionsRuns(async (_url, options) => {
    attempts.push(options.headers);
    return options.headers.Authorization ? { status: 403, ok: false } : { status: 200, ok: true };
  }, 'https://api.github.com/example', { Accept: 'application/json', Authorization: 'test' });
  assert.equal(result.status, 200);
  assert.deepEqual(attempts[1], { Accept: 'application/json' });
});

test('403 remains unknown if public metadata also fails', async () => {
  const result = await readActionsRuns(async () => ({status:403,ok:false}), 'https://api.github.com/example', {Authorization:'test'});
  assert.equal(result.status, 403);
});

test('gap uses run creation times, not delayed execution time', () => {
  const runs = [
    { id: 2, created_at:'2026-12-03T15:00:00Z',status:'in_progress' },
    { id: 3, created_at:'2026-12-03T16:00:00Z',status:'completed' },
    { id: 1, created_at:'2026-12-03T09:00:00Z',status:'completed' }
  ];
  const r=previousMonitorRun(runs,'2',Date.parse('2026-12-03T18:00:00Z'));
  assert.equal(r.previous.id,1);
  assert.equal(r.gapHours,6);
});
