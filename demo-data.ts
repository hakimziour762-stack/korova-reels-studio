import type { DashboardData, ReelView } from "./types";
import { publicSetup, PUBLISH_TIMES, TIMEZONE } from "./config";
import { surroundingSlots } from "./slots";

const isoOffset = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

function publications(reelId: string, state: "both" | "facebook" | "scheduled" | "failed" | "none", publishedAt = isoOffset(-1)) {
  if (state === "none") return [];
  return (["facebook", "instagram"] as const).map((platform, index) => ({
    platform,
    status: state === "both" || ((state === "facebook" || state === "failed") && platform === "facebook") ? "published" as const
      : state === "failed" && platform === "instagram" ? "failed" as const
      : "pending" as const,
    externalId: state === "both" || ((state === "facebook" || state === "failed") && platform === "facebook") ? `demo-${reelId}-${index}` : null,
    permalink: null,
    error: state === "failed" && platform === "instagram" ? "انتهت صلاحية جلسة Instagram — أعد المحاولة بعد تحديث التوكن." : null,
    attempts: state === "failed" && platform === "instagram" ? 2 : state === "both" ? 1 : 0,
    publishedAt: state === "both" || ((state === "facebook" || state === "failed") && platform === "facebook") ? publishedAt : null,
  }));
}

function reel(partial: Partial<ReelView> & Pick<ReelView, "id" | "title" | "homeTeam" | "awayTeam" | "status">): ReelView {
  return {
    provider: "highlightly",
    caption: `${partial.title} • لقطات مباراة مرخّصة`,
    competition: "Demo League",
    matchAt: isoOffset(-5),
    rightsConfirmed: true,
    licenseNote: "Demo only — connect your licensed provider in production.",
    scheduledFor: null,
    renderedUrl: null,
    thumbnailUrl: null,
    durationSeconds: 32,
    error: null,
    attempts: 0,
    createdAt: isoOffset(-4),
    publications: [],
    ...partial,
  };
}

export function getDemoDashboard(): DashboardData {
  const now = new Date();
  const times = PUBLISH_TIMES.length === 2 ? PUBLISH_TIMES : ["12:00", "20:00"];
  const timeline = surroundingSlots(now, times, TIMEZONE);
  const previousSlot = timeline.previous?.toISOString() ?? isoOffset(-2);
  const nextSlot = timeline.next?.toISOString() ?? isoOffset(3);
  const secondSlot = timeline.second?.toISOString() ?? isoOffset(9);
  const olderSlot = timeline.older?.toISOString() ?? isoOffset(-30);
  const day = (value: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  const reels: ReelView[] = [
    reel({ id: "demo-1", title: "ملخص قمة الجولة", homeTeam: "النادي الأخضر", awayTeam: "نادي المدينة", status: "published", scheduledFor: previousSlot, renderedUrl: "", publications: publications("demo-1", "both", previousSlot) }),
    reel({ id: "demo-2", title: "أجمل لقطات المواجهة", homeTeam: "الجزائر", awayTeam: "نيجيريا", status: "scheduled", provider: "scorebat", scheduledFor: nextSlot, renderedUrl: "", publications: publications("demo-2", "scheduled") }),
    reel({ id: "demo-3", title: "الهدف وصناعة اللعب", homeTeam: "ريال مدريد", awayTeam: "برشلونة", status: "ready", scheduledFor: secondSlot, renderedUrl: "", publications: publications("demo-3", "scheduled") }),
    reel({ id: "demo-4", title: "ملخص المباراة", homeTeam: "وفاق سطيف", awayTeam: "شباب بلوزداد", status: "processing", competition: "الرابطة المحترفة", renderedUrl: null, publications: [] }),
    reel({ id: "demo-5", title: "لقطة الشوط الثاني", homeTeam: "ليفربول", awayTeam: "أرسنال", status: "partial", scheduledFor: olderSlot, renderedUrl: "", publications: publications("demo-5", "failed", olderSlot), error: "Facebook نجح؛ Instagram يحتاج تدخلاً." }),
    reel({ id: "demo-6", title: "أبرز فرص اللقاء", homeTeam: "مانشستر سيتي", awayTeam: "تشيلسي", status: "queued", durationSeconds: null, publications: [] }),
  ];
  return {
    demo: true,
    paused: false,
    timezone: TIMEZONE,
    publishTimes: times,
    lastSyncAt: isoOffset(-0.4),
    nextSlot,
    stats: { publishedToday: day(previousSlot) === day(now) ? 1 : 0, ready: 1, scheduled: 2, issues: 1 },
    reels,
    activity: [
      { id: "a1", jobType: "publish", status: "success", details: { message: "اكتمل نشر الريل على المنصتين" }, startedAt: isoOffset(-1.1), finishedAt: isoOffset(-1) },
      { id: "a2", jobType: "montage", status: "success", details: { message: "مونتاج عمودي 9:16 بصوت موحّد" }, startedAt: isoOffset(-2.1), finishedAt: isoOffset(-2) },
      { id: "a3", jobType: "sync", status: "success", details: { message: "تم العثور على 3 لقطات موثقة" }, startedAt: isoOffset(-0.5), finishedAt: isoOffset(-0.4) },
      { id: "a4", jobType: "publish", status: "partial", details: { message: "تم حفظ نجاح Facebook وفشل Instagram منفصلًا" }, startedAt: isoOffset(-0.3), finishedAt: isoOffset(-0.2) },
    ],
    setup: {
      ...publicSetup(),
      database: true,
      ffmpeg: true,
      publicHttps: true,
      rightsConfirmed: true,
      facebook: true,
      instagram: true,
      providers: [
        { name: "Highlightly", configured: true, mode: "RapidAPI · match clips" },
        { name: "ScoreBat", configured: true, mode: "API · direct MP4 only" },
      ],
    },
  };
}
