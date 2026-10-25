# Korova Reels Studio

تطبيق **ريلزين يوميًا** بنفس فكرة Pipeline الأخبار: جلب، تحقق، طابور، مونتاج، جدولة، نشر مستقل على Facebook وInstagram، وسجل أخطاء.

> **مهم:** المعاينة التي تشتغل بـ`DEMO_MODE=1` بياناتها تجريبية ولا تنشر شيئًا. النشر الحقيقي لا يعمل إلا بعد ربط API مرخّص، تأكيد حق إعادة الرفع، HTTPS عام، ومفاتيح Meta في بيئة التشغيل.

## ما الذي يفعله؟

- يقبل لقطات مباريات حقيقية من **Highlightly** و/أو **ScoreBat** وفق normalized adapters.
- يشترط فريقين مختلفين، مسابقة، تاريخ مباراة حديث، ومقطع **MP4 مباشر**.
- لا يحوّل YouTube أو embed إلى تنزيل، ولا يستعمل Pexels/Pixabay أو أي Stock.
- يتحقق من الصوت والمدة، ثم يعمل مونتاج **1080×1920 / 9:16** مع عناوين وصوت موحّد عبر FFmpeg.
- يملأ موعدين فقط يوميًا، افتراضيًا **12:00 و20:00** بتوقيت `Africa/Algiers`، بريل واحد في كل موعد.
- ينشر كل منصة بسجل مستقل: نجاح Facebook محفوظ حتى لو فشل Instagram، وإعادة المحاولة لا تعيد نشر المنصة الناجحة.
- ينشئ سجل منع تكرار `(provider, provider_key)` وأيضًا SHA-256 للفيديو بعد التنزيل.
- يوقف إعادة المحاولة العمياء عندما تكون نتيجة طلب Graph غير مؤكدة بسبب timeout، لتفادي النشر المزدوج.

**لا يحتوي التطبيق على إزالة شعارات أو Watermarks.** المونتاج هو قصّ عمودي، تنظيم مقاطع، عناوين وانتقالات لمحتوى مملوك أو مرخّص إعادة نشره. لا يمكن ضمان قبول Meta أو عدم الحظر.

## التشغيل المجاني بلا VPS: Netlify + Neon + GitHub Actions

هذا المسار يحافظ على نفس اللوحة والمونتاج والطابور، لكنه يقسّم التشغيل إلى:

- **Netlify Free:** لوحة Next.js وواجهات API ورابط HTTPS.
- **Neon Free:** PostgreSQL وObject Storage للفيديوهات والصور المصغرة.
- **GitHub Actions:** تشغيل `worker/index.mjs` بوضع `WORKER_ONCE=1`، مع FFmpeg وجدولة ونشر. لا توجد خدمة دائمة ولا Docker مطلوب.

الفيديو الناتج يُرفع إلى bucket عام للقراءة في Neon ويُحفظ كرابط HTTPS مباشر؛ لذلك تستطيع Meta جلبه دون الاعتماد على قرص Netlify المؤقت. الفيديوهات الخاصة بالريلز المنشورة على المنصتين تُحذف من التخزين بعد `MEDIA_RETENTION_DAYS=30` افتراضيًا للبقاء داخل المساحة المجانية، مع بقاء بيانات النشر والروابط الخارجية في قاعدة البيانات.

**حدود مهمة:** الدقائق والتخزين والـbandwidth محدودة، وGitHub قد يؤخر الجدولة. بلوغ حد مجاني يمكن أن يوقف بعض الوظائف حتى الدورة التالية؛ هذا ليس ضمانًا لاستضافة إنتاجية غير محدودة. ولا يتغير شرط ترخيص اللقطات وحق التعديل وإعادة الرفع.

دليل الإعداد الكامل والمتغيرات موجود في [FREE_HOSTING.md](./FREE_HOSTING.md). لا تفعّل `KOROVA_WORKER_ENABLED=1` ولا `AUTO_PUBLISH=1` قبل إكمال الأسرار ومراجعة أول مونتاج.

