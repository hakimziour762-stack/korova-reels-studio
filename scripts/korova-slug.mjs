/** سlug لاتيني لمقالات كوروفا. ما يزيدش «كوروفا» — القالب يزيدها.
 * الوصفي (فيه حرف لاتيني وماشي blog-post/نتيجة/سنة) يُترك.
 */

const NAMES = [
  ["مانشستر يونايتد", "man-utd"], ["مانشستر سيتي", "man-city"], ["باريس سان جيرمان", "psg"],
  ["ريال مدريد", "real-madrid"], ["أتلتيكو مدريد", "atletico"], ["اتلتيكو مدريد", "atletico"],
  ["بايرن ميونخ", "bayern"], ["بوروسيا دورتموند", "dortmund"], ["نوتنغهام فورست", "forest"],
  ["دوري الأمم الأوروبية", "nations-league"], ["دوري الأمم", "nations-league"],
  ["أمم أفريقيا", "afcon"], ["أمم إفريقيا", "afcon"], ["أبطال أوروبا", "ucl"],
  ["أبطال أفريقيا", "caf-cl"], ["كأس العالم", "world-cup"], ["كوبا أمريكا", "copa"],
  ["الدوري الإنجليزي الممتاز", "premier-league"], ["الدوري الإسباني", "laliga"],
  ["الدوري الإيطالي", "serie-a"], ["الدوري الألماني", "bundesliga"], ["الدوري الفرنسي", "ligue1"],
  ["هدافو الدوري الفرنسي", "ligue1-scorers"], ["هدافو الدوري الإنجليزي", "pl-scorers"],
  ["هدافو الدوري الإسباني", "laliga-scorers"], ["هدافو الدوري الإيطالي", "seriea-scorers"],
  ["هدافو الدوري الألماني", "bundesliga-scorers"], ["أفضل لاعبين", "best-players"],
  ["اتحاد العاصمة", "usma"], ["شباب بلوزداد", "crb"], ["فنار باغجه", "fenerbahce"],
  ["حاج موسى", "hadj-moussa"], ["آيت نوري", "ait-nouri"], ["ايت نوري", "ait-nouri"],
  ["بن سبعيني", "bensebaini"], ["سان جيرمان", "psg"], ["برشلونة", "barcelona"],
  ["ليفربول", "liverpool"], ["ارسنال", "arsenal"], ["أرسنال", "arsenal"],
  ["تشيلسي", "chelsea"], ["توتنهام", "tottenham"], ["بايرن", "bayern"],
  ["دورتموند", "dortmund"], ["ليفركوزن", "leverkusen"], ["إنتر", "inter"],
  ["ميلان", "milan"], ["يوفنتوس", "juventus"], ["نابولي", "napoli"], ["روما", "roma"],
  ["لاتسيو", "lazio"], ["مارسيليا", "marseille"], ["مرسيليا", "marseille"],
  ["ليون", "lyon"], ["موناكو", "monaco"], ["لانس", "lens"], ["نيس", "nice"],
  ["فينورد", "feyenoord"], ["بورتو", "porto"], ["بنفيكا", "benfica"],
  ["الأهلي", "ahly"], ["الزمالك", "zamalek"], ["الترجي", "esperance"],
  ["الوداد", "wydad"], ["الرجاء", "raja"], ["مولودية", "mca"], ["القبائل", "jsk"],
  ["الهلال", "hilal"], ["النصر", "nassr"], ["الاتحاد", "ittihad"],
  ["ألمانيا", "germany"], ["صربيا", "serbia"], ["هولندا", "netherlands"],
  ["اليونان", "greece"], ["المغرب", "morocco"], ["مصر", "egypt"],
  ["تونس", "tunisia"], ["ليبيا", "libya"], ["الجزائر", "algeria"], ["الخضر", "algeria"],
  ["توغو", "togo"], ["إسبانيا", "spain"], ["إيطاليا", "italy"], ["فرنسا", "france"],
  ["بلجيكا", "belgium"], ["تركيا", "turkey"], ["التشيك", "czech"], ["إنجلترا", "england"],
  ["كرواتيا", "croatia"], ["النرويج", "norway"], ["ويلز", "wales"],
  ["البرتغال", "portugal"], ["الدنمارك", "denmark"], ["النمسا", "austria"],
  ["المجر", "hungary"], ["جورجيا", "georgia"], ["أوغندا", "uganda"],
  ["بوتسوانا", "botswana"], ["أنغولا", "angola"], ["جنوب السودان", "south-sudan"],
  ["نيجيريا", "nigeria"], ["السنغال", "senegal"], ["الكاميرون", "cameroon"],
  ["كوت ديفوار", "ivory-coast"], ["مالي", "mali"], ["غانا", "ghana"],
  ["البرازيل", "brazil"], ["الأرجنتين", "argentina"], ["أوروغواي", "uruguay"],
  ["الأوروغواي", "uruguay"], ["كولومبيا", "colombia"], ["اليابان", "japan"],
  ["اسكتلندا", "scotland"], ["أمريكا", "usa"], ["الولايات المتحدة", "usa"],
  ["غويري", "gouiri"], ["أمورة", "amoura"], ["مازا", "maza"], ["شايبي", "chaibi"],
  ["بوداوي", "boudaoui"], ["بن طالب", "bentaleb"], ["ماندي", "mandi"],
  ["تيتراوي", "titraoui"], ["حجام", "hadjam"], ["بلغالي", "belghali"],
  ["غدجميس", "ghedjemis"], ["زرقان", "zorgane"], ["ربياش", "rebbach"],
  ["عزي", "azzi"], ["بلومي", "belloumi"], ["حمداني", "hemdani"],
  ["زيدان", "zidane"], ["ماستيل", "mastil"], ["بنبوت", "benbot"], ["بن بوت", "benbot"],
  ["سافاج", "savage"], ["بيتربورو", "peterborough"], ["يسلي", "yesli"], ["ياحي", "yahi"],
  ["فريدل", "friedel"], ["شروزبري", "shrewsbury"], ["ماميلودي", "sundowns"],
  ["سونداونس", "sundowns"], ["ايتو", "eto"], ["إيتو", "eto-o"], ["بيا", "weah"],
  ["كان", "kane"], ["بيليه", "pele"], ["مارادونا", "maradona"], ["نادال", "nadal"],
  ["بوييت", "pouyet"], ["ماكجين", "mcginn"], ["دالجليش", "dalglish"],
  ["بوتشيتينو", "pochettino"], ["فيرنانديز", "fernandes"], ["شرقي", "cherki"],
  ["تصفيات", "qualifiers"], ["قائمة", "squad"], ["منتخب", "nt"],
  ["انتقال", "transfer"], ["ميركاتو", "transfer"], ["تحليل", "tactics"],
  ["سوبر", "supercup"], ["كأس", "cup"], ["ترتيب", "table"], ["أرقام", "stats"],
  ["هدافو", "scorers"], ["ملف", "profile"],
].sort((a, b) => b[0].length - a[0].length);

