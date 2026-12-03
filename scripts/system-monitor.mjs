#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { S3Client, HeadObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { sendAlertEmail } from "./monitor-mailer.mjs";
import { readActionsRuns, previousMonitorRun } from "./monitor-actions-history.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "hakimziour762-stack/korova-reels-studio";
const PUBLISHER_REPO = (process.env.PUBLISHER_REPO || "hakimziour762-stack/korova-publisher").trim();
const MAX_BLOG_SILENCE_HOURS = Number(process.env.MAX_BLOG_SILENCE_HOURS || 20);
const MAX_WORKFLOW_SILENCE_HOURS = Number(process.env.MAX_WORKFLOW_SILENCE_HOURS || 26);
const MAX_MONITOR_GAP_HOURS = Number(process.env.MAX_MONITOR_GAP_HOURS || 12);
const FORCE_EMAIL = String(process.env.FORCE_ALERT_EMAIL || "0").trim() === "1";

const problems = [];
const okChecks = [];

function recordOk(system, detail) {
  okChecks.push({ system, detail });
  console.log(`✅ [${system}] ${detail}`);
}

function recordProblem(system, detail, action = "") {
  problems.push({ system, detail, action });
  console.error(`❌ [${system}] ${detail}${action ? " | " + action : ""}`);
}

function todayAlgiers() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function hoursSince(iso) {
  const ts = Date.parse(String(iso || ""));
  if (!Number.isFinite(ts)) return Infinity;
  return (Date.now() - ts) / 3600000;
}

function sanitizeMessage(msg) {
  return String(msg || "")
    .replace(/access_token=[^&\s]+/gi, "access_token=***")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer ***")
    .replace(/key=[A-Za-z0-9._-]+/gi, "key=***");
}

async function fetchWithRetry(url, opts = {}, retries = 1) {
  const timeoutMs = opts.timeoutMs || 18000;
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        method: opts.method || "GET",
        headers: opts.headers || {},
        body: opts.body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } catch (err) {
      lastErr = err;
      if (i < retries) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

async function fetchJson(url, opts = {}) {
  const res = await fetchWithRetry(url, opts, opts.retries ?? 1);
  let data = null;
  try {
    data = JSON.parse(res.text);
  } catch {}
  return { ...res, data };
}

async function inspectFailedRun(ownerRepo, run, headers) {
  if (run.conclusion === "startup_failure") {
    return { zeroSteps: true, failedStep: "", note: "startup_failure" };
  }
  try {
    const jr = await fetchJson(`https://api.github.com/repos/${ownerRepo}/actions/runs/${run.id}/jobs`, {
      headers,
      retries: 0,
    });
    const jobs = jr.data?.jobs;
    if (!jr.ok || !Array.isArray(jobs)) {
      return { zeroSteps: false, failedStep: "", note: "" };
    }
    if (jobs.length === 0 || jobs.every((j) => !Array.isArray(j.steps) || j.steps.length === 0)) {
      return { zeroSteps: true, failedStep: "", note: "zero_steps" };
    }
    const badSteps = [];
    for (const j of jobs) {
      for (const s of j.steps || []) {
        if (["failure", "timed_out"].includes(s.conclusion) && s.name) {
          badSteps.push(s.name);
        }
      }
    }
    return { zeroSteps: false, failedStep: badSteps.join(" / "), note: "" };
  } catch {
    return { zeroSteps: false, failedStep: "", note: "" };
  }
}

/* 1) الموقع والمدونة (korovasa.blogspot.com) */
async function checkBlogAndSite() {
  const htmlHeaders = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
  };
  try {
    const home = await fetchWithRetry("https://korovasa.blogspot.com/", { headers: htmlHeaders });
    const feed = await fetchJson("https://korovasa.blogspot.com/feeds/posts/summary?alt=json&max-results=3");
    const entries = feed.data?.feed?.entry || [];

    if (home.ok && (home.text.includes("كوروفا") || home.text.includes("korova"))) {
      recordOk("الموقع (Blogger)", "الصفحة الرئيسية تعمل (200 OK)");
    } else if (home.status === 429 && feed.ok && entries.length > 0) {
      // Blogger يحجب أحياناً طلبات HTML من سيرفرات Azure/GitHub بـ 429 بينما الـ Feed شغّال 200
      recordOk("الموقع (Blogger)", "متاح عبر Feed (صفحة HTML أرجعت 429 مؤقتاً لسيرفر GitHub)");
    } else {
      recordProblem("الموقع (Blogger)", `الصفحة الرئيسية أرجعت HTTP ${home.status}`, "افحص قالب Blogger أو التوفر العام");
    }

    const lab = await fetchWithRetry("https://korovasa.blogspot.com/p/korova-lab.html", { headers: htmlHeaders });
    if (lab.ok && lab.text.length >= 1000) {
      recordOk("مختبر كوروفا", "صفحة المختبر تعمل (200 OK)");
    } else if (lab.status === 429) {
      const pages = await fetchJson("https://korovasa.blogspot.com/feeds/pages/default?alt=json");
      const hasLab = (pages.data?.feed?.entry || []).some((e) =>
        (e.link || []).some((l) => String(l.href || "").includes("/p/korova-lab.html"))
      );
      if (pages.ok && hasLab) {
        recordOk("مختبر كوروفا", "موجود ومتاح في صفحات المدونة (HTML أرجع 429 مؤقتاً لسيرفر GitHub)");
      } else {
        recordProblem("مختبر كوروفا", `صفحة /p/korova-lab.html أرجعت HTTP ${lab.status}`, "تحقق من صفحة المختبر الثابتة");
      }
    } else {
      recordProblem("مختبر كوروفا", `صفحة /p/korova-lab.html أرجعت HTTP ${lab.status}`, "تحقق من صفحة المختبر الثابتة");
    }

    if (!feed.ok || entries.length === 0) {
      recordProblem("النشر على المدونة", `تعذّر قراءة تغذية المقالات (HTTP ${feed.status})`, "افحص korovasa.blogspot.com/feeds/posts/summary");
    } else {
      const latestPub = entries[0]?.published?.$t || "";
      const latestTitle = entries[0]?.title?.$t || "";
      const ageH = hoursSince(latestPub);
      if (ageH > MAX_BLOG_SILENCE_HOURS) {
        recordProblem(
          "النشر على المدونة (Korova Publisher)",
          `توقّف النشر على المدونة منذ ${ageH.toFixed(1)} ساعة — آخر مقال: "${latestTitle}" (${latestPub})`,
          "تحقق من مستودع korova-publisher ورصيد GitHub Actions وGoogle Token ومفاتيح NVIDIA"
        );
      } else {
        recordOk("النشر على المدونة", `آخر مقال منذ ${ageH.toFixed(1)} ساعة (${latestTitle.slice(0, 45)})`);
      }
    }
  } catch (err) {
    recordProblem("الموقع والمدونة", sanitizeMessage(err?.message || err));
  }
}