## التشغيل السريع على VPS / Docker

### 1) المتطلبات

- VPS عليه Docker وDocker Compose.
- اسم نطاق يشير إلى السيرفر، وHTTPS. Meta يجب أن يستطيع جلب الفيديو عموميًا.
- API مباريات عندك حق تعاقدي في **التعديل وإعادة الرفع**، وليس مجرد مشاهدة embed.
- Facebook Page وInstagram Business/Creator مربوطان، مع access tokens وصلاحيات النشر المناسبة.

### 2) الإعداد

```bash
cp .env.example .env
# ولّد كلمات سر وقواعد إدارة قوية:
openssl rand -hex 32
nano .env
```

أهم القيم:

```dotenv
POSTGRES_PASSWORD=كلمة-سر-قوية
ADMIN_API_KEY=مفتاح-إدارة-طويل-وعشوائي
PUBLIC_BASE_URL=https://reels.example.com
APP_TIMEZONE=Africa/Algiers
REEL_PUBLISH_TIMES=12:00,20:00
AUTO_PUBLISH=0

# لا تضع 1 إلا بعد التأكد من العقد/الترخيص
MATCH_REUPLOAD_AUTHORIZED=1
MATCH_LICENSE_NOTE=مرجع العقد أو الترخيص الذي يسمح بالتعديل وإعادة الرفع

HIGHLIGHTLY_API_KEY=...
SCOREBAT_API_KEY=...

FB_PAGE_ID=...
FB_PAGE_ACCESS_TOKEN=...
IG_USER_ID=...
IG_ACCESS_TOKEN=...
```

ابدأ بـ`AUTO_PUBLISH=0` لتجربة الجلب والمونتاج بلا نشر. بعد مراجعة أول فيديو وصحة الرابط العام، بدّلها إلى `1` وأعد تشغيل الـworker.

### 3) التشغيل

```bash
docker compose up -d --build
docker compose logs -f worker
docker compose ps
```

الواجهة تكون على المنفذ `3000` افتراضيًا. الجداول تنشأ تلقائيًا عند بداية الـworker من `worker/schema.sql`.

### 4) HTTPS عبر Caddy

مثال `Caddyfile` على نفس VPS:

