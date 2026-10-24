"use client";
/* eslint-disable @next/next/no-img-element */

import { AnimatePresence, motion } from "framer-motion";
import {
  Activity, AlertCircle, ArrowUpLeft, BadgeCheck, CalendarClock, Check, CheckCircle2,
  ChevronLeft, Circle, Clapperboard, Clock3, CloudDownload, Database, Facebook,
  Film, Gauge, Instagram, KeyRound, Layers3, Library, LoaderCircle, LockKeyhole,
  Pause, Play, RefreshCw, Search, Settings2, ShieldCheck, Sparkles, TimerReset,
  Video, WandSparkles, X, Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DashboardData, ReelView } from "@/lib/types";

type Filter = "all" | "scheduled" | "ready" | "published" | "issues";
type PendingAction = { action: string; reelId?: string } | null;

const statusLabels: Record<string, string> = {
  queued: "فالطابور", processing: "مونتاج جاري", ready: "واجد", scheduled: "مبرمج",
  publishing: "كينشر", partial: "نشر جزئي", published: "تم النشر", failed: "مشكل",
};
const statusArabic: Record<string, string> = { published: "منشور", pending: "يستنى", processing: "جاري", failed: "فشل", skipped: "متخطى" };
const filters: { id: Filter; label: string }[] = [
  { id: "all", label: "الكل" }, { id: "scheduled", label: "مبرمج" }, { id: "ready", label: "واجد" },
  { id: "published", label: "منشور" }, { id: "issues", label: "يحتاج تدخل" },
];

