import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb, hasDatabase, isDemoMode } from "@/db";
import { publicSetup } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  let database = false;
  let error: string | null = null;
  if (isDemoMode()) database = true;
  else if (hasDatabase()) {
    try { await getDb().execute(sql`select 1`); database = true; }
    catch (caught) { error = caught instanceof Error ? caught.message : "database error"; }
  }
  const setup = publicSetup();
  const ready = database && (isDemoMode() || (setup.publicHttps && setup.rightsConfirmed));
  return NextResponse.json({ status: ready ? "ok" : "degraded", demo: isDemoMode(), database, error, setup: { publicHttps: setup.publicHttps, rightsConfirmed: setup.rightsConfirmed, facebook: setup.facebook, instagram: setup.instagram } }, { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
