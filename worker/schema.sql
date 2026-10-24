CREATE TABLE IF NOT EXISTS reels (
  id text PRIMARY KEY,
  provider text NOT NULL,
  provider_key text NOT NULL,
  source_url text,
  video_source_url text,
  rendered_url text,
  thumbnail_url text,
  title text NOT NULL,
  caption text NOT NULL DEFAULT '',
  home_team text NOT NULL,
  away_team text NOT NULL,
  competition text NOT NULL,
  match_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  rights_confirmed boolean NOT NULL DEFAULT false,
  license_note text NOT NULL DEFAULT '',
  scheduled_for timestamptz,
  duration_seconds numeric,
  width integer,
  height integer,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  content_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reels_provider_key_unique UNIQUE (provider, provider_key)
);

CREATE TABLE IF NOT EXISTS publications (
  id text PRIMARY KEY,
  reel_id text NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  platform text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  external_id text,
  container_id text,
  permalink text,
  error text,
  attempts integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT publication_reel_platform_unique UNIQUE (reel_id, platform)
);

CREATE TABLE IF NOT EXISTS job_runs (
  id text PRIMARY KEY,
  job_type text NOT NULL,
  status text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS job_requests (
  id text PRIMARY KEY,
  job_type text NOT NULL,
  reel_id text,
  status text NOT NULL DEFAULT 'pending',
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS app_settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reels_status_schedule_idx ON reels(status, scheduled_for);
CREATE INDEX IF NOT EXISTS publications_reel_status_idx ON publications(reel_id, status);
CREATE INDEX IF NOT EXISTS job_runs_started_idx ON job_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS job_requests_pending_idx ON job_requests(status, created_at);