/* 2) ووركر المباريات والبيانات (korovasa.hakimziour762.workers.dev) */
async function checkMatchesWorker() {
  const base = "https://korovasa.hakimziour762.workers.dev";
  try {
    const h = await fetchJson(`${base}/?type=health`, { timeoutMs: 20000 });
    if (!h.ok || !h.data?.success) {
      recordProblem("ووركر المباريات (korovasa)", `فشل ?type=health (HTTP ${h.status})`);
    } else {
      recordOk("ووركر المباريات (korovasa)", `الخدمة سليمة (${h.data.source || "ok"})`);
    }

    const today = todayAlgiers();
    const m = await fetchJson(`${base}/?type=matches&date=${today}`, { timeoutMs: 25000 });
    if (!m.ok || !m.data?.success || !Array.isArray(m.data?.matches)) {
      recordProblem(
        "ووركر المباريات — matches",
        `فشل جلب مباريات ${today} (HTTP ${m.status}: ${m.data?.error || "استجابة غير صالحة"})`,
        "غالباً تغيّر x-mas في FotMob أو تعطل KV"
      );
    } else {
      recordOk("ووركر المباريات — matches", `مباريات ${today}: ${m.data.matches.length} مباراة`);
    }

    const sc = await fetchJson(`${base}/?type=topscorers&league=47`, { timeoutMs: 20000 });
    if (!sc.ok || !sc.data?.success || !(sc.data?.topscorers?.length > 0)) {
      recordProblem("ووركر المباريات — topscorers", `فشل جلب الهدافين (HTTP ${sc.status})`);
    } else {
      recordOk("ووركر المباريات — topscorers", `يعمل (${sc.data.topscorers.length} لاعب)`);
    }

    const st = await fetchJson(`${base}/?type=standings&league=47`, { timeoutMs: 20000 });
    if (!st.ok || !st.data?.success) {
      recordProblem("ووركر المباريات — standings", `فشل جلب الترتيب (HTTP ${st.status})`);
    } else {
      recordOk("ووركر المباريات — standings", "الترتيب يعمل");
    }
  } catch (err) {
    recordProblem("ووركر المباريات (korovasa)", sanitizeMessage(err?.message || err));
  }
}

