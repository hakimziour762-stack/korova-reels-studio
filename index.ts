import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { reelsPool?: Pool };

export function hasDatabase() {
  return Boolean(process.env.DATABASE_URL);
}

export function isDemoMode() {
  return process.env.DEMO_MODE === "1" || process.env.DEMO_MODE === "true";
}

export function getPool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  if (!globalForDb.reelsPool) {
    globalForDb.reelsPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 6,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: process.env.DATABASE_SSL === "1" ? { rejectUnauthorized: false } : undefined,
    });
  }
  return globalForDb.reelsPool;
}

export function getDb() {
  return drizzle(getPool(), { schema });
}
