import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
let pool;

export function getPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the worker");
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 4,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: process.env.DATABASE_SSL === "1" ? { rejectUnauthorized: false } : undefined,
    });
  }
  return pool;
}

export const query = (text, values = []) => getPool().query(text, values);

export async function ensureSchema() {
  const schemaPath = fileURLToPath(new URL("./schema.sql", import.meta.url));
  await query(await readFile(schemaPath, "utf8"));
}

export async function closeDb() {
  if (pool) await pool.end();
  pool = undefined;
}

export async function setSetting(key, value) {
  await query(
    `INSERT INTO app_settings(key, value, updated_at) VALUES($1, $2, now())
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=now()`,
    [key, String(value)],
  );
}

export async function getSetting(key, fallback = null) {
  const result = await query("SELECT value FROM app_settings WHERE key=$1", [key]);
  return result.rows[0]?.value ?? fallback;
}

export async function withWorkerLock(fn) {
  const client = await getPool().connect();
  try {
    const locked = await client.query("SELECT pg_try_advisory_lock(72419631) AS locked");
    if (!locked.rows[0]?.locked) return { skipped: true };
    try { return await fn(client); }
    finally { await client.query("SELECT pg_advisory_unlock(72419631)"); }
  } finally {
    client.release();
  }
}

export async function recordRun(jobType, fn) {
  const id = crypto.randomUUID();
  await query("INSERT INTO job_runs(id, job_type, status, details) VALUES($1,$2,'running','{}')", [id, jobType]);
  try {
    const details = await fn();
    const state = details?.outcome === "partial" ? "partial" : details?.outcome === "failed" ? "failed" : "success";
    await query("UPDATE job_runs SET status=$3, details=$2, finished_at=now() WHERE id=$1", [id, JSON.stringify(details ?? {}), state]);
    return details;
  } catch (error) {
    const details = { error: safeError(error) };
    await query("UPDATE job_runs SET status='failed', details=$2, finished_at=now() WHERE id=$1", [id, JSON.stringify(details)]);
    throw error;
  }
}

export function safeError(error) {
  let raw = error instanceof Error ? error.message : String(error);
  if (error?.uncertain && !raw.startsWith("UNCERTAIN:")) raw = `UNCERTAIN: ${raw}`;
  return raw
    .replace(/(access_token=|authorization["']?\s*[:=]\s*["']?)[^\s&"']+/gi, "$1[redacted]")
    .replace(/(rapidapi-key["']?\s*[:=]\s*["']?)[^\s&"']+/gi, "$1[redacted]")
    .slice(0, 1200);
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
