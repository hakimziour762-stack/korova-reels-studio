import test from "node:test";
import assert from "node:assert/strict";
import { publishInstagramReel } from "../worker/meta.mjs";

const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };
test.afterEach(() => { globalThis.fetch = originalFetch; process.env = { ...originalEnv }; });

test("Instagram retry reuses the saved container instead of creating a duplicate", async () => {
  process.env.IG_USER_ID = "17841400000000000";
  process.env.IG_ACCESS_TOKEN = "IGA-test-token";
  process.env.IG_GRAPH_HOST = "graph.instagram.com";
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = new URL(url);
    calls.push({ url: target, method: options.method || "GET" });
    if (target.pathname.endsWith("/container-123") && (!options.method || options.method === "GET")) {
      if (target.searchParams.get("fields") === "status_code,status") return Response.json({ status_code: "FINISHED" });
    }
    if (target.pathname.endsWith("/media_publish")) return Response.json({ id: "media-456" });
    if (target.pathname.endsWith("/media-456")) return Response.json({ permalink: "https://instagram.com/reel/abc" });
    throw new Error(`Unexpected Graph call: ${options.method || "GET"} ${target.pathname}`);
  };
  const result = await publishInstagramReel({ title: "Match", caption: "Caption", containerId: "container-123" }, "https://reels.example.com/api/media/test.mp4");
  assert.equal(result.externalId, "media-456");
  assert.equal(result.permalink, "https://instagram.com/reel/abc");
  assert.equal(calls.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/media")).length, 0);
  assert.equal(calls.filter((call) => call.method === "POST" && call.url.pathname.endsWith("/media_publish")).length, 1);
});