/* 3) ووركر فيسبوك وإنستغرام (noisy-lake-f72a) */
async function checkSocialWorker() {
  const base = "https://noisy-lake-f72a.hkym25608.workers.dev";
  try {
    const h = await fetchJson(`${base}/?type=health`, { timeoutMs: 20000 });
    if (!h.ok || !h.data?.success || !h.data?.kv || !h.data?.ai) {
      recordProblem(
        "ووركر فيسبوك/إنستغرام (noisy-lake-f72a)",
        `خلل في ?type=health (HTTP ${h.status}, kv=${h.data?.kv}, ai=${h.data?.ai})`,
        "افحص Valkey/KV وWorkers AI في Cloudflare"
      );
    } else {
      recordOk("ووركر فيسبوك/إنستغرام", `سليم (kv:${h.data.kv}, ai:${h.data.ai}, ${h.data.kv_backend})`);
    }

    const news = await fetchJson(`${base}/?type=news`, { timeoutMs: 20000 });
    if (!news.ok || !news.data?.success || !Array.isArray(news.data?.news) || news.data.news.length === 0) {
      recordProblem("ووركر السوشيال — طابور الأخبار", `فشل ?type=news (HTTP ${news.status})`);
    } else {
      recordOk("ووركر السوشيال — طابور الأخبار", `يحتوي ${news.data.news.length} خبر`);
    }

    const priv = await fetchWithRetry(`${base}/?type=privacy`);
    if (!priv.ok || !priv.text.includes("korovasa758@gmail.com") || priv.text.includes("hziour200@outlook.fr")) {
      recordProblem("صفحة الخصوصية (noisy-lake-f72a)", "صفحة ?type=privacy لا تعرض korovasa758@gmail.com أو ما زال فيها الإيميل القديم");
    } else {
      recordOk("صفحة الخصوصية", "تعرض korovasa758@gmail.com بنجاح");
    }
  } catch (err) {
    recordProblem("ووركر فيسبوك/إنستغرام", sanitizeMessage(err?.message || err));
  }
}

