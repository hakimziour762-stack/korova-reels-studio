import json, os
from pathlib import Path

stadium_source='UEFA / FIFA'
stadium_link='https://it.uefa.com/uefachampionsleague/history/winners/finals/'
quote_source='FIFA · 2024'
quote_link='https://www.fifa.com/en/tournaments/mens/worldcup/articles/johan-cruyff-tribute-netherlands-total-football-ajax-barcelona'
refs=['https://www.uefa.com/uefachampionsleague/news/029d-1ec35936bff7-722086a73dc1-1000--champions-league-performance-insights-liverpool-overcome/', 'https://www.uefa.com/uefachampionsleague/news/026d-135a2341dcad-6529391e42e4-1000--false-full-backs-and-full-backs-in-midfield/', 'https://www.uefa.com/uefachampionsleague/news/02aa-21cec89a929a-1e5ff57b6650-1000--champions-league-performance-insights-full-backs-showcas/']

def make(name,number,unit,place,talk,source,year,link,subject,kind,query):
    return {'name':name,'n':number,'unit':unit,'place':place,'talk':talk,'src':source+' · '+year,'sourceUrl':link,'nameEn':subject,'photoKind':kind,'photoSearch':query}

def stadium(n, y, p, t, e):
    return make(
        n, y, 'محطات تاريخية', p, t,
        stadium_source, y, stadium_link,
        e, 'stadium', e + ' stadium'
    )
def quote(n,t):
    return make(n,'2024','من أفكاره','يوهان كرويف',t,quote_source,'2024',quote_link,'Johan Cruyff','celebration','Johan Cruyff goal celebration')
def tactic(n,t,ref,y,subject,search):
    return make(n,y,'تكتيك','شرح مبسط',t,'UEFA',y,ref,subject,'match',search)
sections={
 'stadiums': {'title': 'ملاعب صنعت التاريخ', 'cards': [
    stadium(
        'ويمبلي', '2013', 'لندن',
        'في ويمبلي القديم رُفع كأس العالم عام 1966، '
        'وفي الملعب الجديد توّج بايرن بدوري الأبطال عام 2013.',
        'Wembley Stadium'
    ),
    stadium(
        'سانتياغو برنابيو', '1982', 'مدريد',
        'شهد تتويج إيطاليا بكأس العالم عام 1982، '
        'ثم رفع إنتر فيه كأس دوري الأبطال عام 2010.',
        'Santiago Bernabeu'
    ),
    stadium(
        'سان سيرو', '2001', 'ميلانو',
        'تُوّج إنتر بكأس أوروبا على أرضه عام 1965، '
        'وعاد اللقب إلى الملعب مع بايرن ميونخ عام 2001.',
        'San Siro'
    ),
    stadium(
        'كامب نو', '1999', 'برشلونة',
        'احتضن نهائي أوروبا عام 1989، ثم شهد عودة '
        'مانشستر يونايتد أمام بايرن في الوقت بدل الضائع عام 1999.',
        'Camp Nou'
    ),
    stadium(
        'أولد ترافورد', '2003', 'مانشستر',
        'استضاف البرتغال والمجر في كأس العالم عام 1966، '
        'ثم نهائي ميلان ويوفنتوس الأوروبي عام 2003.',
        'Old Trafford'
    ),
 ]},
 'quotes':{'title':'أفكار يوهان كرويف','cards':[
 quote('حارس يبدأ الهجوم','«حارس المرمى هو المهاجم الأول، والمهاجم هو المدافع الأول». ربط كرويف بين أدوار الفريق جميعاً.'),
 quote('كرة القدم متعة','«أريد أن يأتي الناس إلى الملعب ويستمتعوا. يجب أن تكون كرة القدم مصدر فرح». هكذا شرح نظرته للعبة.'),
 quote('السرعة والفهم','رأى كرويف أن التحرك قبل المنافس قد يجعل اللاعب يبدو أسرع، حتى عندما يكون الفرق في قراءة اللعب.'),
 quote('مواجهة الأقوياء','تحدث كرويف عن رغبته في مواجهة المنافسين الكبار مبكراً، بدلاً من الاكتفاء بتجاوز دور المجموعات.'),
 quote('تنوع المهارات','أكد أهمية القدرة على التسديد بأجزاء مختلفة من القدم وبكلتا القدمين، لتوسيع خيارات اللاعب.') ]},
 'tactics':{'title':'أفكار تكتيكية','cards':[
 tactic('الضغط العالي','عندما تتقدم الخطوط للضغط، قد يستعيد الفريق الكرة قريباً من مرمى الخصم ويبدأ هجمة سريعة.',refs[0],'2025','Liverpool','Liverpool football match pressing'),
 tactic('الهجمة المرتدة','بعد استعادة الكرة ينطلق الفريق نحو المساحات قبل أن يعيد المنافس تنظيم دفاعه.',refs[0],'2025','Liverpool','Liverpool football counterattack'),
 tactic('الظهير في الوسط','دخول الظهير إلى العمق أثناء الاستحواذ يمنح فريقه خيار تمرير إضافياً ويساعده على السيطرة في الوسط.',refs[1],'2021','Manchester City','Manchester City football match'),
 tactic('تبادل المراكز','تبادل اللاعبين مواقعهم قد يربك الرقابة ويفتح مساحات أمام الزملاء في الهجوم.',refs[2],'2026','Sporting CP','Sporting CP football match'),
 tactic('الدفاع والتحول','تغيير ارتفاع الكتلة الدفاعية يساعد الفريق على التكيف ثم استغلال المساحات عند استعادة الكرة.',refs[0],'2025','Liverpool','Liverpool football match') ]}
}
choice=os.environ.get('RECORDS_SECTION','stadiums')
if choice not in sections: raise SystemExit('RECORDS_SECTION must be stadiums, quotes or tactics')
result=sections[choice]
Path('cards.json').write_text(json.dumps(result['cards'],ensure_ascii=False,indent=2),encoding='utf-8')
Path('section.json').write_text(json.dumps({'id':choice,'title':result['title'],'sourceUrl':result['cards'][0]['sourceUrl']},ensure_ascii=False),encoding='utf-8')
print('Selected:',choice,'cards:',len(result['cards']))
