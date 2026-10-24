import { dateKeyInZone } from "./time.mjs";

const HIGHLIGHTLY_HOST = process.env.HIGHLIGHTLY_RAPIDAPI_HOST || "football-highlights-api.p.rapidapi.com";
const SCOREBAT_DEFAULTS = [
  "https://www.scorebat.com/video-api/v3/free-feed/?token=",
  "https://www.scorebat.com/video-api/v3/feed/?token=",
  "https://www.scorebat.com/video-api/v3/?token=",
];

function text(value) { return String(value ?? "").trim(); }
function arrayItems(data) {
  if (Array.isArray(data)) return data;
  for (const key of ["data", "response", "items", "results", "videos"]) if (Array.isArray(data?.[key])) return data[key];
  return [];
}

export function matchDateMs(value) {
  const raw = text(value);
  if (/^\d{10,13}$/.test(raw)) return Number(raw) * (raw.length === 10 ? 1000 : 1);
  return Date.parse(raw);
}

export function matchDateValue(item) {
  const match = item?.match || item?.event || {};
  return text(item?.match_date || item?.matchDate || item?.date || item?.datetime || item?.utcTime || item?.startTime || item?.timestamp || match.match_date || match.matchDate || match.date || match.datetime || match.utcTime || match.startTime || match.kickoff || match.timestamp);
}

export function validMatchEvidence(candidate, now = Date.now(), maxAgeHours = 72) {
  const time = new Date(candidate.matchAt).getTime();
  return Boolean(
    candidate.homeTeam && candidate.awayTeam && candidate.homeTeam.toLowerCase() !== candidate.awayTeam.toLowerCase() &&
    candidate.competition && Number.isFinite(time) && time <= now + 12 * 3_600_000 && time >= now - maxAgeHours * 3_600_000,
  );
}

export function directMp4(value) {
  const raw = text(value).replace(/&amp;/g, "&");
  if (!raw || /youtube\.com|youtu\.be|twitter\.com|x\.com|\.m3u8|\.m4s|\.ts(?:\?|$)/i.test(raw)) return "";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return "";
    if (!/\.mp4$/i.test(url.pathname)) return "";
    if (/poster|thumb|logo|avatar|sprite|watermark|intro/i.test(url.pathname)) return "";
    return url.toString();
  } catch { return ""; }
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(options.timeout || 20_000), headers: { Accept: "application/json", ...(options.headers || {}) } });
  const body = await response.text();
  let data;
  try { data = JSON.parse(body); } catch { throw new Error(`Provider HTTP ${response.status}: non-JSON response`); }
  if (!response.ok) throw new Error(`Provider HTTP ${response.status}: ${text(data?.error?.message || data?.message || data?.error).slice(0, 220) || "request failed"}`);
  return data;
}

function highlightlyTeam(item, side) {
  return text(item?.match?.[side]?.name || item?.[side]?.name || item?.[side]);
}
function highlightlyLeague(item) {
  return text(item?.match?.league?.name || item?.league?.name || item?.leagueName || item?.competition);
}

function makeCandidate({ provider, providerKey, sourceUrl, videoSourceUrl, title, homeTeam, awayTeam, competition, matchAt }) {
  const safeTitle = title || `ملخص مباراة ${homeTeam} و${awayTeam}`;
  const credit = text(process.env.MATCH_CAPTION_CREDIT);
  return {
    provider, providerKey, sourceUrl, videoSourceUrl,
    title: safeTitle.slice(0, 100),
    caption: `🎬 ${safeTitle}\n⚽ ${homeTeam} × ${awayTeam}\n🏆 ${competition}${credit ? `\n${credit}` : ""}\n\n#كورة #ملخص_مباراة #ريلز`.slice(0, 2100),
    homeTeam, awayTeam, competition, matchAt: Number.isFinite(+new Date(matchAt)) ? new Date(matchAt).toISOString() : "",
  };
}

