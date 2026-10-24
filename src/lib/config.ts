export const TIMEZONE = process.env.APP_TIMEZONE || "Africa/Algiers";
export const PUBLISH_TIMES = (process.env.REEL_PUBLISH_TIMES || "12:00,20:00")
  .split(",")
  .map((value) => value.trim())
  .filter((value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value))
  .slice(0, 2);

export function publicSetup() {
  return {
    database: Boolean(process.env.DATABASE_URL),
    ffmpeg: null as boolean | null,
    publicHttps: Boolean(process.env.PUBLIC_BASE_URL?.startsWith("https://")),
    rightsConfirmed: process.env.MATCH_REUPLOAD_AUTHORIZED === "1",
    facebook: Boolean(process.env.FB_PAGE_ID && (process.env.FB_PAGE_ACCESS_TOKEN || process.env.FB_ACCESS_TOKEN)),
    instagram: Boolean(process.env.IG_USER_ID && (process.env.IG_ACCESS_TOKEN || process.env.IG_BUSINESS_ACCESS_TOKEN || process.env.FB_PAGE_ACCESS_TOKEN || process.env.FB_ACCESS_TOKEN)),
    providers: [
      {
        name: "Highlightly",
        configured: Boolean(process.env.HIGHLIGHTLY_API_KEY || process.env.HIGHLIGHTLY_RAPIDAPI_KEY),
        mode: "RapidAPI · match clips",
      },
      {
        name: "ScoreBat",
        configured: Boolean(process.env.SCOREBAT_API_KEY || process.env.SCOREBAT_TOKEN),
        mode: "API · direct MP4 only",
      },
    ],
  };
}
