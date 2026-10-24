import test from "node:test";
import assert from "node:assert/strict";
import { canAttemptPublication, summarizePublications } from "../worker/publishing.mjs";

test("a successful platform is never published again", () => {
  assert.equal(canAttemptPublication({ platform: "facebook", status: "published", attempts: 1 }), false);
  assert.equal(canAttemptPublication({ platform: "instagram", status: "failed", attempts: 1, error: "temporary" }), true);
});

test("uncertain network outcomes and stale processing jobs require review instead of blind duplicate publishing", () => {
  assert.equal(canAttemptPublication({ status: "failed", attempts: 1, error: "UNCERTAIN: timeout after request" }), false);
  assert.equal(canAttemptPublication({ status: "processing", attempts: 1 }), false);
  assert.equal(canAttemptPublication({ status: "failed", attempts: 4, error: "rejected" }), false);
});

test("one successful platform plus one failed platform produces partial, not a new reel", () => {
  const summary = summarizePublications([
    { platform: "facebook", status: "published", attempts: 1 },
    { platform: "instagram", status: "failed", attempts: 1, error: "token expired" },
  ], new Date("2026-10-24T12:00:00Z"));
  assert.equal(summary.status, "partial");
  assert.equal(summary.published.length, 1);
  assert.equal(summary.nextRetry.toISOString(), "2026-10-24T12:15:00.000Z");
});

test("two successful platforms complete the reel and cancel retries", () => {
  const summary = summarizePublications([
    { platform: "facebook", status: "published", attempts: 1 },
    { platform: "instagram", status: "published", attempts: 2 },
  ]);
  assert.equal(summary.status, "published");
  assert.equal(summary.nextRetry, null);
});

test("an uncertain sole failure does not schedule an automatic retry", () => {
  const summary = summarizePublications([
    { platform: "facebook", status: "failed", attempts: 1, error: "UNCERTAIN: unknown" },
    { platform: "instagram", status: "failed", attempts: 1, error: "UNCERTAIN: unknown" },
  ]);
  assert.equal(summary.status, "failed");
  assert.equal(summary.nextRetry, null);
});
