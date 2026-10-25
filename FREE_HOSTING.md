# الاستضافة المجانية: Netlify + Neon + GitHub Actions

هذا الدليل يشغّل المشروع **بلا VPS وبلا تثبيت أدوات على الـPC**. لا يعني ذلك موارد غير محدودة: راقب دقائق Actions، أرصدة Netlify، ومساحة/transfer في Neon.

> لا تضع أي Token أو كلمة سر في ملفات المستودع أو في الشات. الأسرار توضع فقط في **GitHub Actions Secrets** أو **Netlify Environment variables**.

## 1) مكونات التشغيل

| المكون | دوره |
|---|---|
| Netlify | Next.js، اللوحة العربية، API، رابط HTTPS |
| Neon PostgreSQL | الطابور، منع التكرار، سجلات النشر والإعدادات |
| Neon Object Storage | ملفات MP4 وJPG العامة للقراءة التي تجلبها Meta |
| GitHub Actions | FFmpeg، جلب اللقطات، المونتاج، الجدولة والنشر |

الـworker لا يبقى قيد التشغيل؛ `.github/workflows/reels-worker.yml` يشغّله بوضع `WORKER_ONCE=1` في دورات قصيرة. لا تُرفع الفيديوهات كـGitHub Artifacts، حتى لا تُستهلك مساحة Actions المجانية.

## 2) إعداد Neon

