# KOROVA — معاينة ريل اللاعبين

هذه الحزمة تنشئ **معاينة يدوية فقط** للفيديو الحالي. لا تنشر، ولا تفعّل الجدولة، ولا تغيّر أي ملف خاص بالأخبار. الأرقام في cards.json لقطة محفوظة وليست أرقاماً حية؛ لا تستخدمها للنشر دون تحديثها والتحقق من مصدرها. الفيديو يستخدم صوراً من Getty وموقع إعلامي وموسيقى مرجعية؛ حقوق إعادة استعمالها ورفعها لم تُتحقق، فلا ترفع هذه الأصول إلى مستودع عام ولا تنشرها حتى تتوفر التراخيص. الصورة القديمة لفولكروغ مع دورتموند وليست بريمن.

## الإضافة إلى GitHub
بعد التحقق من حقوق رفع الملفات، انسخ مجلد `records-preview/` والملف `.github/workflows/records-preview.yml` إلى المستودع، وأضف قواعد `.gitignore` إلى ملف المشروع الموجود بدلاً من استبداله. افتح Actions ثم Records - manual preview only ثم Run workflow؛ نزّل الفيديو من Artifacts. لا يتطلب أي توكنات Meta، ولا يلمس workflow الأخبار.

## تشغيل محلي
على Linux: ثبّت Python 3 وFFmpeg وخطوط DejaVu، ثم `pip install Pillow numpy` (يجب أن يدعم Pillow مكتبة libraqm للعربية)، وشغّل `bash records-preview/render.sh`. الملف ينتج في `records-preview/output/`.

## حدود مهمة
- هذا المسار لا يربط إحصائيات FotMob الحية ولا يجلب صوراً رسمية تلقائياً ولا يجهّز النشر المجدول. لا يُفعّل ريلين يومياً. هذه تحتاج عملاً إضافياً وربطاً آمناً واختباراً قبل الاعتماد.
- توجد صورة واحدة محددة لكل لاعب في هذه المعاينة؛ لا توجد مكتبة صور ديناميكية. شرط الصورة يمنع البناء إذا فقدت صورة من البطاقات الخمس، لكنه لا يتحقق آلياً من هويتها أو ترخيصها.
- نصوص التحليل هي تحرير للمعاينة ويجب تدقيقها مع الإحصائيات قبل النشر. لا تحفظ رموز Meta في GitHub.
- الروابط المرجعية للتحليل: مانشستر سيتي https://www.mancity.com/features/erling-haaland-special-feature/ ؛ برشلونة https://www.fcbarcelona.com/en/news/4442868/raphinha-injury-news/amp ؛ البوندسليغا https://www.bundesliga.com/en/bundesliga/news/werder-bremen-strengthen-attack-west-ham-niclas-fullkrug-38653 ؛ الدوري الفرنسي https://ligue1.com/en/articles/l1_article_5646-26-27-preview-1-aj-auxerre .
