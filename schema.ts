import { boolean, integer, jsonb, numeric, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const reels = pgTable("reels", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  providerKey: text("provider_key").notNull(),
  sourceUrl: text("source_url"),
  videoSourceUrl: text("video_source_url"),
  renderedUrl: text("rendered_url"),
  thumbnailUrl: text("thumbnail_url"),
  title: text("title").notNull(),
  caption: text("caption").notNull().default(""),
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  competition: text("competition").notNull(),
  matchAt: timestamp("match_at", { withTimezone: true }).notNull(),
  status: text("status").notNull().default("queued"),
  rightsConfirmed: boolean("rights_confirmed").notNull().default(false),
  licenseNote: text("license_note").notNull().default(""),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
  durationSeconds: numeric("duration_seconds"),
  width: integer("width"),
  height: integer("height"),
  error: text("error"),
  attempts: integer("attempts").notNull().default(0),
  contentHash: text("content_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("reels_provider_key_unique").on(table.provider, table.providerKey),
]);

export const publications = pgTable("publications", {
  id: text("id").primaryKey(),
  reelId: text("reel_id").notNull().references(() => reels.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  status: text("status").notNull().default("pending"),
  externalId: text("external_id"),
  containerId: text("container_id"),
  permalink: text("permalink"),
  error: text("error"),
  attempts: integer("attempts").notNull().default(0),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("publication_reel_platform_unique").on(table.reelId, table.platform),
]);

export const jobRuns = pgTable("job_runs", {
  id: text("id").primaryKey(),
  jobType: text("job_type").notNull(),
  status: text("status").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const jobRequests = pgTable("job_requests", {
  id: text("id").primaryKey(),
  jobType: text("job_type").notNull(),
  reelId: text("reel_id"),
  status: text("status").notNull().default("pending"),
  result: jsonb("result").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