/* 4) ووركر كوروفا بابليشر (yellow-river-8e14) + OAuth + NVIDIA + مستودع korova-publisher */
async function checkKorovaPublisher() {
  const base = "https://yellow-river-8e14.hkym25608.workers.dev";
  try {
    const h = await fetchJson(`${base}/?type=health`);
    if (!h.ok || !h.data?.ok) {
      recordProblem("كوروفا بابليشر — yellow-river-8e14", `فشل ?type=health (HTTP ${h.status})`);
    } else {
      recordOk("كوروفا بابليشر — yellow-river-8e14", "الووركر يعمل (ok: true)");
    }

    const au = await fetchJson(`${base}/?type=audit_status`);
    if (!au.ok || au.data?.enabled !== true) {
      recordProblem("كوروفا بابليشر — audit_status", `حالة النشر غير مفعّلة أو معطّلة (HTTP ${au.status}, enabled=${au.data?.enabled})`);
    } else {
      recordOk("كوروفا بابليشر — audit_status", `مفعّل (dailyCap=${au.data.dailyCap}, today=${au.data.today})`);
    }

    const opKey = (process.env.KH_NEWS_OP_KEY || "").trim();
    if (opKey) {
      const doc = await fetchJson(`${base}/?type=doctor`, { headers: { "x-kh-news-op-key": opKey } });
      if (!doc.ok || doc.data?.ok === false) {
        recordProblem("كوروفا بابليشر — doctor", `فشل تشخيص الووركر الداخلي (HTTP ${doc.status})`);
      } else {
        recordOk("كوروفا بابليشر — doctor", "فحص doctor الداخلي سليم");
      }
    }
  } catch (err) {
    recordProblem("ووركر كوروفا بابليشر (yellow-river-8e14)", sanitizeMessage(err?.message || err));
  }

  // Google Blogger OAuth Token
  const cid = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const csec = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const rt = (process.env.GOOGLE_REFRESH_TOKEN || "").trim();
  if (cid && csec && rt) {
    try {
      const body = new URLSearchParams({
        client_id: cid,
        client_secret: csec,
        refresh_token: rt,
        grant_type: "refresh_token",
      }).toString();
      const tok = await fetchJson("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (!tok.ok || !tok.data?.access_token) {
        recordProblem(
          "مفتاح Google Blogger (OAuth)",
          `انتهت صلاحية GOOGLE_REFRESH_TOKEN أو رُفض (HTTP ${tok.status}: ${tok.data?.error || ""})`,
          "جدّد GOOGLE_REFRESH_TOKEN في korova-reels-studio وkorova-publisher"
        );
      } else {
        recordOk("مفتاح Google Blogger (OAuth)", "صالح ويجدّد التوكن بنجاح");
      }
    } catch (err) {
      recordProblem("مفتاح Google Blogger (OAuth)", sanitizeMessage(err?.message || err));
    }
  }

  // Optional NVIDIA API key check
  const nvidiaKey = (process.env.NVIDIA_API_KEY || "").trim();
  if (nvidiaKey) {
    try {
      const nv = await fetchJson("https://integrate.api.nvidia.com/v1/models", {
        headers: { Authorization: `Bearer ${nvidiaKey}` },
      });
      if (!nv.ok) {
        recordProblem("مفتاح NVIDIA AI", `مفتاح NVIDIA مرفوض أو منتهي الصلاحية (HTTP ${nv.status})`, "أنشئ مفتاحاً جديداً من build.nvidia.com");
      } else {
        recordOk("مفتاح NVIDIA AI", "صالح ويعمل");
      }
    } catch (err) {
      recordProblem("مفتاح NVIDIA AI", sanitizeMessage(err?.message || err));
    }
  }

  // Optional korova-publisher private repo GitHub Actions check
  const pubToken = (process.env.PUBLISHER_REPO_TOKEN || "").trim();
  if (pubToken && PUBLISHER_REPO) {
    const pubHeaders = {
      Authorization: `Bearer ${pubToken}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "korova-system-monitor",
    };
    try {
      const gh = await fetchJson(`https://api.github.com/repos/${PUBLISHER_REPO}/actions/runs?per_page=100`, {
        headers: pubHeaders,
      });
      if (!gh.ok || !Array.isArray(gh.data?.workflow_runs)) {
        recordProblem(
          "مستودع korova-publisher (GitHub)",
          `تعذّرت قراءة تشغيلات ${PUBLISHER_REPO} (HTTP ${gh.status})`,
          "تأكد من صلاحية Actions: Read في PUBLISHER_REPO_TOKEN"
        );
      } else {
        const runs = gh.data.workflow_runs;
        if (runs.length === 0) {
          recordProblem("مستودع korova-publisher", "لا توجد أي تشغيلات Actions مسجّلة");
        } else {
          const newest = runs[0];
          const ageH = hoursSince(newest.created_at);
          if (ageH > MAX_BLOG_SILENCE_HOURS) {
            recordProblem(
              "مستودع korova-publisher — توقف الجدولة",
              `لم يشتغل أي Workflow في korova-publisher منذ ${ageH.toFixed(1)} ساعة`,
              "افحص رصيد GitHub Compute ($12) أو تفعيل الـWorkflows"
            );
          }
          const seenWf = new Set();
          const failedRuns = [];
          for (const r of runs) {
            if (r.status !== "completed" || seenWf.has(r.name)) continue;
            seenWf.add(r.name);
            if (["failure", "timed_out", "startup_failure"].includes(r.conclusion)) {
              failedRuns.push(r);
            }
          }
          const inspected = await Promise.all(
            failedRuns.map(async (r) => ({ run: r, info: await inspectFailedRun(PUBLISHER_REPO, r, pubHeaders) }))
          );
          const zeroStepRuns = inspected.filter((x) => x.info.zeroSteps);
          const realFailedRuns = inspected.filter((x) => !x.info.zeroSteps);
          if (zeroStepRuns.length > 0) {
            const names = zeroStepRuns.map((x) => x.run.name).join("، ");
            recordProblem(
              `مستودع korova-publisher — توقف ${zeroStepRuns.length} Workflows قبل البدء`,
              `رفض GitHub تشغيل (${names}) دون تنفيذ أي خطوة — غالباً بسبب انتهاء رصيد Compute ($12) الشهري للمستودع الخاص`,
              `افحص الفوترة أو أحدث تشغيل: ${zeroStepRuns[0].run.html_url}`
            );
          }
          for (const { run: r, info } of realFailedRuns) {
            const stepText = info.failedStep ? ` في خطوة "${info.failedStep}"` : "";
            recordProblem(
              `korova-publisher — ${r.name}`,
              `فشل آخر تشغيل (${r.conclusion})${stepText} بتاريخ ${r.created_at}`,
              `راجع اللوق: ${r.html_url}`
            );
          }
          recordOk("مستودع korova-publisher", `تم فحص ${seenWf.size} Workflows (آخر تشغيل منذ ${ageH.toFixed(1)}h)`);
        }
      }
    } catch (err) {
      recordProblem("مستودع korova-publisher", sanitizeMessage(err?.message || err));
    }
  }
}