```caddy
reels.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

ثم:

```bash
caddy run
curl -I https://reels.example.com/api/health
```

`PUBLIC_BASE_URL` يجب أن يطابق النطاق العام. مسار الفيديو يدعم `HEAD` وHTTP `Range` لأن Meta قد يجلب الملف على أجزاء. لا تضع حماية Basic Auth أمام `/api/media/`؛ وإلا لن تستطيع Meta تحميل الريل. حافظ على حماية إجراءات الإدارة بـ`ADMIN_API_KEY`.

## المعاينة المحلية بدون نشر

```bash
npm ci
DEMO_MODE=1 npm run dev
```

أو بعد build:

```bash
DEMO_MODE=1 npm start
```

كل أزرار الإجراءات في Demo ترجع رسالة محاكاة ولا تتصل بمصادر أو Meta.

## منطق الجدولة ومنع التكرار

- `REEL_PUBLISH_TIMES` يجب أن يحتوي **موعدين مختلفين بالضبط**؛ الـworker يرفض صيغة أخرى.
- كل موعد يستقبل ريلًا واحدًا كحد أقصى.
- يوجد أيضًا سقف فعلي لريلزين في اليوم المحلي، حتى لو رجعت الخدمة بعد انقطاع ووجدت مواعيد فائتة.
- إذا كان ريل منشورًا على منصة واحدة، يسمح النظام بإكمال المنصة الأخرى دون احتسابه ريلًا جديدًا.
- `AUTO_PUBLISH=0` أو زر **وقّف مؤقتًا** يوقفان النشر؛ الجلب والمونتاج يمكن أن يستمرا.
- `publish` اليدوي من اللوحة ينفذ **المواعيد المستحقة فقط**، وليس زر نشر إجباري خارج القواعد.

## ملاحظات المصادر

- Highlightly: القبول يشترط `type=VERIFIED` و`category=match-highlights` أو `goal-clip`، مع metadata كاملة وMP4 مباشر.
- ScoreBat: بعض الخطط ترجع embeds فقط. هذه الحالة **تُتخطى**؛ وجود API key لا يعني حق إعادة الرفع ولا وجود ملف قابل للمونتاج.
- إذا كان شكل استجابة خطتك مختلفًا، خذ عينة JSON من مزودك وحدّث `worker/providers.mjs` بدل تخمين الحقول.
- لا توجد أي خطة fallback إلى Stock أو فيديوهات عامة. إذا لم توجد لقطة صالحة يبقى الموعد فارغًا.

## أوامر الصيانة

```bash
# حالة الخدمات
docker compose ps
# سجل النشر والمونتاج
docker compose logs --tail=200 worker
# إعادة تشغيل الـworker بعد تعديل .env
docker compose restart worker
# إيقاف كامل
docker compose down
# إيقاف مع حذف قاعدة البيانات والفيديوهات — خطير
docker compose down -v
```

الفيديوهات في volume اسمه `reel_data` وقاعدة البيانات في `postgres_data`. خذ نسخًا احتياطية منهما قبل الترقية أو الحذف.

## الاختبارات

```bash
npm test
npm run test:ffmpeg
npm run typecheck
npm run lint
npm run build
node --check worker/index.mjs
```

اختبارات المصادر وMeta mocked: لا تتصل بـMeta ولا تنشر. أمر `test:ffmpeg` يولّد فيديو اختبار محلي ويشغّل المونتاج فعليًا ثم يحذف الملفات؛ يحتاج FFmpeg وffprobe. أما النشر الحقيقي فيحتاج VPS وإعداداتك، ولا يتم ادعاء نجاحه من Demo.

لاختبار PostgreSQL الحقيقي، استعمل قاعدة **مخصصة للاختبار فقط** لأن السكريبت يفرّغ الجداول:

```bash
DATABASE_URL='postgresql://user:password@127.0.0.1:5432/reels_test' \
ALLOW_TEST_DATABASE_RESET=1 \
npm run test:db
```

يرفض السكريبت العمل إذا لم يكن اسم القاعدة يحتوي `test` أو لم تضع `ALLOW_TEST_DATABASE_RESET=1`. يغطي migration، الجدولة، سقف اليوم، منع تكرار المنصة الناجحة، إعادة استخدام Instagram container، dedup والـadvisory lock.

## بنية مختصرة

- `src/app/` — لوحة Next.js وواجهات API والـmedia Range handler.
- `src/components/dashboard.tsx` — لوحة التحكم العربية.
- `src/db/schema.ts` — مخطط Drizzle المستخدم في الواجهة.
- `worker/index.mjs` — خدمة الـworker أو دورة one-shot لـGitHub Actions، مع advisory lock.
- `worker/providers.mjs` — محولا المصادر والتحقق من المباريات.
- `worker/ffmpeg.mjs` — التنزيل الآمن، ffprobe والمونتاج.
- `worker/storage.mjs` — رفع MP4/JPG إلى Neon Object Storage وحذف الوسائط المنتهية.
- `worker/pipeline.mjs` — الطابور، الجدولة، سقف اليوم والنشر المستقل.
- `worker/meta.mjs` — Facebook Reels وInstagram Graph مع حفظ container IDs.
- `.github/workflows/reels-worker.yml` — الجدولة والتشغيل اليدوي للـworker المجاني.
- `netlify.toml` — إعداد بناء Next.js على Netlify.
- `tests/` — الجدولة، DST، المصادر، التخزين، منع إعادة النشر وإعادة استخدام Instagram container.
