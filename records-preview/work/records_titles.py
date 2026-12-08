"""Editorial headlines from confirmed card facts, not a clock-based rotation."""
import hashlib

TOPIC_COPY = {
    'messi-91': ('كيف تراكمت أهداف ميسي في عام واحد؟', 'ميسي · حصيلة سنة ميلادية'),
    'shane-long-769': ('كم استغرق أسرع هدف في الدوري الإنجليزي؟', 'أسرع البدايات في البريميرليغ'),
    'yashin-1963': ('كيف دخل حارس مرمى سجل الكرة الذهبية؟', 'ليف ياشين · الكرة الذهبية'),
    'ronaldo-ucl-5': ('ماذا تقول أرقام رونالدو في دوري الأبطال؟', 'محطات من مسيرته الأوروبية'),
    'milan-58': ('ميلان وأرسنال: ماذا تقول سلاسل اللاهزيمة؟', 'مقارنة بين سلسلتين في الدوري'),
    'united-treble-1999': ('مانشستر يونايتد: ماذا حدث في الدقائق الأخيرة؟', 'نهائي دوري الأبطال · 1999'),
    'ceni-131': ('كيف تحوّل حارس مرمى إلى هدّاف؟', 'روجيريو سيني · أهداف حارس'),
    'madjer-1987': ('كيف ترك رابح ماجر بصمته في النهائي؟', 'نهائي كأس أوروبا · 1987'),
    'algeria-2009-sudan': ('من أم درمان إلى المونديال: ماذا تقول الأرقام؟', 'محطات من مشاركات الجزائر وتأهلها'),
}


def cover_title(title):
    return str(title).replace('؟', '').strip()


def live_copy(league, kind, cards, season=''):
    scorers = kind == 'scorers'
    metric = 'الأهداف' if scorers else 'التمريرات الحاسمة'
    try:
        scores = [int(c['n']) for c in cards]
    except (ValueError, TypeError, KeyError):
        scores = []
    gap = scores[0] - scores[1] if len(scores) > 1 and all(n > 0 for n in scores) and scores == sorted(scores, reverse=True) else None
    if scorers:
        candidates = {
            0: (f'من يتقاسم صدارة الهدافين في {league}؟', f'تعادل في الصدارة: هدافو {league}'),
            1: (f'سباق متقارب بين هدافي {league}', f'كيف تبدو صدارة الهدافين في {league}؟'),
        }
        fallback = (f'من يتصدر قائمة الهدافين في {league}؟', f'ما ترتيب هدافي {league}؟')
    else:
        candidates = {
            0: (f'من يتقاسم صدارة صناعة الأهداف في {league}؟', f'تعادل في الصدارة: صنّاع أهداف {league}'),
            1: (f'سباق متقارب بين صنّاع الأهداف في {league}', f'ما ترتيب صانعي الأهداف في {league}؟'),
        }
        fallback = (f'من يتصدر صناعة الأهداف في {league}؟', f'صنّاع الأهداف في {league}: كيف جاء الترتيب؟')
    choices = candidates.get(gap, fallback)
    seed = f'{league}|{kind}|{scores}'
    index = hashlib.sha256(seed.encode()).digest()[0] % len(choices)
    deck_parts = [f'الترتيب حسب {metric}'] + ([season] if season else [])
    return choices[index], ' · '.join(deck_parts)


def topic_copy(topic):
    item = TOPIC_COPY.get(topic.get('id'))
    if item:
        return item
    # An unreviewed bank entry may expose its result in the archival title.
    subject = ' '.join(str(topic.get('cover_subject') or '').split())
    if not subject or any(ch.isdigit() for ch in subject):
        raise RuntimeError('documented topic needs a reviewed headline and non-spoiler context')
    return f'{subject}: ماذا تقول الأرقام؟', 'موضوع موثّق من أرشيف كرة القدم'