const AR = {
  ا: "a", أ: "a", إ: "i", آ: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh",
  د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "zh",
  ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w",
  ي: "y", ى: "a", ة: "a", ء: "", ئ: "y", ؤ: "w", ڤ: "v", گ: "g",
};

const STOP = new Set("في على من الى إلى عن مع هذا هذه ذلك تلك بعد قبل بين حتى ليس لا ما قد تم يتم كان كانت يكون تكون التي الذي الذين ضد امام أمام خلال نحو غير كل بعض اي أي او أو ثم ف و ب ك ال يستدعي لاعبا لمواجهتي ملف تاريخي المسيرة المحطات القصة الموثقة ينفي تأثير عمله الإعلامي نتائج يتوج بكأس وينال ينضم للمنتخب الجزائري لأول مرة أسرار التكتيك كيف صنع بديلان الفارق الدوري الممتاز تفوز على فاز فازت تعادل".split(" "));

export function fileFromUrl(url) {
  try {
    const p = new URL(url).pathname;
    const m = p.match(/\/20\d\d\/\d\d\/([^/?#]+)$/);
    return (m ? m[1] : p.split("/").pop() || "").toLowerCase();
  } catch {
    return "";
  }
}

export function permalinkKind(url) {
  const f = fileFromUrl(url).replace(/\.html$/, "");
  if (!f) return "empty";
  if (/^blog-post(_\d+)?$/.test(f)) return "blog-post";
  if (/^\d+$/.test(f)) return "numeric";
  if (/^\d+-\d+([_-][a-z0-9]+)*$/i.test(f)) return "score";
  if (/^(19|20)\d{2}(_\d+)*$/i.test(f)) return "year";
  if (!/[a-z]/i.test(f)) return "no-letter";
  return "descriptive";
}

export function needsPermalinkFix(url) {
  const k = permalinkKind(url);
  return k !== "descriptive" && k !== "empty";
}

export function slugFromTitle(title) {
  let t = String(title || "")
    .replace(/^كوروفا[:\s]*/i, "")
    .replace(/Korova:\s*/i, "")
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "")
    .trim();
  const hits = [];
  const used = new Set();
  for (const [ar, en] of NAMES) {
    if (t.includes(ar) && !used.has(en)) {
      hits.push(en);
      used.add(en);
      t = t.split(ar).join(" ");
    }
  }
  for (const w of t.match(/[A-Za-z][A-Za-z0-9]{2,}/g) || []) {
    const s = w.toLowerCase();
    if (used.has(s) || hits.length >= 5) continue;
    hits.push(s);
    used.add(s);
  }
  if (hits.length < 3) {
    const rest = t
      .split(/[^\p{L}\p{N}]+/u)
      .map((w) => w.trim())
      .filter((w) => w && !STOP.has(w) && w.length > 2);
    for (const w of rest) {
      if (hits.length >= 4) break;
      if (/^[a-zA-Z0-9]+$/.test(w)) continue;
      if (/^\d+$/.test(w)) continue;
      const s = [...w]
        .map((ch) => AR[ch] || "")
        .join("")
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 14);
      if (s.length < 4 || used.has(s)) continue;
      hits.push(s);
      used.add(s);
    }
  }
  let slug = hits.slice(0, 5).join("-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
  if (!slug || slug.length < 4) slug = "korova-post";
  if (/^\d+-\d+/.test(slug) || /^\d+$/.test(slug) || /^(19|20)\d{2}/.test(slug)) slug = "story-" + slug;
  return slug;
}
