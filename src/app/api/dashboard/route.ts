import { desc, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, isDemoMode } from "@/db";
import { appSettings, jobRuns, publications, reels } from "@/db/schema";
import { getDemoDashboard } from "@/lib/demo-data";
import { publicSetup, PUBLISH_TIMES, TIMEZONE } from "@/lib/config";
import type { ActivityView, DashboardData, PublicationView, ReelView } from "@/lib/types";

export const dynamic = "force-dynamic";

function localDay(value: Date | string, timezone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}

type ReportedSetup = {
  publicHttps?: boolean;
  rightsConfirmed?: boolean;
  facebook?: boolean;
  instagram?: boolean;
  highlightly?: boolean;
  scorebat?: boolean;
};

function parseReportedSetup(value?: string): ReportedSetup {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as ReportedSetup : {};
  } catch {
    return {};
  }
}

export async function GET() {
  if (isDemoMode()) return NextResponse.json(getDemoDashboard());
  try {
    const db = getDb();
    const reelRows = await db.select().from(reels).orderBy(desc(reels.createdAt)).limit(40);
    const publicationRows = reelRows.length
      ? await db.select().from(publications).where(inArray(publications.reelId, reelRows.map((reel) => reel.id)))
      : [];
    const activityRows = await db.select().from(jobRuns).orderBy(desc(jobRuns.startedAt)).limit(10);
    const settingRows = await db.select().from(appSettings);
    const settings = Object.fromEntries(settingRows.map((row) => [row.key, row.value]));
    const today = localDay(new Date(), TIMEZONE);

    const reelViews: ReelView[] = reelRows.map((reel) => ({
      id: reel.id,
      provider: reel.provider,
      title: reel.title,
      caption: reel.caption,
      homeTeam: reel.homeTeam,
      awayTeam: reel.awayTeam,
      competition: reel.competition,
      matchAt: reel.matchAt.toISOString(),
      status: reel.status,
      rightsConfirmed: reel.rightsConfirmed,
      licenseNote: reel.licenseNote,
      scheduledFor: reel.scheduledFor?.toISOString() ?? null,
      renderedUrl: reel.renderedUrl,
      thumbnailUrl: reel.thumbnailUrl,
      durationSeconds: reel.durationSeconds == null ? null : Number(reel.durationSeconds),
      error: reel.error,
      attempts: reel.attempts,
      createdAt: reel.createdAt.toISOString(),
      publications: publicationRows.filter((pub) => pub.reelId === reel.id).map((pub): PublicationView => ({
        platform: pub.platform === "instagram" ? "instagram" : "facebook",
        status: (["pending", "processing", "published", "failed", "skipped"].includes(pub.status) ? pub.status : "failed") as PublicationView["status"],
        externalId: pub.externalId,
        permalink: pub.permalink,
        error: pub.error,
        attempts: pub.attempts,
        publishedAt: pub.publishedAt?.toISOString() ?? null,
      })),
    }));

    const activity: ActivityView[] = activityRows.map((row) => ({
      id: row.id,
      jobType: row.jobType,
      status: row.status,
      details: row.details,
      startedAt: row.startedAt.toISOString(),
      finishedAt: row.finishedAt?.toISOString() ?? null,
    }));
    const next = reelViews.filter((reel) => reel.scheduledFor && new Date(reel.scheduledFor) > new Date() && ["ready", "scheduled", "partial"].includes(reel.status)).sort((a, b) => +new Date(a.scheduledFor!) - +new Date(b.scheduledFor!))[0];
    const baseSetup = publicSetup();
    const reported = parseReportedSetup(settings.worker_setup);
    const data: DashboardData = {
      demo: false,
      paused: settings.publishing_paused === "1",
      timezone: TIMEZONE,
      publishTimes: PUBLISH_TIMES.length === 2 ? PUBLISH_TIMES : ["12:00", "20:00"],
      lastSyncAt: activity.find((row) => row.jobType === "sync")?.finishedAt ?? null,
      nextSlot: next?.scheduledFor ?? null,
      stats: {
        publishedToday: publicationRows.filter((pub) => pub.status === "published" && pub.publishedAt && localDay(pub.publishedAt, TIMEZONE) === today && pub.platform === "facebook").length,
        ready: reelViews.filter((reel) => reel.status === "ready").length,
        scheduled: reelViews.filter((reel) => reel.status === "scheduled" || (reel.scheduledFor && new Date(reel.scheduledFor) > new Date() && reel.status === "ready")).length,
        issues: reelViews.filter((reel) => ["failed", "partial"].includes(reel.status)).length,
      },
      reels: reelViews,
      activity,
      setup: {
        ...baseSetup,
        publicHttps: reported.publicHttps ?? baseSetup.publicHttps,
        rightsConfirmed: reported.rightsConfirmed ?? baseSetup.rightsConfirmed,
        facebook: reported.facebook ?? baseSetup.facebook,
        instagram: reported.instagram ?? baseSetup.instagram,
        providers: baseSetup.providers.map((provider) => {
          const key = provider.name.toLowerCase();
          const configured = key === "highlightly" ? reported.highlightly : key === "scorebat" ? reported.scorebat : undefined;
          return { ...provider, configured: configured ?? provider.configured };
        }),
        ffmpeg: settings.ffmpeg_ok == null ? null : settings.ffmpeg_ok === "1",
      },
    };
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Database unavailable", hint: "شغّل خدمة worker مرة واحدة لإنشاء الجداول، وتحقق من DATABASE_URL." }, { status: 503 });
  }
}
