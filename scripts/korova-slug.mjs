/** سlug لاتيني لمقالات كوروفا. ما يزيدش «كوروفا» — القالب يزيدها. */

const NAMES = [
  ["حمداني", "hemdani"], ["توغو", "togo"], ["الجزائر", "algeria"], ["الخضر", "algeria"],
  ["غويري", "gouiri"], ["أمورة", "amoura"], ["مازا", "maza"], ["شايبي", "chaibi"],
  ["بن سبعيني", "bensebaini"], ["حاج موسى", "hadj-moussa"], ["بوداوي", "boudaoui"],
  ["بن طالب", "bentaleb"], ["ماندي", "mandi"], ["آيت نوري", "ait-nouri"], ["ايت نوري", "ait-nouri"],
  ["تيتراوي", "titraoui"], ["حجام", "hadjam"], ["بلغالي", "belghali"], ["غدجميس", "ghedjemis"],
  ["زرقان", "zorgane"], ["ربياش", "rebbach"], ["عزي", "azzi"], ["بلومي", "belloumi"],
  ["زيدان", "zidane"], ["ماستيل", "mastil"], ["بنبوت", "benbot"], ["بن بوت", "benbot"],
  ["اتحاد العاصمة", "usma"], ["مولودية", "mca"], ["شباب بلوزداد", "crb"], ["القبائل", "jsk"],
  ["برشلونة", "barcelona"], ["ريال مدريد", "real-madrid"], ["اتلتيكو", "atletico"],
  ["ليفربول", "liverpool"], ["مانشستر سيتي", "man-city"], ["مانشستر يونايتد", "man-utd"],
  ["بايرن", "bayern"], ["باريس", "psg"], ["مارسيليا", "marseille"], ["مرسيليا", "marseille"],
  ["سان جيرمان", "psg"], ["ارسنال", "arsenal"], ["أرسنال", "arsenal"], ["تشيلسي", "chelsea"],
  ["دورتموند", "dortmund"], ["ليفركوزن", "leverkusen"], ["لانس", "lens"], ["نيس", "nice"],
  ["فينورد", "feyenoord"],
  ["سافاج", "savage"], ["بيتربورو", "peterborough"], ["يسلي", "yesli"], ["ياحي", "yahi"],
  ["فريدل", "friedel"], ["شروزبري", "shrewsbury"], ["ماميلودي", "sundowns"], ["سونداونس", "sundowns"],
  ["نابولي", "napoli"], ["لاتسيو", "lazio"], ["نوتنغهام", "forest"], ["فورست", "forest"],
  ["ايتو", "eto"], ["إيتو", "eto-o"], ["بيا", "weah"], ["كان", "kane"],
  ["تصفيات", "qualifiers"], ["قائمة", "squad"], ["منتخب", "nt"],
  ["انتقال", "transfer"], ["ميركاتو", "transfer"], ["تحليل", "tactics"],
  ["سوبر", "supercup"], ["كأس", "cup"],
];

const AR = {
  ا: "a", أ: "a", إ: "i", آ: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh",
  د: "d", ذ: "dh", ر: "r", ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "zh",
  ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w",
  ي: "y", ى: "a", ة: "a", ء: "", ئ: "y", ؤ: "w", ڤ: "v", گ: "g",
};

const STOP = new Set("في على من الى إلى عن مع هذا هذه ذلك تلك بعد قبل بين حتى ليس لا ما قد تم يتم كان كانت يكون تكون التي الذي الذين ضد امام أمام خلال نحو غير كل بعض اي أي او أو ثم ف و ب ك ال يستدعي لاعبا لمواجهتي ملف تاريخي المسيرة المحطات القصة الموثقة ينفي تأثير عمله الإعلامي نتائج يتوج بكأس وينال ينضم للمنتخب الجزائري لأول مرة أسرار التكتيك كيف صنع بديلان الفارق الدوري الممتاز".split(" "));

export function fileFromUrl(url) {
  try {
    const p = new URL(url).pathname;
    const m = p.match(/\/20\d\d\/\d\d\/([^/?#]+)$/);
    return (m ? m[1] : p.split("/").pop() || "").toLowerCase();
  } catch {
    return "";
  }
}

export function needsPermalinkFix(url) {
  const f = fileFromUrl(url).replace(/\.html$/, "");
  if (!f) return false;
  if (/^blog-post(_\d+)?$/.test(f)) return true;
  if (/^\d+$/.test(f)) return true;
  if (/^\d+-\d+$/.test(f)) return true;
  return false;
}

export function slugFromTitle(title) {
  let t = String(title || "")
    .replace(/^كوروفا[:\s]*/i, "")
    .replace(/Korova:\s*/i, "")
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
  return slug;
}