1. أنشئ حسابًا مجانيًا في [Neon](https://neon.tech/)؛ الخطة المجانية لا تطلب بطاقة.
2. أنشئ Project في منطقة تدعم Object Storage. **AWS Europe (Frankfurt) / `aws-eu-central-1`** مناسب، أو إحدى المناطق المذكورة في [توثيق Neon](https://neon.com/docs/storage/get-started).
3. أنشئ قاعدة باسم `reels` واحتفظ بالرابطين من Neon:
   - **Direct connection string** للـworker في GitHub؛ يحافظ على دلالة `pg_advisory_lock` المانعة لتداخل الدورات.
   - **Pooled connection string** للوحة على Netlify؛ مناسب لاتصالات serverless.

   الرابطان يشيران لنفس قاعدة البيانات وكلاهما سري، لكن لا تستبدل رابط الـworker المباشر بالـpooler.
4. من فرع قاعدة البيانات الرئيسي، افتح **Object storage** وأنشئ Bucket:
   - الاسم: `korova-reels`
   - الوصول: `public_read`

   القراءة العامة لازمة لأن Meta تجلب الفيديو من خارج التطبيق. لا تضع في هذا الـbucket أي أسرار أو ملفات خاصة.
5. انسخ `s3_endpoint` و`region` من إعدادات Storage:
   - `AWS_ENDPOINT_URL_S3` = قيمة `s3_endpoint`
   - `AWS_REGION` = قيمة `region`
6. أنشئ Credential بصلاحيتي `storage:read` و`storage:write`:
   - `token_id` يوضع في `AWS_ACCESS_KEY_ID`
   - `s3_secret_access_key` يوضع في `AWS_SECRET_ACCESS_KEY`

لا تستعمل Neon API key مكان S3 secret؛ الحقول مختلفة.

## 3) أسرار GitHub Actions

افتح المستودع ثم **Settings → Secrets and variables → Actions → Secrets → New repository secret** وأضف:

| Secret | القيمة |
|---|---|
| `DATABASE_URL` | **Direct** PostgreSQL connection string من Neon للـworker |
| `AWS_ACCESS_KEY_ID` | `token_id` الخاص بـStorage credential |
| `AWS_SECRET_ACCESS_KEY` | `s3_secret_access_key` |
| `HIGHLIGHTLY_API_KEY` | مفتاح المزود إن كنت تستعمله |
| `SCOREBAT_API_KEY` | مفتاح المزود إن كنت تستعمله |
| `FB_PAGE_ACCESS_TOKEN` | Token صفحة Facebook للنشر |
| `FB_ACCESS_TOKEN` | بديل اختياري حسب إعداد Meta عندك |
| `IG_ACCESS_TOKEN` | Token حساب Instagram |
| `IG_BUSINESS_ACCESS_TOKEN` | بديل اختياري حسب إعداد Meta عندك |

لا تحتاج ملء مزود لا تستعمله، لكن يلزم مزود واحد على الأقل يرجع **MP4 مباشرًا** ويمنحك حق التعديل وإعادة الرفع.

## 4) متغيرات GitHub Actions

من تبويب **Variables → New repository variable** أضف القيم التالية. ابدأ بالقيم الآمنة التي تمنع النشر:

| Variable | قيمة البداية |
|---|---|
| `KOROVA_WORKER_ENABLED` | `0` ثم غيّرها إلى `1` بعد إكمال الإعداد |
| `PUBLIC_BASE_URL` | رابط Netlify النهائي، مثل `https://korova-reels.netlify.app` |
| `APP_TIMEZONE` | `Africa/Algiers` |
| `REEL_PUBLISH_TIMES` | `12:00,20:00` |
| `SYNC_INTERVAL_MINUTES` | `120` |
| `AUTO_PUBLISH` | `0` أثناء الاختبار؛ `1` فقط بعد المراجعة |
| `QUEUE_TARGET` | `6` |
| `MAX_MATCH_AGE_HOURS` | `72` |
| `REEL_MAX_SECONDS` | `45` |
| `REQUIRE_AUDIO` | `true` |
| `MATCH_PROVIDERS` | `highlightly,scorebat` أو المزود الذي تستعمله فقط |
| `MATCH_REUPLOAD_AUTHORIZED` | `0`؛ لا تجعلها `1` إلا مع ترخيص يسمح بالتعديل وإعادة الرفع |
| `MATCH_LICENSE_NOTE` | مرجع الترخيص؛ فارغ حتى تتأكد من الحقوق |
| `MEDIA_BUCKET` | `korova-reels` |
| `AWS_ENDPOINT_URL_S3` | Storage endpoint من Neon |
| `AWS_REGION` | Storage region من Neon |
| `META_GRAPH_VERSION` | `v26.0` أو الإصدار المدعوم في تطبيق Meta |
| `FB_PAGE_ID` | معرف الصفحة |
| `IG_USER_ID` | معرف Instagram Business/Creator |
| `HIGHLIGHTLY_RAPIDAPI_HOST` | `football-highlights-api.p.rapidapi.com` عند استعمال هذا المزود |
| `SCOREBAT_FEED_URL` | اختياري؛ اتركه غير مضاف لاستعمال المسار الافتراضي |
| `IG_GRAPH_HOST` | اختياري؛ اتركه غير مضاف إلا إذا احتاجه إعدادك |

`KOROVA_WORKER_ENABLED=0` يمنع دورات الجدولة من استهلاك الدقائق قبل الجاهزية. و`AUTO_PUBLISH=0` يوقف النشر حتى لو اشتغل الجلب والمونتاج.

## 5) نشر اللوحة على Netlify

1. من [Netlify](https://app.netlify.com/) اختر **Add new project → Import an existing project**.
2. اربط GitHub واختر المستودع الخاص وفرع `main`.
3. يقرأ Netlify `netlify.toml`؛ لا تغيّر build command ولا تثبّت adapter يدويًا.
4. قبل التشغيل الحقيقي أضف **Environment variables** التالية:

| Variable | القيمة |
|---|---|
| `DATABASE_URL` | **Pooled** connection string من Neon للوحة؛ ضعه كقيمة سرية |
| `DATABASE_SSL` | `1` |
| `DEMO_MODE` | `0` |
| `ADMIN_API_KEY` | مفتاح إدارة طويل وعشوائي تحتفظ به أنت |
| `APP_TIMEZONE` | `Africa/Algiers` |
| `REEL_PUBLISH_TIMES` | `12:00,20:00` |
| `PUBLIC_BASE_URL` | رابط الموقع النهائي على Netlify |
| `MEDIA_STORAGE_DRIVER` | `neon` |
| `MEDIA_BUCKET` | `korova-reels` |
| `AWS_ENDPOINT_URL_S3` | نفس Storage endpoint؛ لا حاجة لوضع S3 secret في Netlify |

إذا ظهرت حالة المصادر/Meta في اللوحة قبل أول دورة worker على أنها غير مكتملة، هذا متوقع. بعد أول دورة يكتب الـworker حالة الإعداد الفعلية في قاعدة البيانات وتحدّث اللوحة نفسها دون نسخ Tokens إلى Netlify.

### تشغيل أزرار اللوحة فورًا — اختياري

بدون هذا الربط، تُحفظ طلبات الأزرار في قاعدة البيانات وينفذها الـworker في الدورة المجدولة التالية. لتسريعها:

1. أنشئ GitHub Personal Access Token محدودًا لهذا المستودع فقط وبصلاحية **Actions: Read and write** ثم **Contents: Read** إذا طلبها GitHub.
2. أضف في Netlify:
   - `GITHUB_ACTIONS_TOKEN`: الـToken كقيمة سرية.
   - `GITHUB_REPOSITORY`: مثل `hakimziour762-stack/korova-reels-studio`.
   - `GITHUB_WORKFLOW_REF`: `main`.

لا تضع هذا الـToken في GitHub Actions Secrets الخاصة بالـworker؛ هو مطلوب فقط في Netlify لإرسال `workflow_dispatch`.

## 6) الاختبار الآمن ثم التشغيل

1. تأكد أن `KOROVA_WORKER_ENABLED=0` و`AUTO_PUBLISH=0` و`MATCH_REUPLOAD_AUTHORIZED=0` في البداية.
2. افتح `https://YOUR-SITE.netlify.app/api/health` ثم اللوحة.
3. بعد ضبط الأسرار والمتغيرات، غيّر `KOROVA_WORKER_ENABLED=1`.
4. من GitHub **Actions → Korova reels worker → Run workflow** شغّل أول دورة يدويًا.
5. راجع سجل الدورة وقاعدة البيانات واللوحة. لا تتجاهل خطأ حقوق أو MP4 أو Storage.
6. للاختبار مع لقطات مرخّصة فعلًا، ضع `MATCH_REUPLOAD_AUTHORIZED=1` و`MATCH_LICENSE_NOTE` الصحيحين، وأبقِ `AUTO_PUBLISH=0` حتى تتم مراجعة أول فيديو.
7. افتح رابط MP4 العام وتأكد أنه يعمل مع `HEAD` وRange. بعد ضبط Meta ومراجعة الحقوق والفيديو، غيّر `AUTO_PUBLISH=1`.

لا يوجد في هذا الإعداد اختبار نشر حقيقي تلقائي؛ أي نشر على Facebook/Instagram يحدث فقط عندما تفعّله أنت وتتوفر الشروط.

## 7) الجدولة والتنظيف والحدود

- موعدا النشر يبقيان **12:00 و20:00** بتوقيت `Africa/Algiers`، مع سقف ريلزين مختلفين يوميًا.
- دورات إضافية عند `12:07/12:27/12:47` و`20:07/20:27/20:47` تسمح بالنشر وإعادة المحاولة.
- دورات الصيانة كل ساعتين في الساعات الفردية تتولى المزامنة والمونتاج. GitHub قد يؤخر schedule تحت الضغط؛ الموعد ليس ضمانًا للدقيقة نفسها.
- تُحذف ملفات الوسائط للريلز المنشور على المنصتين بعد 30 يومًا. تبقى قاعدة البيانات وروابط المنشورات، لكن معاينة الفيديو القديم تختفي.
- غيّر `MEDIA_RETENTION_DAYS` في `.github/workflows/reels-worker.yml` فقط إذا راقبت المساحة والـtransfer.
- الحد المجاني ليس عقد توفر دائم. إذا اقتربت الدقائق أو المساحة أو الأرصدة من النفاد، أوقف `KOROVA_WORKER_ENABLED` أو قلل الدورات بدل انتظار توقف مفاجئ.