function formatDate(value: string | null, timezone: string, withDay = true) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ar-DZ", { timeZone: timezone, ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}
function formatTime(value: string | null, timezone: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("ar-DZ", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}
function localDateKey(value: Date | string, timezone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}
function timeAgo(value: string | null) {
  if (!value) return "—";
  const minutes = Math.max(0, Math.round((Date.now() - +new Date(value)) / 60_000));
  if (minutes < 2) return "درك";
  if (minutes < 60) return `من ${minutes} د`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `من ${hours} سا` : `من ${Math.round(hours / 24)} يوم`;
}
function platform(reel: ReelView, name: "facebook" | "instagram") {
  return reel.publications.find((item) => item.platform === name);
}
function activityMessage(item: DashboardData["activity"][number]) {
  return String(item.details.message || item.details.error || item.details.reason || (item.jobType === "sync" ? `${Number(item.details.added || 0)} لقطات جديدة دخلو الطابور` : item.jobType === "montage" ? "اكتملت دورة المونتاج" : "اكتملت دورة النشر"));
}

export function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");
  const [preview, setPreview] = useState<ReelView | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyValue, setKeyValue] = useState(() => typeof window !== "undefined" ? sessionStorage.getItem("reels_admin_key") || "" : "");
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);
  const [activeNav, setActiveNav] = useState("overview");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4500);
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.hint ? `${body.error} — ${body.hint}` : body.error || "تعذر جلب البيانات");
      setData(body);
      setError("");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "تعذر جلب البيانات"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => refresh(true), 0);
    const timer = setInterval(() => refresh(true), 30_000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [refresh]);

  const execute = useCallback(async (action: string, reelId: string | undefined, key: string) => {
    setBusy(action + (reelId || ""));
    try {
      const response = await fetch("/api/actions", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-key": key }, body: JSON.stringify({ action, reelId }) });
      const body = await response.json();
      if (response.status === 401) { setKeyOpen(true); throw new Error(body.error); }
      if (!response.ok) throw new Error(body.error || "الإجراء ما تكمّلش");
      notify(body.message || "تسجّل الطلب");
      if (body.demo && action === "toggle_pause") setData((current) => current ? { ...current, paused: !current.paused } : current);
      else await refresh(true);
    } catch (caught) { notify(caught instanceof Error ? caught.message : "وقع مشكل"); }
    finally { setBusy(""); }
  }, [notify, refresh]);

  const runAction = useCallback((action: string, reelId?: string) => {
    if (data && !data.demo && !keyValue) { setPendingAction({ action, reelId }); setKeyOpen(true); return; }
    execute(action, reelId, keyValue);
  }, [data, keyValue, execute]);

  const submitKey = () => {
    sessionStorage.setItem("reels_admin_key", keyValue);
    setKeyOpen(false);
    if (pendingAction) execute(pendingAction.action, pendingAction.reelId, keyValue);
    setPendingAction(null);
  };

  const filtered = useMemo(() => (data?.reels || []).filter((reel) => {
    const matchesFilter = filter === "all" || (filter === "issues" ? ["failed", "partial"].includes(reel.status) : filter === "scheduled" ? ["scheduled", "publishing"].includes(reel.status) : reel.status === filter);
    const haystack = `${reel.title} ${reel.homeTeam} ${reel.awayTeam} ${reel.competition}`.toLowerCase();
    return matchesFilter && haystack.includes(search.trim().toLowerCase());
  }), [data, filter, search]);

  if (loading && !data) return <DashboardSkeleton />;
  if (error && !data) return <div className="fatal-screen"><div className="fatal-card"><Database size={34} /><h1>اللوحة ما قدرتش تتصل</h1><p>{error}</p><button className="button primary" onClick={() => refresh()}><RefreshCw size={17} />عاود المحاولة</button></div></div>;
  if (!data) return null;

  const setupChecks = [data.setup.rightsConfirmed, data.setup.publicHttps, data.setup.facebook, data.setup.instagram, data.setup.ffmpeg === true, data.setup.providers.some((provider) => provider.configured)];
  const setupReady = setupChecks.filter(Boolean).length;
  const today = localDateKey(new Date(), data.timezone);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Clapperboard size={25} /></div><div><strong>KOROVA</strong><span>REELS STUDIO</span></div></div>
        <div className="sidebar-caption">نظام الأخبار، نسخة الفيديو.</div>
        <nav className="side-nav">
          {[{ id: "overview", label: "نظرة عامة", icon: Gauge }, { id: "library", label: "مكتبة الريلز", icon: Library }, { id: "automation", label: "الأتمتة", icon: Zap }, { id: "activity", label: "سجل النشاط", icon: Activity }].map((item) => <a key={item.id} href={`#${item.id}`} className={activeNav === item.id ? "active" : ""} onClick={() => setActiveNav(item.id)}><item.icon size={19} /><span>{item.label}</span>{item.id === "library" && <b>{data.reels.length}</b>}</a>)}
        </nav>
        <div className="sidebar-spacer" />
        <div className="quota-card"><div className="quota-top"><span>الهدف اليومي</span><CalendarClock size={17} /></div><div className="quota-value"><strong>2</strong><span>ريلز / يوم</span></div><div className="quota-track"><i style={{ width: `${Math.min(100, data.stats.publishedToday / 2 * 100)}%` }} /></div><small>{data.publishTimes[0]} <span>•</span> {data.publishTimes[1]}</small></div>
        <div className="auto-state"><span className={`live-dot ${data.paused ? "paused" : ""}`} /><div><strong>{data.paused ? "النشر متوقف" : "الأتمتة خدّامة"}</strong><small>{data.demo ? "وضع المعاينة" : "VPS worker + PostgreSQL"}</small></div></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">مساحة العمل / الريلزات</p><h1>مركز الريلزات</h1><p className="topbar-sub">كل مباراة عندها قصة. إحنا نرتّبوها وننشروها.</p></div>
          <div className="top-actions">
            <button className="icon-button refresh-button" onClick={() => refresh()} title="تحديث البيانات"><RefreshCw size={18} className={loading ? "spin" : ""} /></button>
            <button className="button secondary pause-button" onClick={() => runAction("toggle_pause")} disabled={Boolean(busy)}>{data.paused ? <Play size={17} /> : <Pause size={17} />}{data.paused ? "رجّع النشر" : "وقّف مؤقتًا"}</button>
            <button className="button primary" onClick={() => runAction("sync")} disabled={Boolean(busy)}>{busy === "sync" ? <LoaderCircle size={17} className="spin" /> : <CloudDownload size={17} />}جلب لقطات</button>
          </div>
        </header>

        {data.demo && <div className="demo-banner"><Sparkles size={17} /><span><strong>وضع المعاينة:</strong> البيانات تجريبية وما كاين حتى نشر حقيقي. على VPS اربط API المرخّص وMeta من <code>.env</code>.</span></div>}
        {error && <div className="inline-error"><AlertCircle size={17} />{error}<button onClick={() => refresh()}>تحديث</button></div>}

        <section id="overview" className="hero-card">
          <div className="hero-copy"><div className="hero-badge"><span className="live-dot" /> أوتوماتيك <i /> مرتان في اليوم</div><h2>من الملعب…<br /><em>للفيد والريلز.</em></h2><p>لقطات مباريات حقيقية، مونتاج عمودي، ونشر منظّم على صفحاتك.</p><div className="hero-promises"><span><ShieldCheck size={15} />مصادر مرخّصة</span><span><Layers3 size={15} />بلا تكرار</span><span><Film size={15} />بلا Stock</span></div></div>
          <div className="next-reel-card"><div className="next-label"><span>الريل الجاي</span><TimerReset size={19} /></div><div className="next-time">{data.nextSlot ? formatTime(data.nextSlot, data.timezone) : "—"}<small>{data.nextSlot ? formatDate(data.nextSlot, data.timezone).split("،")[0] : "الطابور يحتاج لقطات"}</small></div><div className="next-platforms"><span><Facebook size={17} />Facebook</span><span><Instagram size={17} />Instagram</span></div><div className="next-footer"><Clock3 size={14} />{data.paused ? "النشر متوقف مؤقتًا" : `حسب توقيت ${data.timezone.replace("_", " ")}`}</div></div>
          <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
        </section>

        <section className="stats-grid">
          <StatCard icon={BadgeCheck} label="تنشروا اليوم" value={`${data.stats.publishedToday}/2`} note="ريلز مكتمل على Facebook" tone="mint" />
          <StatCard icon={WandSparkles} label="واجدين للمونتاج/النشر" value={data.stats.ready} note="جاهز بلا تدخل" tone="violet" />
          <StatCard icon={CalendarClock} label="فالجدول" value={data.stats.scheduled} note={`موعدين: ${data.publishTimes.join(" و ")}`} tone="blue" />
          <StatCard icon={AlertCircle} label="يحتاجوا تدخل" value={data.stats.issues} note="الأخطاء ما تضيعش" tone="amber" />
        </section>

        <div className="content-grid">
          <div className="primary-column">
            <section className="panel schedule-panel"><SectionHeading icon={CalendarClock} title="برنامج اليوم" subtitle="ريل واحد في كل موعد، حتى مع عودة الخدمة بعد انقطاع" /><div className="schedule-grid">{data.publishTimes.map((slot, index) => {
              const reel = data.reels.find((item) => item.scheduledFor && localDateKey(item.scheduledFor, data.timezone) === today && formatTime(item.scheduledFor, data.timezone) === slot);
              return <div className={`schedule-slot ${reel ? "filled" : ""}`} key={slot}><div className="slot-number">0{index + 1}</div><div className="slot-info"><span className="slot-time"><Clock3 size={15} />{slot}</span><h3>{reel?.title || "الخانة مفتوحة"}</h3><p>{reel ? `${reel.homeTeam} × ${reel.awayTeam}` : "الـworker يعمرها بأول ريل واجد"}</p></div><span className={`status-pill ${reel?.status || "empty"}`}>{reel ? statusLabels[reel.status] || reel.status : "يستنى"}</span></div>;
            })}</div></section>

            <section id="library" className="panel library-panel"><div className="library-head"><SectionHeading icon={Library} title="مكتبة الريلز" subtitle={`${data.reels.length} عناصر • التحديث كل 30 ثانية`} /><div className="search-box"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="قلّب على مباراة…" aria-label="بحث في الريلز" /></div></div><div className="filter-row">{filters.map((item) => <button key={item.id} className={filter === item.id ? "active" : ""} onClick={() => setFilter(item.id)}>{item.label}{item.id === "issues" && data.stats.issues > 0 && <b>{data.stats.issues}</b>}</button>)}</div><div className="reel-list">{filtered.length ? filtered.map((reel, index) => <ReelRow key={reel.id} reel={reel} timezone={data.timezone} index={index} onPreview={() => setPreview(reel)} onRetry={() => runAction("retry", reel.id)} busy={busy === `retry${reel.id}`} />) : <div className="empty-state"><Film size={30} /><h3>ما لقينا حتى ريل هنا</h3><p>بدّل الفلتر ولا اجلب لقطات جديدة من المصدر.</p></div>}</div></section>
          </div>

          <div className="secondary-column">
            <section id="automation" className="panel automation-panel"><SectionHeading icon={Zap} title="خط الأتمتة" subtitle="من المصدر حتى للنشر" /><div className="pipeline-list"><PipelineStep icon={CloudDownload} title="جلب موثّق" detail={data.setup.providers.filter((p) => p.configured).map((p) => p.name).join(" + ") || "API غير مضبوط"} ok={data.setup.providers.some((p) => p.configured)} /><PipelineStep icon={ShieldCheck} title="تحقق المباراة" detail="فريقان، مسابقة وتاريخ حديث" ok /><PipelineStep icon={WandSparkles} title="مونتاج FFmpeg" detail="9:16 • صوت موحّد • 45 ث" ok={data.setup.ffmpeg === true} unknown={data.setup.ffmpeg == null} /><PipelineStep icon={CalendarClock} title="زوج مواعيد" detail={data.publishTimes.join("  /  ")} ok /><PipelineStep icon={Instagram} title="نشر مستقل" detail="Facebook وInstagram بلا تكرار" ok={data.setup.facebook && data.setup.instagram} last /></div></section>

            <section id="settings" className="panel setup-panel"><div className="setup-title-row"><SectionHeading icon={Settings2} title="قبل أول نشر" subtitle={`${setupReady}/6 خطوات واجدين`} /><span className="setup-count">{setupReady}/6</span></div><div className="setup-progress"><i style={{ width: `${setupReady / 6 * 100}%` }} /></div><div className="check-list"><SetupCheck label="ترخيص إعادة الرفع مؤكّد" ok={data.setup.rightsConfirmed} /><SetupCheck label="رابط فيديو عمومي HTTPS" ok={data.setup.publicHttps} /><SetupCheck label="Facebook Page متصل" ok={data.setup.facebook} /><SetupCheck label="Instagram Business متصل" ok={data.setup.instagram} /><SetupCheck label="FFmpeg على الـVPS" ok={data.setup.ffmpeg === true} unknown={data.setup.ffmpeg == null} /><SetupCheck label="API مباريات مرخّص" ok={data.setup.providers.some((p) => p.configured)} /></div>{setupReady < 6 && <p className="setup-hint"><LockKeyhole size={14} />الأسرار تتحط في <code>.env</code> على السيرفر، ماشي في اللوحة.</p>}</section>

            <section className="panel provider-panel"><SectionHeading icon={Database} title="مصادر اللقطات" subtitle="Embed فقط ≠ حق إعادة رفع" />{data.setup.providers.map((provider) => <div className="provider-row" key={provider.name}><div className={`provider-logo ${provider.name.toLowerCase()}`}>{provider.name[0]}</div><div><strong>{provider.name}</strong><small>{provider.mode}</small></div><span className={provider.configured ? "configured" : "not-configured"}>{provider.configured ? "مربوط" : "ناقص"}</span></div>)}<div className="no-stock"><Film size={15} /><span>الطابور يبقى فارغ إلا ما كانش مقطع مباراة صالح. <strong>ما نعوضوش بـStock.</strong></span></div></section>
          </div>
        </div>

        <section id="activity" className="panel activity-panel"><SectionHeading icon={Activity} title="آخر النشاطات" subtitle={data.lastSyncAt ? `آخر مزامنة ${timeAgo(data.lastSyncAt)}` : "أول مزامنة بعد ما يشتغل الـworker"} /><div className="activity-list">{data.activity.length ? data.activity.slice(0, 6).map((item) => <div className="activity-item" key={item.id}><span className={`activity-icon ${item.status}`}>{item.status === "failed" ? <AlertCircle size={17} /> : item.jobType === "sync" ? <CloudDownload size={17} /> : item.jobType === "montage" ? <WandSparkles size={17} /> : <Check size={17} />}</span><div><strong>{activityMessage(item)}</strong><small>{item.jobType === "sync" ? "مزامنة المصادر" : item.jobType === "montage" ? "مونتاج ومعالجة" : "نشر على المنصات"} • {timeAgo(item.finishedAt || item.startedAt)}</small></div><span className={`run-status ${item.status}`}>{item.status === "success" ? "تم" : item.status === "partial" ? "جزئي" : item.status === "failed" ? "فشل" : "جاري"}</span></div>) : <div className="empty-activity">النشاط يظهر بعد أول دورة للـworker.</div>}</div></section>

        <footer className="app-footer"><span><ShieldCheck size={15} />مونتاج للمحتوى المملوك أو المرخّص فقط؛ بلا إزالة Watermarks وبلا ضمان ضد قرارات المنصات.</span><button onClick={() => { setPendingAction(null); setKeyOpen(true); }}><KeyRound size={14} />مفتاح الإدارة</button></footer>
      </main>

      <nav className="mobile-nav">{[{ id: "overview", label: "الرئيسية", icon: Gauge }, { id: "library", label: "المكتبة", icon: Library }, { id: "automation", label: "الأتمتة", icon: Zap }, { id: "activity", label: "النشاط", icon: Activity }].map((item) => <a href={`#${item.id}`} key={item.id} className={activeNav === item.id ? "active" : ""} onClick={() => setActiveNav(item.id)}><item.icon size={19} /><span>{item.label}</span></a>)}</nav>

      <AnimatePresence>{preview && <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setPreview(null)}><motion.div className="preview-modal" initial={{ opacity: 0, y: 24, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20 }} onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setPreview(null)}><X size={20} /></button><div className="preview-video">{preview.renderedUrl ? <video src={preview.renderedUrl} poster={preview.thumbnailUrl || undefined} controls playsInline autoPlay /> : <div className="preview-placeholder"><Film size={42} /><p>المعاينة تتوفر بعد المونتاج</p></div>}</div><div className="preview-details"><span className={`status-pill ${preview.status}`}>{statusLabels[preview.status]}</span><h2>{preview.title}</h2><p>{preview.homeTeam} × {preview.awayTeam} • {preview.competition}</p><div className="next-platforms"><span><Facebook size={16} />{statusArabic[platform(preview, "facebook")?.status || "pending"]}</span><span><Instagram size={16} />{statusArabic[platform(preview, "instagram")?.status || "pending"]}</span></div></div></motion.div></motion.div>}</AnimatePresence>

      <AnimatePresence>{keyOpen && <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setKeyOpen(false)}><motion.form className="key-modal" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} onClick={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); submitKey(); }}><div className="key-icon"><KeyRound size={24} /></div><h2>مفتاح الإدارة</h2><p>دخّل <code>ADMIN_API_KEY</code> الموجود في السيرفر. يتخزن غير في هاد الجلسة.</p><input autoFocus type="password" value={keyValue} onChange={(event) => setKeyValue(event.target.value)} placeholder="••••••••••••••••" /><button className="button primary" type="submit" disabled={!keyValue}>تأكيد ومتابعة<ChevronLeft size={17} /></button></motion.form></motion.div>}</AnimatePresence>
      <AnimatePresence>{toast && <motion.div className="toast" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}><CheckCircle2 size={18} />{toast}<button onClick={() => setToast("")}><X size={15} /></button></motion.div>}</AnimatePresence>
    </div>
  );
}