export async function fetchHighlightly(now = new Date()) {
  const key = text(process.env.HIGHLIGHTLY_API_KEY || process.env.HIGHLIGHTLY_RAPIDAPI_KEY);
  if (!key) return { provider: "highlightly", configured: false, candidates: [], feed: 0, skipped: "HIGHLIGHTLY_API_KEY is missing" };
  const timezone = process.env.APP_TIMEZONE || "Africa/Algiers";
  const days = [now, new Date(+now - 86_400_000)];
  const items = [];
  for (const day of days) {
    const date = dateKeyInZone(day, timezone);
    const data = await fetchJson(`https://${HIGHLIGHTLY_HOST}/highlights?date=${date}&limit=30`, { headers: { "x-rapidapi-key": key, "x-rapidapi-host": HIGHLIGHTLY_HOST } });
    const batch = arrayItems(data);
    items.push(...batch);
    if (batch.length >= 5) break;
  }
  const candidates = [];
  let rejected = 0;
  for (const item of items) {
    const type = text(item?.type).toUpperCase();
    const category = text(item?.category).toLowerCase();
    const homeTeam = highlightlyTeam(item, "homeTeam");
    const awayTeam = highlightlyTeam(item, "awayTeam");
    const competition = highlightlyLeague(item);
    const matchAt = matchDateMs(matchDateValue(item));
    const videoSourceUrl = [item?.media?.url, item?.videoUrl, item?.downloadUrl, item?.mp4, item?.url, item?.embedUrl].map(directMp4).find(Boolean) || "";
    const id = text(item?.id || item?.match?.id || item?.url);
    if (type !== "VERIFIED" || !["match-highlights", "goal-clip"].includes(category) || !id || !videoSourceUrl) { rejected += 1; continue; }
    const title = category === "goal-clip" ? `هدف من مباراة ${homeTeam} و${awayTeam}` : `ملخص مباراة ${homeTeam} و${awayTeam}`;
    const candidate = makeCandidate({ provider: "highlightly", providerKey: `hl:${id}`, sourceUrl: text(item?.url || item?.embedUrl || videoSourceUrl), videoSourceUrl, title: text(item?.title) || title, homeTeam, awayTeam, competition, matchAt });
    if (!validMatchEvidence(candidate, +now, Number(process.env.MAX_MATCH_AGE_HOURS || 72))) { rejected += 1; continue; }
    candidates.push(candidate);
  }
  return { provider: "highlightly", configured: true, candidates, feed: items.length, rejected };
}

function scorebatVideos(item) {
  if (Array.isArray(item?.videos)) return item.videos;
  if (Array.isArray(item?.video)) return item.video;
  return [];
}

async function fetchScorebatFeed(token) {
  const override = text(process.env.SCOREBAT_FEED_URL);
  const bases = override ? [`${override}${override.includes("?") ? "&" : "?"}token=`] : SCOREBAT_DEFAULTS;
  let lastError = "No ScoreBat endpoint returned a usable feed";
  for (const base of bases) {
    try {
      const data = await fetchJson(`${base}${encodeURIComponent(token)}`);
      if (/deprecated/i.test(text(data?.warning))) { lastError = "ScoreBat feed is deprecated"; continue; }
      return arrayItems(data);
    } catch (error) { lastError = error instanceof Error ? error.message : String(error); }
  }
  throw new Error(lastError);
}

export function parseMatchup(titleValue) {
  const cleaned = text(titleValue).replace(/\b(match highlights|highlights?|goals?|match recap|full match)\b/ig, " ").replace(/\s+/g, " ").trim();
  const score = cleaned.match(/^(.+?)\s+\d{1,2}\s*[-–:]\s*\d{1,2}\s+(.+)$/);
  const versus = cleaned.match(/^(.+?)\s+(?:vs?\.?|versus)\s+(.+)$/i);
  const pair = score || versus;
  if (!pair) return { homeTeam: "", awayTeam: "" };
  const cleanTeam = (value) => text(value).replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, "").slice(0, 80);
  return { homeTeam: cleanTeam(pair[1]), awayTeam: cleanTeam(pair[2]) };
}

