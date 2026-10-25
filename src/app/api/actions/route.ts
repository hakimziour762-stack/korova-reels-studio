import { NextRequest, NextResponse } from "next/server";
import { getDb, isDemoMode } from "@/db";
import { appSettings, jobRequests } from "@/db/schema";
import { isAuthorized } from "@/lib/auth";
import { requestWorkerDispatch } from "@/lib/worker-dispatch";

export const dynamic = "force-dynamic";
const ACTIONS = new Set(["sync", "process", "publish", "retry", "toggle_pause"]);

export async function POST(request: NextRequest) {
  if (!isDemoMode() && !isAuthorized(request)) return NextResponse.json({ error: "مفتاح الإدارة غير صحيح أو مفقود." }, { status: 401 });
  let body: { action?: string; reelId?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "JSON غير صالح." }, { status: 400 }); }
  const action = body.action || "";
  if (!ACTIONS.has(action)) return NextResponse.json({ error: "إجراء غير معروف." }, { status: 400 });
  if (action === "retry" && (!body.reelId || !/^[a-zA-Z0-9_-]{3,80}$/.test(body.reelId))) {
    return NextResponse.json({ error: "reelId غير صالح." }, { status: 400 });
  }
  if (isDemoMode()) return NextResponse.json({ ok: true, demo: true, message: action === "toggle_pause" ? "محاكاة: تغيّرت حالة الإيقاف." : "محاكاة فقط: في VPS سيتنفذ الإجراء عبر الطابور." });
  try {
    const db = getDb();
    if (action === "toggle_pause") {
      const current = await db.select().from(appSettings);
      const paused = current.find((row) => row.key === "publishing_paused")?.value === "1";
      const value = paused ? "0" : "1";
      await db.insert(appSettings).values({ key: "publishing_paused", value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
      return NextResponse.json({ ok: true, paused: !paused, message: !paused ? "توقّف النشر مؤقتًا. الجلب والمونتاج يستمران." : "رجع النشر التلقائي للخدمة." });
    }
    const id = crypto.randomUUID();
    await db.insert(jobRequests).values({ id, jobType: action, reelId: body.reelId ?? null });
    const dispatch = await requestWorkerDispatch();
    const message = dispatch.dispatched
      ? "تسجّل الطلب وانطلقت دورة الـworker في GitHub Actions."
      : action === "publish"
        ? "تسجّل طلب النشر للمواعيد المستحقة؛ يتنفذ في الدورة الجاية."
        : "تسجّل الطلب؛ الـworker يلتقطو في الدورة الجاية.";
    return NextResponse.json({ ok: true, requestId: id, dispatch: dispatch.dispatched, message }, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Action failed" }, { status: 500 });
  }
}