/* 5) توكنات ميتا (فيسبوك + إنستغرام) بدون نشر */
async function checkMetaTokens() {
  const graph = (process.env.META_GRAPH_VERSION || "v26.0").trim();
  const fbToken = (process.env.FB_PAGE_ACCESS_TOKEN || "").trim();
  const fbPageId = (process.env.FB_PAGE_ID || "me").trim();
  if (fbToken) {
    try {
      const r = await fetchJson(`https://graph.facebook.com/${graph}/${encodeURIComponent(fbPageId)}?fields=id,name`, {
        headers: { Authorization: `Bearer ${fbToken}` },
      });
      if (!r.ok || r.data?.error || !r.data?.id) {
        recordProblem(
          "توكن فيسبوك (FB_PAGE_ACCESS_TOKEN)",
          `التوكن غير صالح أو انتهت صلاحيته (HTTP ${r.status}: ${r.data?.error?.message || "unknown"})`,
          "جدّد FB_PAGE_ACCESS_TOKEN في GitHub Secrets"
        );
      } else {
        recordOk("توكن فيسبوك", `صالح (${r.data.name || r.data.id})`);
      }
    } catch (err) {
      recordProblem("توكن فيسبوك", sanitizeMessage(err?.message || err));
    }
  }

  const igToken = (process.env.IG_ACCESS_TOKEN || "").trim();
  if (igToken) {
    try {
      const host = igToken.startsWith("IG") ? "graph.instagram.com" : "graph.facebook.com";
      const pathTarget = igToken.startsWith("IG") ? "me" : (process.env.IG_USER_ID || "me").trim();
      const fields = igToken.startsWith("IG") ? "id,username" : "id";
      const r = await fetchJson(`https://${host}/${graph}/${encodeURIComponent(pathTarget)}?fields=${fields}`, {
        headers: { Authorization: `Bearer ${igToken}` },
      });
      if (!r.ok || r.data?.error || !r.data?.id) {
        recordProblem(
          "توكن إنستغرام (IG_ACCESS_TOKEN)",
          `التوكن غير صالح أو انتهت صلاحيته (HTTP ${r.status}: ${r.data?.error?.message || "unknown"})`,
          "جدّد IG_ACCESS_TOKEN في GitHub Secrets"
        );
      } else {
        recordOk("توكن إنستغرام", `صالح (${r.data.username || r.data.id})`);
      }
    } catch (err) {
      recordProblem("توكن إنستغرام", sanitizeMessage(err?.message || err));
    }
  }
}