function SectionHeading({ icon: Icon, title, subtitle }: { icon: typeof Activity; title: string; subtitle: string }) {
  return <div className="section-heading"><div className="section-icon"><Icon size={18} /></div><div><h2>{title}</h2><p>{subtitle}</p></div></div>;
}
function StatCard({ icon: Icon, label, value, note, tone }: { icon: typeof Activity; label: string; value: string | number; note: string; tone: string }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={20} /></div><div className="stat-copy"><span>{label}</span><strong>{value}</strong><small>{note}</small></div><ArrowUpLeft className="stat-arrow" size={16} /></div>;
}
function PipelineStep({ icon: Icon, title, detail, ok, unknown, last }: { icon: typeof Activity; title: string; detail: string; ok?: boolean; unknown?: boolean; last?: boolean }) {
  return <div className={`pipeline-step ${last ? "last" : ""}`}><div className={`pipeline-marker ${ok ? "ok" : "waiting"}`}>{ok ? <Check size={15} /> : <Icon size={15} />}</div><div><strong>{title}</strong><small>{detail}</small></div><span>{unknown ? "يتحقق" : ok ? "واجد" : "ناقص"}</span></div>;
}
function SetupCheck({ label, ok, unknown }: { label: string; ok: boolean; unknown?: boolean }) {
  return <div className="setup-check"><span className={ok ? "check-ok" : "check-wait"}>{ok ? <Check size={13} /> : <Circle size={11} />}</span><p>{label}</p><small>{unknown ? "غير معروف" : ok ? "واجد" : "يلزم"}</small></div>;
}
function ReelRow({ reel, timezone, index, onPreview, onRetry, busy }: { reel: ReelView; timezone: string; index: number; onPreview: () => void; onRetry: () => void; busy: boolean }) {
  const facebook = platform(reel, "facebook");
  const instagram = platform(reel, "instagram");
  return <motion.article className="reel-row" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * .035, .2) }}><div className={`reel-thumb ${reel.thumbnailUrl ? "has-image" : ""}`}>{reel.thumbnailUrl ? <img src={reel.thumbnailUrl} alt="" /> : <><span>{reel.homeTeam.slice(0, 1)}</span><i /><span>{reel.awayTeam.slice(0, 1)}</span><Video size={15} /></>}</div><div className="reel-main"><div className="reel-title-line"><h3>{reel.title}</h3><span className={`provider-tag ${reel.provider}`}>{reel.provider === "scorebat" ? "ScoreBat" : reel.provider === "highlightly" ? "Highlightly" : reel.provider}</span></div><p>{reel.homeTeam} <b>×</b> {reel.awayTeam}<span>•</span>{reel.competition}</p><div className="reel-meta"><span><Clock3 size={13} />{reel.scheduledFor ? formatDate(reel.scheduledFor, timezone) : "ما تبرمجش"}</span>{reel.durationSeconds && <span><Film size={13} />{Math.round(reel.durationSeconds)} ث</span>}</div>{reel.error && <div className="reel-error"><AlertCircle size={13} />{reel.error}</div>}</div><div className="reel-publish-state"><span className={`status-pill ${reel.status}`}>{statusLabels[reel.status] || reel.status}</span><div className="platform-states"><span className={facebook?.status || "pending"} title={`Facebook: ${facebook?.error || facebook?.status || "pending"}`}><Facebook size={14} />{statusArabic[facebook?.status || "pending"]}</span><span className={instagram?.status || "pending"} title={`Instagram: ${instagram?.error || instagram?.status || "pending"}`}><Instagram size={14} />{statusArabic[instagram?.status || "pending"]}</span></div></div><div className="reel-actions">{reel.renderedUrl && <button onClick={onPreview} title="معاينة"><Play size={16} /></button>}{["failed", "partial"].includes(reel.status) && <button onClick={onRetry} title="إعادة المحاولة" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}</button>}</div></motion.article>;
}
function DashboardSkeleton() {
  return <div className="skeleton-shell"><div className="skeleton-sidebar" /><div className="skeleton-main"><div className="skeleton-line short" /><div className="skeleton-line" /><div className="skeleton-hero" /><div className="skeleton-stats">{[1, 2, 3, 4].map((item) => <div key={item} />)}</div><div className="skeleton-panels"><div /><div /></div></div></div>;
}
