export function canAttemptPublication(publication) {
  if (!publication || publication.status === "published" || publication.status === "processing") return false;
  if (Number(publication.attempts || 0) >= 4) return false;
  if (String(publication.error || "").startsWith("UNCERTAIN:")) return false;
  return true;
}

export function summarizePublications(rows, now = new Date()) {
  const published = rows.filter((row) => row.status === "published");
  const retryable = rows.some((row) => row.status === "failed" && Number(row.attempts) < 4 && !String(row.error || "").startsWith("UNCERTAIN:"));
  const errors = rows.filter((row) => row.error).map((row) => `${row.platform}: ${row.error}`).join(" | ");
  return {
    published,
    retryable,
    errors,
    nextRetry: retryable ? new Date(+now + 15 * 60_000) : null,
    status: published.length === 2 ? "published" : published.length === 1 ? "partial" : retryable ? "scheduled" : "failed",
  };
}