export async function fetchScorebat(now = new Date()) {
  const token = text(process.env.SCOREBAT_API_KEY || process.env.SCOREBAT_TOKEN);
  if (!token) return { provider: "scorebat", configured: false, candidates: [], feed: 0, skipped: "SCOREBAT_API_KEY is missing" };
  const items = await fetchScorebatFeed(token);
  const candidates = [];
  let rejected = 0;
  for (const item of items) {
    const videos = scorebatVideos(item);
    const preferred = videos.find((video) => /\b(highlights?|goals?|match recap)\b/i.test(text(video?.title))) || videos[0] || item;
    const videoSourceUrl = [preferred?.mp4, preferred?.download_url, preferred?.video_url, preferred?.asset_url, preferred?.stream_url, preferred?.url, item?.mp4, item?.download_url].map(directMp4).find(Boolean) || "";
    const parsedMatchup = parseMatchup(item?.title);
    const homeTeam = text(item?.teams?.home?.name || item?.homeTeam?.name || item?.home_team || item?.homeTeam || parsedMatchup.homeTeam);
    const awayTeam = text(item?.teams?.away?.name || item?.awayTeam?.name || item?.away_team || item?.awayTeam || parsedMatchup.awayTeam);
    const competition = text(item?.competition?.name || item?.competition || item?.league?.name);
    const matchAt = matchDateMs(matchDateValue(item));
    const id = text(item?.id || item?.uid || item?.url || item?.title);
    if (!id || !videoSourceUrl || !homeTeam || !awayTeam) { rejected += 1; continue; }
    const title = text(preferred?.title) || `ملخص مباراة ${homeTeam} و${awayTeam}`;
    const candidate = makeCandidate({ provider: "scorebat", providerKey: `sb:${id}`, sourceUrl: text(item?.url || videoSourceUrl), videoSourceUrl, title, homeTeam, awayTeam, competition, matchAt });
    if (!validMatchEvidence(candidate, +now, Number(process.env.MAX_MATCH_AGE_HOURS || 72))) { rejected += 1; continue; }
    candidates.push(candidate);
  }
  return { provider: "scorebat", configured: true, candidates, feed: items.length, rejected };
}

function priority(candidate) {
  const value = `${candidate.homeTeam} ${candidate.awayTeam} ${candidate.competition}`.toLowerCase();
  if (/algeria|alger|setif|sétif|belouizdad|بلوزداد|سطيف|الجزائر|mahrez|محرز|kabylie|قبائل/.test(value)) return 3;
  if (/champions league|premier league|la liga|world cup|africa cup|caf|دوري الأبطال/.test(value)) return 2;
  return 1;
}

export async function fetchLicensedCandidates() {
  const enabled = text(process.env.MATCH_PROVIDERS || "highlightly,scorebat").split(",").map((name) => name.trim().toLowerCase());
  const now = new Date();
  const reports = [];
  const candidates = [];
  for (const provider of enabled) {
    try {
      const report = provider === "highlightly" ? await fetchHighlightly(now) : provider === "scorebat" ? await fetchScorebat(now) : { provider, configured: false, candidates: [], skipped: "Unknown provider" };
      reports.push({ ...report, candidates: undefined });
      candidates.push(...(report.candidates || []));
    } catch (error) {
      reports.push({ provider, configured: true, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const unique = new Map();
  for (const candidate of candidates.sort((a, b) => priority(b) - priority(a) || +new Date(b.matchAt) - +new Date(a.matchAt))) {
    if (!unique.has(`${candidate.provider}:${candidate.providerKey}`)) unique.set(`${candidate.provider}:${candidate.providerKey}`, candidate);
  }
  return { candidates: [...unique.values()], reports };
}