/* 6) التخزين السحابي: R2 الخاص + Neon S3 + نظافة المستودع */
async function checkStorageAndRepoHygiene() {
  const bucket = (process.env.PRIVATE_ASSETS_BUCKET || "").trim();
  const r2Endpoint = (process.env.PRIVATE_ASSETS_ENDPOINT || "").trim();
  const r2Key = (process.env.PRIVATE_ASSETS_KEY_ID || "").trim();
  const r2Secret = (process.env.PRIVATE_ASSETS_SECRET || "").trim();
  if (bucket && r2Endpoint && r2Key && r2Secret) {
    try {
      const r2 = new S3Client({
        region: (process.env.PRIVATE_ASSETS_REGION || "auto").trim() || "auto",
        endpoint: r2Endpoint,
        forcePathStyle: true,
        credentials: { accessKeyId: r2Key, secretAccessKey: r2Secret },
      });
      for (const objKey of ["ref-music.mp3", "fb-bed.mp3"]) {
        const head = await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: objKey }));
        const bytes = Number(head?.ContentLength || 0);
        if (bytes < 8000) {
          recordProblem("R2 الخاص (korova-private-assets)", `الملف ${objKey} صغير أو تالف (${bytes} بايت)`);
        } else {
          recordOk(`R2 الخاص (${objKey})`, `موجود وسليم (${(bytes / 1048576).toFixed(2)} MB)`);
        }
      }
    } catch (err) {
      recordProblem("R2 الخاص (korova-private-assets)", `فشل فحص الملفات الصوتية: ${sanitizeMessage(err?.message || err)}`);
    }
  } else {
    recordProblem("R2 الخاص", "متغيرات PRIVATE_ASSETS_* غير مكتملة في Secrets");
  }

  const s3Endpoint = (process.env.AWS_ENDPOINT_URL_S3 || "").trim();
  const s3Bucket = (process.env.MEDIA_BUCKET || "").trim();
  const s3Key = (process.env.AWS_ACCESS_KEY_ID || "").trim();
  const s3Secret = (process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  if (s3Endpoint && s3Bucket && s3Key && s3Secret) {
    try {
      const s3 = new S3Client({
        region: (process.env.AWS_REGION || "eu-central-1").trim(),
        endpoint: s3Endpoint,
        forcePathStyle: true,
        credentials: { accessKeyId: s3Key, secretAccessKey: s3Secret },
      });
      await s3.send(new ListObjectsV2Command({ Bucket: s3Bucket, MaxKeys: 1 }));
      recordOk("تخزين الفيديو (Neon S3)", `الباكيت ${s3Bucket} متاح ويعمل`);
    } catch (err) {
      recordProblem("تخزين الفيديو (Neon S3)", `تعذّر الوصول لـ${s3Bucket}: ${sanitizeMessage(err?.message || err)}`);
    }
  }

  // Repo cleanliness check on HEAD
  try {
    const files = execFileSync("git", ["ls-tree", "-r", "--name-only", "HEAD"], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
    const badAudio = files.filter((f) => /\.(mp3|m4a|wav)$/i.test(f));
    if (badAudio.length > 0) {
      recordProblem("نظافة المستودع العام", `تم رصد ملفات صوتية داخل المستودع العام: ${badAudio.join(", ")}`, "احذفها فوراً حتى لا تنكشف حقوق النشر");
    } else {
      recordOk("نظافة المستودع العام", "خالي من الملفات الصوتية والصور المخالفة");
    }
  } catch (err) {
    recordProblem("فحص نظافة المستودع", sanitizeMessage(err?.message || err));
  }
}

/* 7) فحص Workflows الريلز + الحارس الذاتي للنظام المراقب نفسه */
async function checkReelsWorkflows() {
  const ghToken = (process.env.GITHUB_TOKEN || "").trim();
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "korova-system-monitor",
  };
  if (ghToken) headers.Authorization = `Bearer ${ghToken}`;

  try {
    const res = await readActionsRuns(fetchJson, `https://api.github.com/repos/${REPO}/actions/runs?per_page=40`, headers);
    if (!res.ok || !Array.isArray(res.data?.workflow_runs)) {
      recordProblem("GitHub API (مراقبة الـWorkflows)", `تعذّر فحص تشغيلات ${REPO} (HTTP ${res.status})`);
      return;
    }

    const runs = res.data.workflow_runs;
    const targets = [
      { file: ".github/workflows/records-auto.yml", label: "الريلز التحليلية (records-auto)", checkStale: process.env.RECORDS_AUTO_ENABLED === "1" },
      { file: ".github/workflows/news-reels.yml", label: "ريلز الأخبار (news-reels)", checkStale: process.env.NEWS_REELS_ENABLED === "1" },
    ];

    for (const t of targets) {
      const wfRuns = runs.filter((r) => r.path === t.file && r.status === "completed");
      if (wfRuns.length === 0) {
        if (t.checkStale) recordProblem(t.label, "لا توجد أي تشغيلات مكتملة رغم التفعيل");
        continue;
      }
      const latest = wfRuns[0];
      const ageH = hoursSince(latest.created_at);
      if (["failure", "timed_out", "startup_failure"].includes(latest.conclusion)) {
        const info = await inspectFailedRun(REPO, latest, headers);
        const stepText = info.failedStep ? ` في خطوة "${info.failedStep}"` : "";
        recordProblem(t.label, `فشل آخر تشغيل (${latest.conclusion})${stepText} بتاريخ ${latest.created_at}`, `راجع اللوق: ${latest.html_url}`);
      } else if (t.checkStale && ageH > MAX_WORKFLOW_SILENCE_HOURS) {
        recordProblem(t.label, `توقّف التشغيل المجدول منذ ${ageH.toFixed(1)} ساعة`, "تحقق من جدول cron أو حالة GitHub Actions");
      } else {
        recordOk(t.label, `سليم (آخر تشغيل ${latest.conclusion} منذ ${ageH.toFixed(1)}h)`);
      }
    }

  } catch (err) {
    recordProblem("فحص Workflows الريلز", sanitizeMessage(err?.message || err));
  }
}

