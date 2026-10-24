export type Platform = "facebook" | "instagram";
export type PublicationStatus = "pending" | "processing" | "published" | "failed" | "skipped";

export type PublicationView = {
  platform: Platform;
  status: PublicationStatus;
  externalId: string | null;
  permalink: string | null;
  error: string | null;
  attempts: number;
  publishedAt: string | null;
};

export type ReelView = {
  id: string;
  provider: string;
  title: string;
  caption: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  matchAt: string;
  status: string;
  rightsConfirmed: boolean;
  licenseNote: string;
  scheduledFor: string | null;
  renderedUrl: string | null;
  thumbnailUrl: string | null;
  durationSeconds: number | null;
  error: string | null;
  attempts: number;
  createdAt: string;
  publications: PublicationView[];
};

export type ActivityView = {
  id: string;
  jobType: string;
  status: string;
  details: Record<string, unknown>;
  startedAt: string;
  finishedAt: string | null;
};

export type DashboardData = {
  demo: boolean;
  paused: boolean;
  timezone: string;
  publishTimes: string[];
  lastSyncAt: string | null;
  nextSlot: string | null;
  stats: {
    publishedToday: number;
    ready: number;
    scheduled: number;
    issues: number;
  };
  reels: ReelView[];
  activity: ActivityView[];
  setup: {
    database: boolean;
    ffmpeg: boolean | null;
    publicHttps: boolean;
    rightsConfirmed: boolean;
    facebook: boolean;
    instagram: boolean;
    providers: { name: string; configured: boolean; mode: string }[];
  };
};
