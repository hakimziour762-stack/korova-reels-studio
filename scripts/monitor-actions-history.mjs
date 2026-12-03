// Public GitHub Actions metadata can still be available when a token is restricted.
export async function readActionsRuns(fetchJson, url, headers) {
  const result = await fetchJson(url, { headers, retries: 0 });
  if (![401, 403].includes(result.status) || !headers.Authorization) return result;
  const { Authorization: _token, ...publicHeaders } = headers;
  const publicResult = await fetchJson(url, { headers: publicHeaders, retries: 0 });
  return publicResult.ok ? publicResult : result;
}

export function previousMonitorRun(runs, currentId, now = Date.now()) {
  const id = String(currentId || '').trim();
  const current = id ? runs.find(r => String(r.id) === id) : null;
  const timestamp = Date.parse(current?.created_at || '');
  const reference = Number.isFinite(timestamp) ? timestamp : now;
  const previous = runs.filter(r => String(r.id) !== id && r.status === 'completed' &&
    Number.isFinite(Date.parse(r.created_at)) && Date.parse(r.created_at) <= reference)
    .sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  return { previous, gapHours: previous ? (reference - Date.parse(previous.created_at)) / 3600000 : null };
}