async function checkMonitorSelfWatch() {
  const token = (process.env.GITHUB_TOKEN || "").trim();
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "korova-system-monitor" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const label = "نظام المراقبة نفسه (Self-Watch)";
  const url = `https://api.github.com/repos/${REPO}/actions/workflows/system-monitor.yml/runs?per_page=30`;
  try {
    const res = await readActionsRuns(fetchJson, url, headers);
    if (!res.ok || !Array.isArray(res.data?.workflow_runs)) {
      recordProblem(label, `تعذّرت قراءة سجل المراقب (HTTP ${res.status})؛ حالة الجدولة غير معروفة`, "تحقق من Actions: Read وحد GitHub API");
      return;
    }
    const { previous, gapHours } = previousMonitorRun(res.data.workflow_runs, process.env.GITHUB_RUN_ID);
    if (!previous) {
      recordOk(label, "لم يظهر تشغيل سابق مكتمل في السجل المقروء");
    } else if (["failure", "timed_out", "startup_failure"].includes(previous.conclusion)) {
      recordProblem(label, `التشغيل السابق فشل (${previous.conclusion}) بتاريخ ${previous.created_at}`, `راجع: ${previous.html_url}`);
    } else if (gapHours > MAX_MONITOR_GAP_HOURS) {
      recordProblem(label, `الفاصل بين التشغيلين ${gapHours.toFixed(1)} ساعة (أكبر من ${MAX_MONITOR_GAP_HOURS}h)`, "راجع أوقات التشغيل الفعلية في Actions؛ هذا لا يعني أن المراقب متوقف الآن");
    } else {
      recordOk(label, `الفاصل منذ التشغيل السابق ${gapHours.toFixed(1)}h (${previous.conclusion})`);
    }
  } catch (err) {
    recordProblem(label, sanitizeMessage(err?.message || err));
  }
}

function buildEmailReport({ isTestOnly = false }) {
  const hasProblems = problems.length > 0;
  const nowStr = new Date().toLocaleString("en-GB", { timeZone: "Africa/Algiers", hour12: false });
  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : "";

  const subject = hasProblems
    ? `⚠️ تنبيه كوروفا: ${problems.length} مشكلة تحتاج انتباهك`
    : "✅ اختبار مراقبة كوروفا: كل الأنظمة سليمة 100%";

  const textLines = [
    subject,
    `الوقت (الجزائر): ${nowStr}`,
    "",
    ...(hasProblems
      ? [
          "--- المشاكل المكتشفة ---",
          ...problems.map((p, i) => `${i + 1}. [${p.system}] ${p.detail}${p.action ? `\n   الحل المقترح: ${p.action}` : ""}`),
          "",
        ]
      : ["لا توجد أي مشاكل حالياً.", ""]),
    "--- الأنظمة السليمة ---",
    ...okChecks.map((o) => `• [${o.system}] ${o.detail}`),
    ...(runUrl ? ["", `رابط التقرير: ${runUrl}`] : []),
  ];

  const problemsHtml = hasProblems
    ? problems
        .map(
          (p) => `
      <li style="margin-bottom:12px;padding:10px 12px;background:#fef2f2;border-right:4px solid #dc2626;border-radius:6px">
        <strong style="color:#991b1b">${escapeHtml(p.system)}</strong><br/>
        <span>${escapeHtml(p.detail)}</span>
        ${p.action ? `<div style="color:#374151;font-size:13px;margin-top:4px">👉 <em>${escapeHtml(p.action)}</em></div>` : ""}
      </li>`
        )
        .join("")
    : `<p style="color:#065f46;background:#ecfdf5;padding:10px 12px;border-radius:6px">كل الأنظمة مفحوصة وتعمل بشكل طبيعي (${isTestOnly ? "رسالة تجربة" : "فحص دوري"}).</p>`;

  const okHtml = okChecks
    .map((o) => `<li style="margin:4px 0;color:#065f46">✅ <strong>${escapeHtml(o.system)}:</strong> ${escapeHtml(o.detail)}</li>`)
    .join("");

  const html = `
  <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:680px;margin:auto;padding:20px;border:1px solid #e5e7eb;border-radius:12px">
    <h2 style="margin-top:0;color:${hasProblems ? "#b91c1c" : "#047857"}">${escapeHtml(subject)}</h2>
    <p style="color:#6b7280;font-size:13px;margin-top:0">توقيت الجزائر: ${escapeHtml(nowStr)}</p>
    <h3 style="margin-bottom:8px">${hasProblems ? "المشاكل المكتشفة:" : "نتيجة الفحص:"}</h3>
    <ul style="list-style:none;padding:0;margin:0 0 18px 0">${problemsHtml}</ul>
    <h3 style="margin-bottom:8px;color:#374151">الأنظمة السليمة (${okChecks.length}):</h3>
    <ul style="list-style:none;padding:0;margin:0 0 18px 0;font-size:13px">${okHtml}</ul>
    ${runUrl ? `<p><a href="${escapeHtml(runUrl)}" style="display:inline-block;background:#111827;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">عرض تفاصيل التشغيل على GitHub</a></p>` : ""}
  </div>`;

  return { subject, html, text: textLines.join("\n") };
}

