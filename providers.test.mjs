import test from "node:test";
import assert from "node:assert/strict";
import { directMp4, fetchHighlightly, fetchScorebat, parseMatchup, validMatchEvidence } from "../worker/providers.mjs";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

test("only direct HTTPS MP4 assets are accepted; embeds, YouTube and logo assets are not", () => {
  assert.equal(directMp4("https://cdn.example.com/match.mp4?token=abc"), "https://cdn.example.com/match.mp4?token=abc");
  assert.equal(directMp4("https://cdn.example.com/embed/123"), "");
  assert.equal(directMp4("https://youtube.com/watch?v=123"), "");
  assert.equal(directMp4("http://cdn.example.com/match.mp4"), "");
  assert.equal(directMp4("https://cdn.example.com/watermark.mp4"), "");
  assert.equal(directMp4("https://cdn.example.com/match.m3u8"), "");
});

test("match evidence requires two teams, competition and a recent real date", () => {
  const now = Date.parse("2026-10-24T12:00:00Z");
  const valid = { homeTeam: "A", awayTeam: "B", competition: "League", matchAt: "2026-10-24T10:00:00Z" };
  assert.equal(validMatchEvidence(valid, now, 72), true);
  assert.equal(validMatchEvidence({ ...valid, competition: "" }, now, 72), false);
  assert.equal(validMatchEvidence({ ...valid, awayTeam: "A" }, now, 72), false);
  assert.equal(validMatchEvidence({ ...valid, matchAt: "2026-10-20T10:00:00Z" }, now, 72), false);
});

test("ScoreBat matchup parser extracts teams from scores and versus titles", () => {
  assert.deepEqual(parseMatchup("Real Madrid 2 - 1 Barcelona"), { homeTeam: "Real Madrid", awayTeam: "Barcelona" });
  assert.deepEqual(parseMatchup("Arsenal vs Chelsea Highlights"), { homeTeam: "Arsenal", awayTeam: "Chelsea" });
  assert.deepEqual(parseMatchup("Best goals compilation"), { homeTeam: "", awayTeam: "" });
});

test("Highlightly accepts only VERIFIED match clips with complete metadata", async () => {
  process.env.HIGHLIGHTLY_API_KEY = "test-key";
  process.env.MAX_MATCH_AGE_HOURS = "72";
  const now = new Date("2026-10-24T12:00:00Z");
  const item = {
    id: "match-1", type: "VERIFIED", category: "match-highlights", title: "A vs B",
    url: "https://cdn.example.com/match.mp4", date: "2026-10-24T10:00:00Z",
    match: { homeTeam: { name: "Team A" }, awayTeam: { name: "Team B" }, league: { name: "League" }, date: "2026-10-24T10:00:00Z" },
  };
  globalThis.fetch = async () => jsonResponse({ data: [item, { ...item, id: "bad", type: "UNVERIFIED" }, { ...item, id: "embed", url: "https://example.com/embed/1" }, { ...item, id: "4" }, { ...item, id: "5" }] });
  const result = await fetchHighlightly(now);
  assert.equal(result.feed, 5);
  assert.equal(result.candidates.length, 3);
  assert.ok(result.candidates.every((candidate) => candidate.provider === "highlightly" && candidate.videoSourceUrl.endsWith("match.mp4")));
  assert.ok(!result.candidates.some((candidate) => candidate.providerKey === "hl:bad" || candidate.providerKey === "hl:embed"));
});

test("ScoreBat accepts a licensed direct MP4 and skips embed-only items without inventing footage", async () => {
  process.env.SCOREBAT_API_KEY = "test-token";
  process.env.SCOREBAT_FEED_URL = "https://www.scorebat.com/video-api/v3/feed/";
  const now = new Date("2026-10-24T12:00:00Z");
  globalThis.fetch = async () => jsonResponse({ response: [
    { id: "ok", title: "Real Madrid 2 - 1 Barcelona", competition: { name: "La Liga" }, date: "2026-10-24T10:00:00Z", videos: [{ title: "Match Highlights", mp4: "https://cdn.example.com/el-clasico.mp4" }] },
    { id: "embed-only", title: "Arsenal 1 - 0 Chelsea", competition: { name: "Premier League" }, date: "2026-10-24T09:00:00Z", videos: [{ title: "Highlights", embed: "<iframe src='https://www.scorebat.com/embed/1'></iframe>" }] },
  ] });
  const result = await fetchScorebat(now);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].homeTeam, "Real Madrid");
  assert.equal(result.candidates[0].awayTeam, "Barcelona");
  assert.equal(result.rejected, 1);
});
