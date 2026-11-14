#!/usr/bin/env node
/**
 * إصلاح روابط بلوجر الوصفية — كل المقالات.
 * الوصفي يُترك (الاستثناء). blog-post و 1-3-a و 51.html و 2019_xxx يُعاد نشرها بسlug لاتيني ثم يُحذف القديم.
 * الساعي وحدو: 8 كل ساعة. ما تديرش Run زيادة. 429 → وقف.
 */
import { needsPermalinkFix, slugFromTitle, fileFromUrl, permalinkKind } from "./korova-slug.mjs";

const args = new Set(process.argv.slice(2));
const APPLY = args.has("--apply");
const BLOG_ID = String(process.env.NEWS_BLOG_ID || "").trim() || "5853455550669758392";
const MAX = Math.min(8, Math.max(1, Number(process.env.MAX_FIX || 8)));
const SITE = "https://korovasa.blogspot.com/";

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
function secret(k) {
  return String(process.env[k] || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .replace(/\r/g, "")
    .trim();
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function token() {
  const id = secret("GOOGLE_CLIENT_ID");
  const secretVal = secret("GOOGLE_CLIENT_SECRET");
  const refresh = secret("GOOGLE_REFRESH_TOKEN");
  if (!id || !secretVal || !refresh) fail("ناقص أسرار Google");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secretVal,
      refresh_token: refresh,
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) fail("OAuth فشل " + r.status + " (" + (j.error || "") + ")");
  return j.access_token;
}

function api(tok, path, init = {}) {
  return fetch("https://www.googleapis.com/blogger/v3/blogs/" + encodeURIComponent(BLOG_ID) + path, {
    ...init,
    headers: {
      Authorization: "Bearer " + tok,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function listAllPublic() {
  const out = [];
  let url = SITE + "feeds/posts/default?alt=json&max-results=50";
  for (let n = 0; n < 80 && url; n++) {
    const r = await fetch(url, { headers: { "User-Agent": "KorovaSite/1.0" } });
    if (!r.ok) throw new Error("feed HTTP " + r.status);
    const data = await r.json();
    const feed = data.feed || {};
    for (const e of feed.entry || []) {
      let link = "";
      for (const L of e.link || []) if (L.rel === "alternate") link = L.href || "";
      const idRaw = String((e.id && e.id.$t) || "");
      const m = idRaw.match(/post-(\d+)/);
      out.push({
        id: m ? m[1] : "",
        title: String((e.title && e.title.$t) || ""),
        url: link,
        published: String((e.published && e.published.$t) || ""),
        labels: (e.category || []).map((c) => c.term).filter(Boolean),
        kind: permalinkKind(link),
      });
    }
    url = "";
    for (const L of feed.link || []) if (L.rel === "next") url = L.href;
  }
  return out;
}

function uniqueSlug(base, taken) {
  let s = base;
  let i = 2;
  while (taken.has(s)) {
    s = base.slice(0, 60) + "-" + i;
    i++;
  }
  taken.add(s);
  return s;
}

async function recreate(tok, post, slug) {
  const got = await api(tok, "/posts/" + encodeURIComponent(post.id));
  if (!got.ok) throw new Error("قراءة HTTP " + got.status);
  const full = await got.json();
  const insert = await api(tok, "/posts?isDraft=true", {
    method: "POST",
    body: JSON.stringify({
      kind: "blogger#post",
      title: slug,
      content: full.content || "",
      labels: full.labels || post.labels || [],
      published: full.published || post.published,
    }),
  });
  const created = await insert.json().catch(() => ({}));
  if (!insert.ok || !created.id) throw new Error("إدراج HTTP " + insert.status + " " + JSON.stringify(created).slice(0, 180));
  await sleep(800);
  const pub = await api(tok, "/posts/" + encodeURIComponent(created.id) + "/publish", { method: "POST" });
  const live0 = await pub.json().catch(() => ({}));
  if (pub.status === 429) throw new Error("429");
  if (!pub.ok && pub.status !== 200) {
    await api(tok, "/posts/" + encodeURIComponent(created.id), { method: "DELETE" }).catch(() => {});
    throw new Error("نشر HTTP " + pub.status);
  }
  await sleep(2000);
  const check = await api(tok, "/posts/" + encodeURIComponent(created.id));
  const live = check.ok ? await check.json() : live0;
  const url = live.url || created.url || "";
  if (needsPermalinkFix(url)) {
    await api(tok, "/posts/" + encodeURIComponent(created.id), { method: "DELETE" });
    throw new Error("الرابط الجديد ما زال غير وصفي: " + url);
  }
  const arabic =
    String(post.title || "")
      .replace(/^كوروفاكوروفا/g, "")
      .replace(/^كوروفا/g, "")
      .trim() || post.title;
  await api(tok, "/posts/" + encodeURIComponent(created.id), {
    method: "PATCH",
    body: JSON.stringify({ title: arabic }),
  });
  const del = await api(tok, "/posts/" + encodeURIComponent(post.id), { method: "DELETE" });
  if (!(del.ok || del.status === 204 || del.status === 404)) {
    throw new Error("حذف القديم HTTP " + del.status + " — الجديد: " + url);
  }
  return url;
}

async function main() {
  const posts = await listAllPublic();
  const taken = new Set();
  const kinds = {};
  for (const p of posts) {
    kinds[p.kind] = (kinds[p.kind] || 0) + 1;
    const f = fileFromUrl(p.url).replace(/\.html$/, "");
    if (f && p.kind === "descriptive") taken.add(f);
  }
  const todo = [];
  let skip = 0;
  for (const p of posts) {
    if (!needsPermalinkFix(p.url)) {
      skip++;
      continue;
    }
    const slug = uniqueSlug(slugFromTitle(p.title), taken);
    todo.push({ ...p, slug });
  }
  console.log("=== روابط كوروفا — الموقع كامل ===");
  console.log("المفحوص: " + posts.length);
  console.log("الأنواع: " + JSON.stringify(kinds));
  console.log("وصفي يُترك: " + skip);
  console.log("يحتاج إصلاح: " + todo.length);
  console.log("هذه الدورة: " + Math.min(MAX, todo.length) + (APPLY ? " — تنفيذ" : " — معاينة") + " (حد 8)");
  const batch = todo.slice(0, MAX);
  for (const p of batch) {
    console.log("  [" + p.kind + "] " + fileFromUrl(p.url) + "  →  " + p.slug + ".html");
    console.log("    " + String(p.title).slice(0, 70));
  }
  if (!APPLY) {
    console.log("\nمعاينة. الساعي يطبّق وحدو كل ساعة. ما تديرش Run زيادة.");
    return;
  }
  const tok = await token();
  let ok = 0;
  let failN = 0;
  for (const p of batch) {
    let done = false;
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      try {
        const url = await recreate(tok, p, p.slug);
        ok++;
        done = true;
        console.log("✅ " + p.slug + " → " + url);
      } catch (e) {
        const msg = String(e.message || e);
        if (/429|quota|exhausted/i.test(msg)) {
          if (attempt === 0) {
            console.log("كوتا بلوجر — انتظار 60ث ثم إعادة…");
            await sleep(60000);
            continue;
          }
          console.error("⛔ كوتا بلوجر. وقّفنا الدورة. الباقي للساعة الجاية.");
          failN++;
          console.log("الخلاصة: نجح " + ok + " · فشل " + failN + "+كوتا · بقي " + Math.max(0, todo.length - ok));
          return;
        }
        failN++;
        done = true;
        console.error("❌ " + fileFromUrl(p.url) + ": " + msg);
      }
    }
    await sleep(3000);
  }
  console.log("الخلاصة: نجح " + ok + " · فشل " + failN + " · بقي " + Math.max(0, todo.length - batch.length));
  if (failN && !ok) process.exit(1);
}

main().catch((e) => fail(String(e && e.message ? e.message : e)));