function escapeHtml(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function main() {
  // تأكد من وجود وسيلة إرسال الإيميل من البداية حتى لا يعمل المراقب وهو أعمى
  const hasMailer = Boolean((process.env.ALERT_SMTP_PASS || "").trim() || (process.env.ALERT_WEBHOOK_URL || "").trim());
  if (!hasMailer) {
    throw new Error("Missing ALERT_SMTP_PASS or ALERT_WEBHOOK_URL secret — monitor cannot deliver alert emails.");
  }

  await Promise.all([
    checkBlogAndSite(),
    checkMatchesWorker(),
    checkSocialWorker(),
    checkKorovaPublisher(),
    checkMetaTokens(),
    checkStorageAndRepoHygiene(),
    checkReelsWorkflows(),
    checkMonitorSelfWatch(),
  ]);

  console.log(`\n=== SUMMARY: ${okChecks.length} OK, ${problems.length} PROBLEMS ===`);

  const summaryPath = (process.env.GITHUB_STEP_SUMMARY || "").trim();
  if (summaryPath) {
    const lines = [
      `## مراقبة أنظمة كوروفا — ${problems.length > 0 ? `⚠️ ${problems.length} مشكلة` : "✅ الكل سليم"}`,
      ...problems.map((p) => `- ❌ **${p.system}:** ${p.detail}`),
      ...okChecks.map((o) => `- ✅ **${o.system}:** ${o.detail}`),
    ];
    try { appendFileSync(summaryPath, lines.join("\n") + "\n", "utf8"); } catch {}
  }

  if (problems.length > 0 || FORCE_EMAIL) {
    const mail = buildEmailReport({ isTestOnly: problems.length === 0 && FORCE_EMAIL });
    const sent = await sendAlertEmail(mail);
    try { writeFileSync("/tmp/korova-monitor-mail-sent", new Date().toISOString(), "utf8"); } catch {}
    console.log(`📧 Alert email sent via ${sent.transport} to ${sent.to}`);
  } else {
    console.log("🟢 All systems healthy — no alert email needed.");
  }
}

main().catch(async (fatalErr) => {
  const msg = sanitizeMessage(fatalErr?.stack || fatalErr?.message || String(fatalErr));
  console.error("FATAL MONITOR ERROR:", msg);
  try {
    await sendAlertEmail({
      subject: "🚨 خطأ حرج داخل سكربت مراقبة كوروفا نفسه",
      text: `توقف سكربت system-monitor.mjs بسبب خطأ غير متوقع:\n\n${msg}`,
      html: `<div dir="rtl" style="font-family:Arial,sans-serif;padding:16px;border:2px solid #dc2626;border-radius:8px"><h2 style="color:#dc2626">🚨 خطأ داخل نظام المراقبة نفسه</h2><pre dir="ltr" style="background:#f3f4f6;padding:12px;border-radius:6px;overflow:auto">${escapeHtml(msg)}</pre></div>`,
    });
    try { writeFileSync("/tmp/korova-monitor-mail-sent", new Date().toISOString(), "utf8"); } catch {}
  } catch (mailErr) {
    console.error("Failed sending fatal monitor alert email:", mailErr?.message || mailErr);
  }
  process.exit(1);
});
