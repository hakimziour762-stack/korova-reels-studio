export async function requestWorkerDispatch() {
  const token = process.env.GITHUB_ACTIONS_TOKEN || "";
  const repository = process.env.GITHUB_REPOSITORY || "";
  const ref = process.env.GITHUB_WORKFLOW_REF || "main";
  if (!token || !repository) return { attempted: false, dispatched: false };
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository) || !/^[a-zA-Z0-9._/-]{1,100}$/.test(ref)) {
    return { attempted: true, dispatched: false, error: "Invalid GitHub repository or ref" };
  }
  try {
    const response = await fetch(`https://api.github.com/repos/${repository}/actions/workflows/reels-worker.yml/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "korova-reels-studio",
      },
      body: JSON.stringify({ ref }),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 204) return { attempted: true, dispatched: true };
    await response.body?.cancel().catch(() => undefined);
    return { attempted: true, dispatched: false, error: `GitHub dispatch HTTP ${response.status}` };
  } catch {
    return { attempted: true, dispatched: false, error: "GitHub dispatch unavailable" };
  }
}
